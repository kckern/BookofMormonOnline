import { Suspense, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Routes, Route, useLocation, useNavigationType } from "react-router-dom";
import { SkipLink, RouteAnnouncer } from "./ShellA11y";
import RouteErrorBoundary from "./RouteErrorBoundary";
import { toast } from 'react-toastify';
import Cookies from 'js-cookie';

// COMPONENTS
import Header from "./Header";
import Sidebar from "./Sidebar";
import routes from "src/models/Routes";
import links from "./sideBarLinks";
import { determineLanguage, label, makeLabelDictionary } from "src/models/Utils";
import { applyDocumentLang } from "src/models/documentLang";
// Lazy, and not even mounted until the first popup opens: the popup bodies
// (people/places/matters/commentary panels, study comments, the rich-text
// editor, markdown, the phone drawer) were the largest app code in the entry
// chunk, and mounting PopUp eagerly would still fetch all of it on every page
// (ClickUp 14ymvzx7y60). Until opened it renders nothing (a closed off-canvas
// drawer on phones), so there is nothing to see before that; once mounted it
// stays mounted. Its own null-fallback Suspense keeps it from ever tripping the
// route loader below.
const PopUp = lazyOptional(() => import("./PopUp"));
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import lazyOptional from "src/utils/lazyOptional";
// STYLE
import "./Main.css";
import "./ToolTip.css";
import "src/views/_Common/ScripturePanel.css";
import Loader, { CalmLoader } from "src/views/_Common/Loader";
import { useCalmLoading } from "src/hooks/useCalmLoading";
import { seedDictionary } from "src/models/labelSeed";
import { appControllerReducer, appInit } from "src/models/appController";
import { messengerAccess } from "src/models/featureFlags";
import { AppModal } from "./AppModal";
import { MessengerProvider } from "src/contexts/MessengerContext";
import { AppControllerProvider } from "src/contexts/AppControllerContext";
import ScripturePopup from "src/views/_Common/ScripturePopup";
import nowifi from "./svg/no-wifi.svg";
//
import "./BottomNav.css";
import { BottomMenu } from "./BottomNav";
// getSingleCache was imported here but never existed in Cache.js and was never
// called; webpack quietly bound it to undefined, esbuild/Rollup reject it.
import { getSingleCacheFromKey } from "../../models/Cache";
import { scrollAction, resetScroll, restoreScroll } from "src/scroll/routeScrollReset";

// Labels for the first paint, before the preload lands: the last dictionary
// this browser saw, or the English shell baseline (models/labelSeed.js). Runs
// once at module load so the very first render already has them.
seedDictionary(determineLanguage());




// Puts a newly opened page at the top and gives Back/Forward their position
// back; the rules live in routeScrollReset. Positions are recorded per history
// entry as the user scrolls, because by the time a route effect runs the new
// content is already in and the old offset may have been clamped. Layout
// effect so the reset lands before paint, and it sits ahead of <Routes> so it
// runs before any view's own mount-time scroll (deep links, Read).
function ScrollToTopOnPageChange() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prev = useRef({ pathname: null, key: null });
  const positions = useRef(new Map());
  const restoring = useRef(null);

  useEffect(() => {
    const record = () => {
      if (prev.current.key) positions.current.set(prev.current.key, window.scrollY);
    };
    window.addEventListener("scroll", record, { passive: true });
    return () => window.removeEventListener("scroll", record);
  }, []);

  useLayoutEffect(() => {
    const { pathname, hash, key } = location;
    restoring.current?.abort("navigated");
    restoring.current = null;
    const action = scrollAction({ prevPathname: prev.current.pathname, pathname, hash, navigationType });
    if (action === "top") resetScroll();
    if (action === "restore") restoring.current = restoreScroll(positions.current.get(key));
    prev.current = { pathname, key };
  }, [location, navigationType]);

  return null;
}

function Main(props) {
  const { pathname } = useLocation();
  const { runtime } = messengerAccess(window.location.host, pathname);
  
  // This is the main App Controller
  const [apiFailure, setApiFailed] = useState(false);
  const [lang] = useState(determineLanguage())
  useEffect(() => { applyDocumentLang(document, lang); }, [lang]);
  const [appController, appDispatch] = useReducer(
    appControllerReducer,
    (() => appInit())()
  );
  // SET "appDispatch" GOLABAL TO GET IT ON "appController" FILE IN "appDispatch" FUNCTION
  global._appDispatch = appDispatch;

  // Back/Forward off a popup's own URL closes it (appController.syncPopUpToLocation).
  useEffect(() => {
    const onPop = () => appDispatch({ fn: "syncPopUpToLocation", val: window.location.pathname });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const fireStudyGroupAction = (e) => appController.functions.processStudyGroupEvent(e);
  const firedMessage = (e) => appController.functions.firedMessage(e);
  const setTypers = (e) => appController.functions.setTypers({channelUrl:e.channelUrl,ids:e.typers.map(t => t.userId)});

  const  handleVisibilityChange =  (e) => {
    toast.clearWaitingQueue();
    let activeGroupUrl = appController.states.studyGroup.activeGroup?.url;
    if (document.visibilityState === 'visible') {
      appController.messenger?.updateUserState({ channels: appController.states.studyGroup.groupList,  activeGroup: activeGroupUrl });
    } else {
      appController.messenger?.updateUserState({ channels: appController.states.studyGroup.groupList,  activeGroup: "" });
    }
  }


  useEffect(() => {

    if (!runtime) return undefined;
    window.removeEventListener("fireStudyGroupAction", fireStudyGroupAction, false);
    window.addEventListener("fireStudyGroupAction", fireStudyGroupAction, false);

    window.removeEventListener("fireMessage", firedMessage, false);
    window.addEventListener("fireMessage", firedMessage, false);


    window.removeEventListener("typingStatusUpdated", setTypers, false);
    window.addEventListener("typingStatusUpdated", setTypers, false);


    window.removeEventListener("visibilitychange", handleVisibilityChange, false);
    window.addEventListener("visibilitychange", handleVisibilityChange, false);

    // (A beforeunload `closetab` beacon used to be sent here. It was rejected with HTTP 415 on
    // every page and the backend resolver was a no-op, so it was removed — ClickUp 14ymvzx7x1q.)

    // Main is mounted once per page, but a remount (HMR, a future StrictMode) re-ran this with new
    // closures and the remove-before-add above could not reach the old ones: detach on unmount.
    return () => {
      window.removeEventListener("fireStudyGroupAction", fireStudyGroupAction, false);
      window.removeEventListener("fireMessage", firedMessage, false);
      window.removeEventListener("typingStatusUpdated", setTypers, false);
      window.removeEventListener("visibilitychange", handleVisibilityChange, false);
    };
  }, [runtime]);


  useEffect(() => {
    if (!appController) return setApiFailed({ appController });
    let localToken = localStorage.getItem("token") || Cookies.get("u") ;


    getSingleCacheFromKey("label.dictionary").then((labels) => {
      let r = { labels };
      r = makeLabelDictionary(r);
      appController.functions.setPreLoadData(r);

  });

    BoMOnlineAPI(
      {
        personList: null,
        placeList: null,
        matterList: null,
        divisionShell: null,
        fax: null,
        labels: null,
        tokenSignIn: localToken,
        publications: true
      },
      {
        useCache: ["personList", "placeList", "matterList", "publications", "divisionShell", "fax"], //,"labels"
      }
    ).then((r) => {
      if (!r || !r.tokenSignIn || !r.tokenSignIn[localToken])
        return setApiFailed({ r });
      r = makeLabelDictionary(r);
      appController.functions.setPreLoadData(r);
      document.title = label("home_title");


    });
  }, [appController.functions]);


  const popUpOpen = !!appController.states.popUp.open;
  const [popUpMounted, setPopUpMounted] = useState(popUpOpen);
  if (popUpOpen && !popUpMounted) setPopUpMounted(true);

  const isDarkMode = !!appController.states.preferences.darkMode;
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", isDarkMode ? "dark" : "light");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDarkMode ? "#1a1a1a" : "#323b4d");
  }, [isDarkMode]);

  // Startup gate: the first preload tick, and for a signed-in user the
  // messenger bridge. Usually done well inside the calm delay, so no loader
  // ever shows; when it does show it stays long enough not to flash.
  const startupLoading =
    !appController.preLoad ||
    !!(appController.states.user.user && appController.messenger === null && !/^\/invite\/[\w-]+\/?$/.test(pathname));
  const startupPhase = useCalmLoading(startupLoading);

  if (apiFailure)
    return (
      <div className="body">
        <div className="fail">
          <img src={nowifi} alt="" />
          {label("network_failure")}
        </div>
      </div>
    );

  const isDev =  /^dev\.|^localhost/.test(window.location.host);

  return (
    <AppControllerProvider appController={appController}>
    <MessengerProvider appController={appController} enabled={runtime}>
      <AppModal />
      <div className={"body"+(lang ? " "+lang: "") + (isDev ? " dev" : "")}>
        <SkipLink />
        {/* app-wide scripture lookup: any scripture_link / RefPill click lands here */}
        <ScripturePopup />
        <Header {...props} isReady={true} />
        {/* <Navbar user={user} showSideNav={showSideNav} manageLayout={manageLayout} toggleSideNav={toggleSideNav} /> */}
        <Sidebar
          {...props}
          routes={links}
          bgColor={"1a1d20"}
          activeColor={"red"}
        />
        <main
          className="main-panel"
          id="main-panel"
          tabIndex={-1}
          onClick={(e) => {
            appController.states.studyGroup.isDrawerOpen &&
              appController.functions.openDrawer(false);
            appController.states.notification.isNotificationOpen &&
              appController.functions.openNotification(false);
            appController.states.studyGroup.isGroupListOpen &&
              appController.functions.openGroupList(false);
          }}
        >
          <ScrollToTopOnPageChange />
          <RouteAnnouncer />
          {/* /SHOW LOADER IN CASE DATA ARE FETCHING */}
          {startupPhase !== "content" ? (
            startupPhase === "loader" ? <Loader /> : <div className="calmLoaderPlaceholder" aria-busy="true" />
          ) : (
            <>
              {popUpMounted && <Suspense fallback={null}><PopUp /></Suspense>}
              <RouteErrorBoundary>
              <Suspense fallback={<CalmLoader />}>
                <Routes>
                  {routes.map((x, i) => (
                      // v7 takes `element`, not children, and matches exactly by
                      // default (v5's `exact` prop is gone). Paths using v5
                      // multi-segment or regex params were converted to splats in
                      // models/Routes.js; the components recover the fields via
                      // parsePagePath / parseMapPath.
                      <Route
                        key={i}
                        path={x.path}
                        element={<x.component keyProp={i} />}
                      />
                    ))}
                </Routes>
              </Suspense>
              </RouteErrorBoundary>
            </>
          )}
          {/* outside the gate: the phone bottom bar is chrome, it never blinks */}
          <BottomMenu />
        </main>
      </div>
    </MessengerProvider>
    </AppControllerProvider>
  );
}

export default Main;
