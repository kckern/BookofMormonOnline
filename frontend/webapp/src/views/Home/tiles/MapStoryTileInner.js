import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { assetUrl } from "src/models/BoMOnlineAPI";
import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import XYZ from "ol/source/XYZ";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Feature from "ol/Feature";
import LineString from "ol/geom/LineString";
import { Style, Stroke } from "ol/style";
import * as OlProj from "ol/proj";
import { boundingExtent } from "ol/extent";
import * as Interaction from "ol/interaction";
import "ol/ol.css";
import { cameraLegIndices, legVisibility, legsOf, showsParty, stopsOf } from "./mapStoryPath";
import { buildStoryOverlay, livePosition, storyStepForStop, travelerPosition } from "./mapStoryLayout";
import TileImage from "./_ds/TileImage";
import labelOr from "./_ds/labelOr";
import { storyMapGestures, isCoarsePointer } from "./mapStoryGestures";
import { castName, supDigits } from "./textUtils";

// Same FARMS "internal" model as the full map. These coordinates belong to
// the model artwork; they are not claims about real-world geography.
const SLUG = "internal";
const MIN_ZOOM = 6;
const MAX_ZOOM = 10;
const EMPTY_STYLE = new Style({});

/**
 * Where the FARMS artwork actually has pixels, in EPSG:3857. Measured off the
 * published z6 tiles (x 14–15, y 27–29 are the only ones that exist; the art
 * fills x 14.217–15.228, y 27.867–29.484 in z6 tile units, inset ~1px). The
 * view is bounded by it so a fit near the art's edge slides inward instead of
 * showing blank frame (blind story audit F1); `showFullExtent` still lets a
 * wide story zoom out to the whole art, whose overflow the frame paints as the
 * art's own sea (#85cbf7, Sampler.css).
 */
const WORLD = 20037508.342789244;
const Z6_TILE = (2 * WORLD) / 64;
export const ARTWORK_EXTENT = [
  -WORLD + 14.217 * Z6_TILE, // minX
  WORLD - 29.484 * Z6_TILE, // minY
  -WORLD + 15.228 * Z6_TILE, // maxX
  WORLD - 27.867 * Z6_TILE, // maxY
];

const ACTIVE = "#9f3029";

/**
 * bom_places_coords stores the internal projection's X in `lat` and Y in
 * `lng`. Match the full map's established [lat, lng] conversion order.
 */
const project = (lat, lng) => OlProj.fromLonLat([Number(lat), Number(lng)]);

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

const routeStyle = (detached, opacity = 0.35) =>
  new Style({
    stroke: new Stroke({
      color: `rgba(42, 56, 49, ${opacity})`,
      width: 2,
      lineDash: detached ? [2, 6] : [5, 7],
    }),
  });

const visitedStyle = (detached, opacity = 0.72) =>
  new Style({
    stroke: new Stroke({
      color: `rgba(130, 47, 40, ${opacity})`,
      width: 2.5,
      lineDash: detached ? [2, 5] : undefined,
    }),
  });

const activeStyle = (detached) => [
  new Style({
    stroke: new Stroke({ color: "rgba(255, 255, 255, 0.92)", width: 7 }),
  }),
  new Style({
    stroke: new Stroke({
      color: ACTIVE,
      width: 4,
      lineDash: detached ? [3, 6] : [10, 7],
    }),
  }),
];

const participant = (person) => castName(person?.name || person?.slug || "");

const travelerLabel = (move) => {
  const people = (move?.people || []).filter((person) => person?.slug);
  if (people.length) {
    const shown = people.slice(0, 2).map((person) => participant(person).text).join(", ");
    const extra = people.length - 2;
    return extra > 0
      ? labelOr("mapstory_travelers_more", "$1 and $2 more traveling", [shown, extra])
      : labelOr("mapstory_travelers", "$1 traveling", [shown]);
  }
  return move?.travelers
    ? labelOr("mapstory_travelers", "$1 traveling", [supDigits(move.travelers)])
    : labelOr("mapstory_travelers_generic", "Travelers moving to the next place");
};

/** Map controls drawn over the frame that labels, markers and the party avoid. */
const reservedControlRects = (target, mapMoved) =>
  mapMoved
    ? [{ id: "control:recenter", x: target.clientWidth - 138, y: target.clientHeight - 58, width: 128, height: 48 }]
    : [];

/** Clusters key on id + index: two clusters can share a first-stop id (duplicate React keys). */
const clusterKey = (cluster, index) => `${cluster.id}-${index}`;

/** Lazy ref init — the initializer runs once, not on every render (audit J3). */
const useLazyRef = (init) => {
  const ref = useRef(null);
  if (ref.current === null) ref.current = init();
  return ref;
};

/** Ref-callback: register a live overlay DOM node by key, or drop it on unmount. */
const regNode = (map, key, el) => {
  if (el) map.set(key, el);
  else map.delete(key);
};

/** Translate an overlay leader line by (dx, dy) from its settled base endpoints. */
const shiftLeader = (leader, base, dx, dy) => {
  if (!leader || !base) return;
  leader.setAttribute("x1", base.x1 + dx);
  leader.setAttribute("y1", base.y1 + dy);
  leader.setAttribute("x2", base.x2 + dx);
  leader.setAttribute("y2", base.y2 + dy);
};

/**
 * A semantic journey renderer: the complete route remains faintly visible,
 * visited legs accumulate, the active leg and traveler party animate together,
 * key labels survive through a collision-aware HTML overlay, and future stops
 * progressively collapse into deterministic screen-space clusters.
 */
export default function MapStoryTileInner({
  moves,
  step,
  complete = false,
  animate = true,
  playing = false,
  travelMs = 1500,
  describedBy,
  onSelectStep,
  onMapInteraction,
  onRecenter,
}) {
  const mapElementRef = useRef(null);
  const mapRef = useRef(null);
  const baseFeaturesRef = useRef([]);
  const progressFeaturesRef = useRef([]);
  const rafRef = useRef(null);
  const animationRef = useRef({ step: -1, elapsed: 0, lastTime: null });
  const resizeObserverRef = useRef(null);
  const travelerRef = useRef(null);
  const travelerLeaderRef = useRef(null);
  const travelerRouteRef = useRef(null);
  const overlayRef = useRef({ markers: [], clusters: [], labels: [] });
  // DOM handles for the HTML/SVG overlay so a live map frame can retether them to
  // their map anchors without a React re-render (see syncOverlayRef).
  const overlayNodesRef = useLazyRef(() => ({
    markers: new Map(),
    labels: new Map(),
    clusters: new Map(),
    markerLeaders: new Map(),
    labelLeaders: new Map(),
    clusterLeaders: new Map(),
  }));
  const layoutStateRef = useRef(null);
  const updateLayoutRef = useRef(() => {});
  const syncOverlayRef = useRef(() => {});
  // lat/lng → projected map coordinate; static per place, so project() once.
  const projCacheRef = useLazyRef(() => new Map());
  const fitStoryRef = useRef(() => {});
  const frameStepRef = useRef(() => {});
  const didMountRef = useRef(false);
  const programmaticMoveTimerRef = useRef(null);
  const programmaticMoveRef = useRef(false);
  const mapMovedRef = useRef(false);
  const [overlay, setOverlay] = useState({ markers: [], clusters: [], labels: [] });
  const [mapMoved, setMapMoved] = useState(false);
  // touch: one finger scrolls the page, two pan the map (mapStoryGestures)
  const gestures = useMemo(() => storyMapGestures(isCoarsePointer()), []);
  const [twoFingerHint, setTwoFingerHint] = useState(false);
  const hintTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(hintTimerRef.current), []);
  const onMapTouchStart = (e) => {
    if (!gestures.hint || e.touches?.length !== 1) return;
    setTwoFingerHint(true);
    clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setTwoFingerHint(false), 1600);
  };

  const legs = useMemo(() => legsOf(moves), [moves]);
  const stops = useMemo(() => stopsOf(moves), [moves]);
  const currentMove = complete ? moves[moves.length - 1] : (moves[step] || moves[moves.length - 1]);
  const selectedPeople = (currentMove?.people || []).filter((person) => person?.slug).slice(0, 2);
  const overflowPeople = Math.max(0, (currentMove?.people || []).filter((person) => person?.slug).length - 2);
  // The opening still has no party; the first Play or scrub reveals it for good.
  const [touched, setTouched] = useState(false);
  const partyShown = showsParty({ step, complete, playing, touched });
  useEffect(() => {
    if (partyShown && !touched) setTouched(true);
  }, [partyShown, touched]);

  layoutStateRef.current = { moves, stops, step, complete, playing, partyShown };
  const partyWidthFor = () => (selectedPeople.length
    ? 36 + Math.max(0, selectedPeople.length - 1) * 25 + (overflowPeople > 0 ? 18 : 0)
    : 36);

  updateLayoutRef.current = () => {
    const map = mapRef.current;
    const target = mapElementRef.current;
    const state = layoutStateRef.current;
    if (!map || !target || !state) return;

    const pixels = {};
    state.stops.forEach((stop) => {
      pixels[stop.slug] = map.getPixelFromCoordinate(project(stop.lat, stop.lng));
    });
    const previousLabels = {};
    overlayRef.current.labels.forEach((label) => {
      previousLabels[label.slug] = {
        x: label.x,
        y: label.y,
        width: label.width,
        height: label.height,
        anchorX: label.anchorX,
        anchorY: label.anchorY,
      };
    });
    // The settled party sits at the current move's end (the start before a
    // Play): the solver places it first so the labels go around it (A2).
    const partyMove = state.complete ? state.moves[state.moves.length - 1] : state.moves[state.step];
    let traveler = null;
    if (partyMove && state.partyShown) {
      const from = map.getPixelFromCoordinate(project(partyMove.startLat, partyMove.startLng));
      const to = map.getPixelFromCoordinate(project(partyMove.endLat, partyMove.endLng));
      if ([from, to].every((point) => point?.every?.(Number.isFinite))) {
        traveler = { x: to[0], y: to[1], dx: to[0] - from[0], dy: to[1] - from[1], partyWidth: partyWidthFor() };
      }
    }
    const nextOverlay = buildStoryOverlay({
      ...state,
      traveler,
      pixels,
      previousLabels,
      width: target.clientWidth,
      height: target.clientHeight,
      // No "N places" pills: on the whole-journey frame the places still to
      // come are plain small dots, the shape of the story rather than a count
      // of it (overhaul 2026-11-28). Only coincident stops still group.
      clusterRadius: 0,
      reservedRects: reservedControlRects(target, mapMovedRef.current),
    });
    overlayRef.current = nextOverlay;
    setOverlay(nextOverlay);
    const travelerRoute = travelerRouteRef.current;
    if (travelerRoute) {
      positionTraveler(travelerRoute.coordinate, travelerRoute.from, travelerRoute.to);
    }
  };

  /**
   * Retether the overlay to the map every rendered frame. The full collision
   * layout (updateLayout) is expensive and only runs on settle (moveend / step /
   * resize); between settles the map can pan or zoom (a 620ms `fit`, or a user
   * drag), during which the labels/markers/clusters would otherwise stay frozen at
   * their last-settled pixels and then snap. Here we recompute only each item's
   * live anchor pixel from its lat/lng and write left/top straight to the DOM,
   * carrying the already-resolved collision offset — so nothing jumps at moveend.
   */
  syncOverlayRef.current = () => {
    const map = mapRef.current;
    if (!map) return;
    const nodes = overlayNodesRef.current;
    const ov = overlayRef.current;
    const cache = projCacheRef.current;
    // Only the viewport moves between frames; each place's map coordinate is
    // fixed, so project() once (cached) and recompute just the pixel per frame.
    const px = (lat, lng) => {
      const key = `${lat},${lng}`;
      let coord = cache.get(key);
      if (!coord) { coord = project(lat, lng); cache.set(key, coord); }
      return map.getPixelFromCoordinate(coord);
    };
    const finite = (p) => p && p.every(Number.isFinite);

    ov.markers.forEach((marker) => {
      const p = px(marker.lat, marker.lng);
      if (!finite(p)) return;
      const node = nodes.markers.get(marker.slug);
      // Solved (possibly displaced) spot, translated by the true point's motion.
      const at = livePosition(marker, p);
      if (node) { node.style.left = `${at.x}px`; node.style.top = `${at.y}px`; }
      shiftLeader(nodes.markerLeaders.get(marker.slug), marker.leader, at.x - marker.x, at.y - marker.y);
    });

    const frameW = mapElementRef.current?.clientWidth || 0;
    ov.labels.forEach((label) => {
      const p = px(label.lat, label.lng);
      if (!finite(p)) return;
      const at = livePosition(label, p);
      const node = nodes.labels.get(label.slug);
      // Keep the label box inside the frame while the camera moves, so a stop
      // near the edge never reads as a clipped fragment ("elek" for Melek).
      let left = at.x;
      if (frameW > label.width) left = Math.min(frameW - label.width - 4, Math.max(4, left));
      if (node) { node.style.left = `${left}px`; node.style.top = `${at.y}px`; }
      shiftLeader(nodes.labelLeaders.get(label.slug), label.leader, at.x - label.x, at.y - label.y);
    });

    ov.clusters.forEach((cluster, index) => {
      // A cluster sits at its members' pixel centroid (possibly nudged to dodge
      // overlaps). Translate it by how far that centroid has moved this frame.
      let layoutX = 0, layoutY = 0, liveX = 0, liveY = 0, n = 0;
      cluster.stops.forEach((stop) => {
        const p = px(stop.lat, stop.lng);
        if (!finite(p)) return;
        layoutX += stop.x; layoutY += stop.y; liveX += p[0]; liveY += p[1]; n += 1;
      });
      if (!n) return;
      const dx = (liveX - layoutX) / n, dy = (liveY - layoutY) / n;
      const node = nodes.clusters.get(clusterKey(cluster, index));
      if (node) { node.style.left = `${cluster.x + dx}px`; node.style.top = `${cluster.y + dy}px`; }
      shiftLeader(nodes.clusterLeaders.get(clusterKey(cluster, index)), cluster.leader, dx, dy);
    });

    // Keep the traveler party glued to its route point too (translate by the
    // point's pixel delta — no per-frame obstacle re-avoidance, so it can't jitter).
    const route = travelerRouteRef.current;
    const traveler = travelerRef.current;
    if (route && traveler && route.pixel && route.position) {
      const p = map.getPixelFromCoordinate(route.coordinate);
      if (finite(p)) {
        const dx = p[0] - route.pixel[0], dy = p[1] - route.pixel[1];
        traveler.style.left = `${route.position.x + dx}px`;
        traveler.style.top = `${route.position.y + dy}px`;
        const travelerLeader = travelerLeaderRef.current;
        if (travelerLeader) {
          travelerLeader.setAttribute("x1", p[0]);
          travelerLeader.setAttribute("y1", p[1]);
          travelerLeader.setAttribute("x2", route.position.x + dx);
          travelerLeader.setAttribute("y2", route.position.y + dy);
        }
      }
    }
  };

  // A new settled layout must reach the DOM. syncOverlay writes left/top
  // directly every frame, so React's own style diff (against ITS last props)
  // could skip a label whose x/y prop didn't change and leave the DOM at a
  // stale mid-animation spot — labels drawn over each other although the
  // solver had placed them apart (story audit A2). Re-sync after each commit.
  useLayoutEffect(() => {
    syncOverlayRef.current?.();
  }, [overlay]);

  function positionTraveler(coordinate, from, to) {
    travelerRouteRef.current = { coordinate, from, to };
    const map = mapRef.current;
    const target = mapElementRef.current;
    const traveler = travelerRef.current;
    const travelerLeader = travelerLeaderRef.current;
    if (!map || !target || !traveler || !coordinate) return;

    const pixel = map.getPixelFromCoordinate(coordinate);
    const fromPixel = map.getPixelFromCoordinate(from);
    const toPixel = map.getPixelFromCoordinate(to);
    // OpenLayers can briefly return null while the target is mounting or being
    // resized. Wait for the next render/layout pass instead of crashing the
    // entire home feed or pinning the party at an invented screen position.
    if (![pixel, fromPixel, toPixel].every((point) => point?.every?.(Number.isFinite))) {
      traveler.style.opacity = "0";
      if (travelerLeader) travelerLeader.style.opacity = "0";
      return;
    }
    const labelObstacles = overlayRef.current.labels.map((label) => ({
      id: `label:${label.slug}`,
      x: label.x,
      y: label.y,
      width: label.width,
      height: label.height,
    }));
    const clusterObstacles = overlayRef.current.clusters.map((cluster) => ({
      id: `cluster:${cluster.id}`,
      x: cluster.x - 31,
      y: cluster.y - 17,
      width: 62,
      height: 34,
    }));
    const markerObstacles = overlayRef.current.markers.map((marker) => ({
      id: `marker:${marker.slug}`,
      x: marker.x - marker.width / 2,
      y: marker.y - marker.height / 2,
      width: marker.width,
      height: marker.height,
    }));
    // The Recenter pill is an obstacle for the party too: it used to hide the
    // avatars behind it after a drag (blind story audit A1).
    const reservedObstacles = reservedControlRects(target, mapMovedRef.current);
    const position = travelerPosition({
      x: pixel[0],
      y: pixel[1],
      dx: toPixel[0] - fromPixel[0],
      dy: toPixel[1] - fromPixel[1],
      width: target.clientWidth,
      height: target.clientHeight,
      obstacles: [...reservedObstacles, ...labelObstacles, ...clusterObstacles, ...markerObstacles],
      partyWidth: partyWidthFor(),
    });
    traveler.style.left = `${position.x}px`;
    traveler.style.top = `${position.y}px`;
    traveler.style.opacity = "1";
    // Remember the settled pixel + placement so a live frame can retether by delta.
    travelerRouteRef.current.pixel = pixel;
    travelerRouteRef.current.position = position;
    if (travelerLeader) {
      travelerLeader.setAttribute("x1", pixel[0]);
      travelerLeader.setAttribute("y1", pixel[1]);
      travelerLeader.setAttribute("x2", position.x);
      travelerLeader.setAttribute("y2", position.y);
      travelerLeader.style.opacity = Math.hypot(position.x - pixel[0], position.y - pixel[1]) > 28 ? "1" : "0";
    }
  }

  // Build the map once per story. The underlay and playback layers are split so
  // future route context never disappears when the active feature changes.
  useEffect(() => {
    const target = mapElementRef.current;
    if (!target || mapRef.current) return undefined;

    const baseFeatures = legs.map((leg) => {
      const feature = new Feature({
        geometry: new LineString([
          project(leg.from.lat, leg.from.lng),
          project(leg.to.lat, leg.to.lng),
        ]),
      });
      feature.setStyle(routeStyle(leg.detached));
      return feature;
    });
    const progressFeatures = legs.map((leg) => {
      const from = project(leg.from.lat, leg.from.lng);
      const feature = new Feature({ geometry: new LineString([from, from]) });
      feature.setStyle(EMPTY_STYLE);
      return feature;
    });
    baseFeaturesRef.current = baseFeatures;
    progressFeaturesRef.current = progressFeatures;

    const baseLayer = new VectorLayer({
      source: new VectorSource({ features: baseFeatures }),
    });
    baseLayer.setZIndex(10);
    const progressLayer = new VectorLayer({
      source: new VectorSource({ features: progressFeatures }),
    });
    progressLayer.setZIndex(20);

    const map = new OlMap({
      target,
      layers: [
        new TileLayer({
          source: new XYZ({
            url: `${assetUrl}/map/${SLUG}/{z}/{x}/{y}`,
            tilePixelRatio: 2,
            minZoom: MIN_ZOOM,
            maxZoom: MAX_ZOOM,
          }),
        }),
        baseLayer,
        progressLayer,
      ],
      view: new View({
        center: project(moves[0].startLat, moves[0].startLng),
        zoom: MIN_ZOOM,
        minZoom: MIN_ZOOM,
        maxZoom: MAX_ZOOM,
        extent: ARTWORK_EXTENT,
        showFullExtent: true,
      }),
      controls: [],
      interactions: Interaction.defaults({ mouseWheelZoom: false, dragPan: gestures.defaultDragPan }).extend(
        gestures.panCondition ? [new Interaction.DragPan({ condition: gestures.panCondition })] : [],
      ),
    });
    // OpenLayers sets touch-action:none on its viewport; on touch screens let the
    // browser keep vertical one-finger scrolling (blind R11 mapstory-F1)
    map.getViewport().style.touchAction = gestures.touchAction;
    mapRef.current = map;
    didMountRef.current = false;

    const allIndices = legs.map((_, index) => index);
    const frameLegs = (indices, withAnimation) => {
      if (!indices.length) return;
      const coords = [];
      indices.forEach((index) => {
        const leg = legs[index];
        if (!leg) return;
        coords.push(project(leg.from.lat, leg.from.lng));
        coords.push(project(leg.to.lat, leg.to.lng));
      });
      if (!coords.length) return;
      const extent = boundingExtent(coords);
      if (!extent.every(Number.isFinite)) return;
      programmaticMoveRef.current = true;
      map.updateSize();
      map.getView().fit(extent, {
        padding: [46, 46, 46, 46],
        maxZoom: MAX_ZOOM,
        duration: withAnimation ? 620 : 0,
      });
      setMapMoved(false);
      mapMovedRef.current = false;
      if (programmaticMoveTimerRef.current) {
        clearTimeout(programmaticMoveTimerRef.current);
        programmaticMoveTimerRef.current = null;
      }
      if (!withAnimation) {
        map.renderSync();
        updateLayoutRef.current();
        programmaticMoveRef.current = false;
      } else {
        // OpenLayers does not emit `moveend` for a fit that produces no view
        // change, which would leave programmaticMoveRef stuck true and swallow
        // the next real user drag. Back the moveend handler with a timeout so the
        // flag is always released.
        programmaticMoveTimerRef.current = setTimeout(() => {
          programmaticMoveTimerRef.current = null;
          programmaticMoveRef.current = false;
          updateLayoutRef.current();
        }, 620 + 120);
      }
    };
    const frameStory = (withAnimation) => frameLegs(allIndices, withAnimation);
    const frameStep = (withAnimation) => {
      const state = layoutStateRef.current;
      // Browsing keeps the whole journey in frame (the tile opens on it, and a
      // scrub or Prev/Next reads against it). Only live playback frames tighter
      // (active leg + 1 trailing) than the drawn trailing window (TRAILING_WINDOW
      // = 3 fading legs) so each hop reads large while recent context stays
      // faintly visible around the edges.
      frameLegs(cameraLegIndices({
        step: state.step,
        complete: state.complete,
        total: legs.length,
        playing: state.playing,
      }), withAnimation);
    };
    fitStoryRef.current = (withAnimation = true) => frameStory(withAnimation);
    frameStepRef.current = frameStep;

    const finishMove = () => {
      if (programmaticMoveTimerRef.current) {
        clearTimeout(programmaticMoveTimerRef.current);
        programmaticMoveTimerRef.current = null;
      }
      if (programmaticMoveRef.current) {
        programmaticMoveRef.current = false;
      }
      updateLayoutRef.current();
    };
    const markManipulated = () => {
      if (programmaticMoveRef.current) return;
      mapMovedRef.current = true;
      setMapMoved(true);
      if (onMapInteraction) onMapInteraction();
    };
    // Retether the overlay to the map on every rendered frame (pan/zoom/fit),
    // closing the untether-then-snap gap between full layout settles.
    const syncOverlay = () => syncOverlayRef.current();
    map.on("moveend", finishMove);
    map.on("postrender", syncOverlay);
    map.on("pointerdrag", markManipulated);

    resizeObserverRef.current = typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          map.updateSize();
          if (!mapMovedRef.current) frameStep(false);
          else updateLayoutRef.current();
        })
      : null;
    if (resizeObserverRef.current) resizeObserverRef.current.observe(target);

    const initialFrame = requestAnimationFrame(() => frameStep(false));
    return () => {
      cancelAnimationFrame(initialFrame);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (programmaticMoveTimerRef.current) clearTimeout(programmaticMoveTimerRef.current);
      if (resizeObserverRef.current) resizeObserverRef.current.disconnect();
      map.un("moveend", finishMove);
      map.un("postrender", syncOverlay);
      map.un("pointerdrag", markManipulated);
      map.setTarget(undefined);
      mapRef.current = null;
      baseFeaturesRef.current = [];
      progressFeaturesRef.current = [];
    };
    // `moves` is memoized by the owner; callbacks are intentionally accessed
    // through refs/closures so control changes do not rebuild OpenLayers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves, legs]);

  // Paint stable route state whenever the selected beat changes. Manual
  // selections while paused render their full leg; autoplay starts at origin.
  useEffect(() => {
    const features = progressFeaturesRef.current;
    const baseFeatures = baseFeaturesRef.current;
    if (!features.length) return;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    animationRef.current = { step, elapsed: 0, lastTime: null };

    features.forEach((feature, index) => {
      const leg = legs[index];
      const from = project(leg.from.lat, leg.from.lng);
      const to = project(leg.to.lat, leg.to.lng);
      const vis = legVisibility(index, step, complete);
      if (vis.role === "active") {
        const drawFull = !animate || !playing;
        feature.setGeometry(new LineString(drawFull ? [from, to] : [from, from]));
        feature.setStyle(activeStyle(leg.detached));
      } else if (vis.role === "recent" || vis.role === "visited") {
        feature.setGeometry(new LineString([from, to]));
        feature.setStyle(visitedStyle(leg.detached, vis.opacity));
      } else {
        // old + future: progress layer stays empty; base carries faint context.
        feature.setGeometry(new LineString([from, from]));
        feature.setStyle(EMPTY_STYLE);
      }
    });

    baseFeatures.forEach((feature, index) => {
      const vis = legVisibility(index, step, complete);
      // Long-past and not-yet-reached legs are faint route context — the shape
      // of the whole journey; active/recent/visited legs are drawn in color above.
      feature.setStyle(
        vis.role === "old" || vis.role === "future"
          ? routeStyle(legs[index].detached, vis.opacity)
          : EMPTY_STYLE,
      );
    });

    updateLayoutRef.current();

    const activeLeg = legs[complete ? legs.length - 1 : Math.min(step, legs.length - 1)];
    if (!activeLeg) return;
    const from = project(activeLeg.from.lat, activeLeg.from.lng);
    const to = project(activeLeg.to.lat, activeLeg.to.lng);
    positionTraveler(complete || !animate || !playing ? to : from, from, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, complete, animate, legs]);

  // The route and representative people share one animation clock. Pausing
  // cancels the frame loop without discarding elapsed progress; play resumes
  // from the same rendered point.
  useEffect(() => {
    if (!playing || !animate || complete) return undefined;
    const feature = progressFeaturesRef.current[step];
    const activeLeg = legs[step];
    if (!feature || !activeLeg) return undefined;
    const from = project(activeLeg.from.lat, activeLeg.from.lng);
    const to = project(activeLeg.to.lat, activeLeg.to.lng);

    const tick = (now) => {
      const animation = animationRef.current;
      if (animation.lastTime !== null) animation.elapsed += now - animation.lastTime;
      animation.lastTime = now;
      const progress = Math.min(1, animation.elapsed / Math.max(1, travelMs));
      const eased = 1 - Math.pow(1 - progress, 3);
      const position = lerp(from, to, eased);
      feature.setGeometry(new LineString([from, position]));
      positionTraveler(position, from, to);
      if (progress < 1) rafRef.current = requestAnimationFrame(tick);
    };
    animationRef.current.lastTime = null;
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      animationRef.current.lastTime = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, animate, complete, step, travelMs, legs]);

  // Re-frame the camera on the active move so each hop is right-sized during
  // playback, and back out to the whole journey when playback stops or the
  // reader scrubs — unless the user has taken manual control of the map. The
  // build effect frames the first still synchronously, so the first run here
  // is skipped.
  useEffect(() => {
    if (!mapRef.current) return;
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (mapMovedRef.current) return;
    // Reduced motion: hard cuts, no camera easing (audit C1).
    frameStepRef.current(animate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, complete, playing]);

  // When the party first appears (a hard-cut Play under reduced motion gets no
  // moveend), re-solve so the labels make room for it.
  useEffect(() => {
    if (partyShown) updateLayoutRef.current();
  }, [partyShown]);

  const recenter = (event) => {
    event.stopPropagation();
    fitStoryRef.current(animate);
    if (onRecenter) onRecenter();
  };

  const chooseCluster = (event, cluster) => {
    event.stopPropagation();
    if (onSelectStep) onSelectStep(cluster.firstStep);
  };

  const choosePlace = (event, stop) => {
    event.stopPropagation();
    if (!onSelectStep) return;
    onSelectStep(storyStepForStop({ stop, moves, step, complete }));
  };

  return (
    <div className="mapStoryMap" data-testid="map-story-map" onTouchStart={onMapTouchStart}>
      {twoFingerHint ? (
        <div className="mapStoryTwoFingerHint" role="status">
          {labelOr("mapstory_two_fingers", "Use two fingers to move the map")}
        </div>
      ) : null}
      <div
        ref={mapElementRef}
        className="mapTileCanvas"
        tabIndex="0"
        aria-label={labelOr(
          "mapstory_map_aria",
          "Interactive journey map. Drag or zoom to explore, then use Recenter story to restore the journey view.",
        )}
        aria-describedby={describedBy}
      />

      <svg className="mapStoryLeaderLines" aria-hidden="true">
        <line ref={travelerLeaderRef} className="isTravelerLeader" />
        {overlay.markers.map((marker) =>
          marker.leader ? (
            <line
              className="isSymbolLeader"
              key={`marker:${marker.slug}`}
              ref={(el) => regNode(overlayNodesRef.current.markerLeaders, marker.slug, el)}
              x1={marker.leader.x1}
              y1={marker.leader.y1}
              x2={marker.leader.x2}
              y2={marker.leader.y2}
            />
          ) : null,
        )}
        {overlay.clusters.map((cluster, index) =>
          cluster.leader ? (
            <line
              className="isSymbolLeader"
              key={`cluster:${clusterKey(cluster, index)}`}
              ref={(el) => regNode(overlayNodesRef.current.clusterLeaders, clusterKey(cluster, index), el)}
              x1={cluster.leader.x1}
              y1={cluster.leader.y1}
              x2={cluster.leader.x2}
              y2={cluster.leader.y2}
            />
          ) : null,
        )}
        {overlay.labels.map((label) =>
          label.leader ? (
            <line
              key={`label:${label.slug}`}
              ref={(el) => regNode(overlayNodesRef.current.labelLeaders, label.slug, el)}
              x1={label.leader.x1}
              y1={label.leader.y1}
              x2={label.leader.x2}
              y2={label.leader.y2}
            />
          ) : null,
        )}
      </svg>

      <div className="mapStoryMapOverlay">
        {overlay.markers.map((marker) => (
          <span
            key={marker.slug}
            ref={(el) => regNode(overlayNodesRef.current.markers, marker.slug, el)}
            className={`mapStoryStopMarker is-${marker.role}`}
            style={{ left: marker.x, top: marker.y }}
            aria-hidden="true"
          />
        ))}
        {overlay.labels.map((label) => (
          <button
            key={label.slug}
            ref={(el) => regNode(overlayNodesRef.current.labels, label.slug, el)}
            type="button"
            className={`mapStoryPlaceLabel is-${label.role}`}
            style={{ left: label.x, top: label.y, width: label.width, height: label.height }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => choosePlace(event, label)}
            title={label.name}
            aria-label={labelOr("mapstory_place_aria", "$1; go to move $2", [
              label.name,
              storyStepForStop({ stop: label, moves, step, complete }) + 1,
            ])}
            aria-current={label.role === "active" ? "location" : undefined}
          >
            {label.name}
          </button>
        ))}
        {overlay.clusters.map((cluster, index) => (
          <button
            key={clusterKey(cluster, index)}
            ref={(el) => regNode(overlayNodesRef.current.clusters, clusterKey(cluster, index), el)}
            type="button"
            className="mapStoryCluster"
            style={{ left: cluster.x, top: cluster.y }}
            onClick={(event) => chooseCluster(event, cluster)}
            aria-label={labelOr("mapstory_cluster_aria", "$1 future places; go to move $2", [
              cluster.stops.length,
              cluster.firstStep + 1,
            ])}
            title={cluster.stops.map((stop) => stop.name).join(", ")}
          >
            <strong>{cluster.stops.length}</strong>
            <span>{labelOr("mapstory_places", "places")}</span>
          </button>
        ))}
      </div>

      <div
        ref={travelerRef}
        className={`mapStoryTravelerParty${complete ? " isComplete" : ""}${partyShown ? "" : " isIntro"}`}
        role="img"
        aria-hidden={partyShown ? undefined : "true"}
        aria-label={travelerLabel(currentMove)}
      >
        {selectedPeople.length ? selectedPeople.map((person) => (
          <span className="mapStoryTravelerAvatar" key={person.slug} title={participant(person).title}>
            <span aria-hidden="true">{participant(person).text.slice(0, 1)}</span>
            <TileImage
              path={`people/${person.slug}`}
              widths={[256]}
              sizes="36px"
              width={36}
              height={36}
              alt=""
              onError={(event) => { event.currentTarget.style.display = "none"; }}
            />
          </span>
        )) : (
          <span className="mapStoryTravelerAvatar isGeneric" aria-hidden="true">↗</span>
        )}
        {overflowPeople > 0 ? <span className="mapStoryTravelerMore">+{overflowPeople}</span> : null}
      </div>

      {mapMoved ? (
        <button type="button" className="mapStoryRecenter" onClick={recenter}>
          <span aria-hidden="true">⌖</span> {labelOr("mapstory_recenter", "Recenter story")}
        </button>
      ) : null}
    </div>
  );
}
