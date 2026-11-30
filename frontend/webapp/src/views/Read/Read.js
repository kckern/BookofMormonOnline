import { useNavigate, useLocation } from "react-router-dom";
import { useLegacyParams } from "src/models/routeParams";
import "./Read.scss";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { landTarget } from "src/views/_Common/landTarget";
import BoMOnlineAPI from "../../models/BoMOnlineAPI";
import { label } from "../../models/Utils";

// Utilities & components
import { 
    slugify, 
    verseIdToSlug, 
    memoizedLookupReference, 
    memoizedGenerateReference,
    getPrevNextChapter, 
    initializeChapterData 
} from "../../utils/scriptureUtils";
import { useConcurrentOperations, useThrottle, useDebounce } from "../../hooks/useConcurrentOperations";
import { ChapterNav } from "./components/ChapterNav";
import { useCanonicalReadSlug } from "./useCanonicalReadSlug";
import { SkeletonLoader } from "./components/SkeletonLoader";
import { ChapterContent } from "./components/ChapterContent";

import { HIDE_PASSAGE_NOTES } from "src/models/featureFlags";

const DEBUG_SKELETON = false;

// Feature flag: PassageNotes panels are gated OFF in prod builds (perf/design
// WIP); ON in dev/test. Source: config/features.yml -> HIDE_PASSAGE_NOTES.
const PASSAGE_NOTES_ENABLED = !HIDE_PASSAGE_NOTES;

const sectionPassageNotesKey = (chapterRef, sectionIndex, sectionRef) =>
    `${chapterRef}__section_${sectionIndex}_${(sectionRef || "").replace(/[^a-zA-Z0-9]/g, '_')}`;

const buildSectionVerseIdsMap = (chapterRef, chapterData) => {
    const map = {};
    if (!chapterData?.sections) return map;
    chapterData.sections.forEach((section, sectionIndex) => {
        const ids = [];
        section.blocks?.forEach(block => {
            block.lines?.forEach(line => {
                if (line.verse_id && !ids.includes(line.verse_id)) ids.push(line.verse_id);
            });
        });
        if (ids.length > 0) {
            map[sectionPassageNotesKey(chapterRef, sectionIndex, section.ref)] = ids;
        }
    });
    return map;
};

const fetchPassageNotesForSections = async (sectionVerseIdsMap, signal) => {
    const apiRequest = {};
    const sectionKeyToQueryKey = {};
    Object.entries(sectionVerseIdsMap).forEach(([sectionKey, verseIds], index) => {
        if (verseIds && verseIds.length > 0) {
            const queryKey = `passagenotes_${index}`;
            apiRequest[queryKey] = verseIds;
            sectionKeyToQueryKey[sectionKey] = queryKey;
        }
    });
    if (Object.keys(apiRequest).length === 0) return {};
    try {
        const data = await BoMOnlineAPI(apiRequest, signal ? { signal } : undefined);
        const out = {};
        Object.entries(sectionKeyToQueryKey).forEach(([sectionKey, queryKey]) => {
            if (data && data[queryKey]) out[sectionKey] = data[queryKey];
        });
        return out;
    } catch (e) {
        console.error('Error fetching passage notes for sections', e);
        return {};
    }
};

export default function ReadScripture() {
    const match = { params: useLegacyParams(), url: useLocation().pathname };
    const navigate = useNavigate();

    // Concurrency hook
    const { 
        executeOperation, 
        isOperationRunning, 
        abortAllOperations 
    } = useConcurrentOperations();

    // ---------------------------------------------------------
    // Initialize chapter data from route - stabilized to prevent re-renders
    // ---------------------------------------------------------
    const routeKey = useMemo(() => {
        const { bookCh, verseNum } = match.params;
        return `${bookCh || 'default'}_${verseNum || 'none'}`;
    }, [match.params.bookCh, match.params.verseNum]);

    const chapterData = useMemo(() => {
        // Only recalculate when route key actually changes
        return initializeChapterData(match);
    }, [routeKey]);

    const {
        initChapterRef,
        initHighlightedVerses,
        initNextChapter,
        initPrevChapter,
        initChapterVerseIds
    } = chapterData;

    // ---------------------------------------------------------
    // Manage state - optimized with loading state
    // ---------------------------------------------------------
    const [content, setContent] = useState(null);               
    const [allChapters, setAllChapters] = useState([]);         
    const [chapterRef, setChapterRef] = useState(initChapterRef);
    const [activeChapterRef, setActiveChapterRef] = useState(initChapterRef);
    const [highlightedVerses, setHighlightedVerses] = useState(initHighlightedVerses);
    const [hoveredVerse, setHoveredVerse] = useState(null);
    const [nextChapterRef, setNextChapterRef] = useState(initNextChapter);
    const [prevChapterRef, setPrevChapterRef] = useState(initPrevChapter);
    const [chapterVerseIds, setChapterVerseIds] = useState(initChapterVerseIds);
    const [initialLoad, setInitialLoad] = useState(true);
    const [isContentLoading, setIsContentLoading] = useState(false);
    const [passageNotesData, setPassageNotesData] = useState({});
    const [passageNotesLoading, setPassageNotesLoading] = useState(false);

    // Refs
    // Verse elements are found in the DOM by their `verse_<id>` class
    // (ChapterContent renders one Link per verse). A verseRefs Map used to be
    // threaded to ChapterContent but was never populated, so deeplink scrolls
    // silently never fired (audit 2026-10-15 notes-D4).
    const findVerseElement = (verseId) =>
        document.querySelector(`#page.read .verse_${verseId}`);
    // Latest highlight, read by the load effect (its deps are chapter-scoped).
    const highlightedVersesRef = useRef(initHighlightedVerses);
    highlightedVersesRef.current = highlightedVerses;
    const hasUserScrolled = useRef(false);
    const lastScrollY = useRef(0);
    const nextChapterPreloaded = useRef(false);
    const lastContentLoadTime = useRef(0);
    const loadedChapterRefs = useRef(new Set()); // chapter refs currently mounted
    const lastScrolledHighlightKey = useRef(null);

    // ---------------------------------------------------------
    // Called when the user explicitly navigates to a new chapter
    // ---------------------------------------------------------
    const handleExplicitChapterNavigation = useCallback((targetRef) => {
        abortAllOperations();
        setContent(null);
        setAllChapters([]);
        setHighlightedVerses(null);
        setIsContentLoading(false);
        setPassageNotesData({});
        setPassageNotesLoading(false);
        hasUserScrolled.current = false;
        lastScrollY.current = 0;
        nextChapterPreloaded.current = false;
        lastContentLoadTime.current = 0;
        window.scrollTo(0, 0);
        // Force a reload even when the clicked chapter is the one already
        // displayed (route params won't change, so the route effect won't
        // fire) — otherwise the content nulled above is never refetched.
        // Also sync chapterRef to the target so the load effect hits the
        // right chapter (it can be stale after fast-path navigation between
        // mounted chapters). For cross-chapter clicks this also makes the
        // single fetch correct instead of fetching the old chapter and aborting.
        loadedChapterRefs.current = new Set();
        if (targetRef) {
            // Callers pass refs from two naming sources (ChapterNav builds
            // "label(book) N" strings; everything else uses scripture-guide
            // generated refs). Canonicalize so the same-URL reload path
            // always fetches/looks up the generated form — the two can
            // diverge in non-English locales (e.g. ko).
            const canonical = memoizedGenerateReference(
                memoizedLookupReference(targetRef).verse_ids
            ).trim();
            setChapterRef(canonical || targetRef);
        }
        setInitialLoad(true);
    }, [abortAllOperations]);

    // ---------------------------------------------------------
    // Navigate to next/previous chapters - memoized
    // ---------------------------------------------------------
    const goToNextChapter = useCallback(() => {
        const nextSlug = slugify(nextChapterRef);
        if (nextSlug) {
            handleExplicitChapterNavigation(nextChapterRef);
            navigate(`/read/${nextSlug}`);
        }
    }, [nextChapterRef, navigate, handleExplicitChapterNavigation]);

    const goToPreviousChapter = useCallback(() => {
        const prevSlug = slugify(prevChapterRef);
        if (prevSlug) {
            handleExplicitChapterNavigation(prevChapterRef);
            navigate(`/read/${prevSlug}`);
        }
    }, [prevChapterRef, navigate, handleExplicitChapterNavigation]);

    // ---------------------------------------------------------
    // Load the next chapter: can be called automatically or manually
    // ---------------------------------------------------------
    const loadNextChapter = useCallback(async (isManualOverride = false) => {
        if (isOperationRunning("loadNext") && !isManualOverride) {
            return;
        }
        if (!nextChapterRef) return;

        if (!isManualOverride) {
            const { scrollHeight, scrollTop, clientHeight } = document.documentElement;
            const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
            const scrollProgress = scrollTop / (scrollHeight - clientHeight);
            const timeSinceLastLoad = Date.now() - lastContentLoadTime.current;
            
            if (distanceFromBottom > 200 && scrollProgress < 0.7) {
                return;
            }
            
            if (timeSinceLastLoad < 1000) {
                return;
            }
        }

        await executeOperation(
            "loadNext",
            async (signal) => {
                setIsContentLoading(true);
                try {
                    const data = await BoMOnlineAPI({ read: nextChapterRef }, { signal });
                    if (signal.aborted) return null;

                    const mainKey = Object.keys(data.read)[0];
                    const nextChapterData = data.read[mainKey];
                    if (!nextChapterData) return null;

                    const nextChapterVerses = memoizedLookupReference(nextChapterRef).verse_ids;
                    
                    setAllChapters((prev) => {
                        const newChapters = [
                            ...prev,
                            {
                                ref: nextChapterRef,
                                data: nextChapterData,
                                verseIds: nextChapterVerses,
                            },
                        ];
                        lastContentLoadTime.current = Date.now();
                        return newChapters;
                    });
                    loadedChapterRefs.current.add(nextChapterRef);

                    const { nextChapter } = getPrevNextChapter(nextChapterVerses);
                    setNextChapterRef(nextChapter || null);

                    if (PASSAGE_NOTES_ENABLED) {
                        const sectionMap = buildSectionVerseIdsMap(nextChapterRef, nextChapterData);
                        if (Object.keys(sectionMap).length > 0) {
                            const notes = await fetchPassageNotesForSections(sectionMap, signal);
                            if (!signal.aborted) {
                                setPassageNotesData(prev => ({ ...prev, ...notes }));
                            }
                        }
                    }

                    return nextChapterData;
                } finally {
                    // finally runs even on abort/unmount; guard the setState so
                    // it can't fire on an unmounted component.
                    if (!signal.aborted) setIsContentLoading(false);
                }
            },
            { allowMultiple: false }
        );
    }, [nextChapterRef, isOperationRunning, executeOperation]);

    // ---------------------------------------------------------
    // Monitor changes to route
    // ---------------------------------------------------------
    useEffect(() => {
        // Verse-level navigation within an already-mounted chapter (e.g. the
        // user clicked a verse to highlight it): update highlight state only.
        // A full reset would unmount the chapter, refetch it, and flash the
        // skeleton and scrollbar.
        if (loadedChapterRefs.current.has(initChapterRef)) {
            setActiveChapterRef(initChapterRef);
            setHighlightedVerses(initHighlightedVerses);
            setChapterVerseIds(initChapterVerseIds);
            // Keep the header's prev button pointing at the chapter before the
            // one being read. nextChapterRef is deliberately NOT touched: it
            // tracks the infinite-scroll frontier, and overwriting it could
            // re-append an already-mounted chapter (duplicate keys).
            setPrevChapterRef(initPrevChapter);
            document.title = initChapterRef;
            localStorage.setItem("chapterRef", initChapterRef);
            return;
        }

        // New chapter: full reset. setState inside an effect body is batched
        // by React 17 — no deferral needed.
        loadedChapterRefs.current = new Set();
        setChapterRef(initChapterRef);
        setActiveChapterRef(initChapterRef);
        setHighlightedVerses(initHighlightedVerses);
        setNextChapterRef(initNextChapter);
        setPrevChapterRef(initPrevChapter);
        setChapterVerseIds(initChapterVerseIds);
        setInitialLoad(true);
        setIsContentLoading(false);

        // Reset tracking values
        hasUserScrolled.current = false;
        lastScrollY.current = 0;
        nextChapterPreloaded.current = false;
        lastContentLoadTime.current = 0;
    }, [initChapterRef, initHighlightedVerses, initNextChapter, initPrevChapter, initChapterVerseIds]);

    // ---------------------------------------------------------
    // Keyboard navigation - memoized
    // ---------------------------------------------------------
    const findAdjacentVerse = useCallback((direction) => {
        if (!chapterVerseIds?.length) return null;

        if (!highlightedVerses?.length) {
            return chapterVerseIds[0];
        }

        const maxHighlighted = Math.max(...highlightedVerses);
        const currentIndex = chapterVerseIds.indexOf(maxHighlighted);
        if (currentIndex === -1) return chapterVerseIds[0];

        const nextIndex = currentIndex + direction;
        if (nextIndex >= 0 && nextIndex < chapterVerseIds.length) {
            return chapterVerseIds[nextIndex];
        }
        return maxHighlighted;
    }, [chapterVerseIds, highlightedVerses]);

    const navigateToVerse = useCallback((verseId) => {
        if (!verseId) return;
        const verseElement = findVerseElement(verseId);
        if (verseElement) {
            verseElement.scrollIntoView({ behavior: "smooth", block: "center" });
            navigate(`/read/${verseIdToSlug([verseId])}`);
        }
    }, [navigate]);

    // Reading shortcuts. Tab is deliberately NOT one of them: it used to be
    // aliased to ArrowDown with preventDefault, which kept focus pinned on
    // <body> for every Tab press (keyboard trap, desk review H11). Modified
    // keys (Alt+Left = browser Back, Ctrl/Cmd+arrows) are left to the browser.
    const handleKeyDown = useCallback((e) => {
        if (
            e.target.tagName === "INPUT" ||
            e.target.tagName === "TEXTAREA" ||
            e.target.tagName === "SELECT" ||
            e.target.isContentEditable
        ) {
            return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        switch (e.key) {
            case "ArrowRight":
                goToNextChapter();
                break;
            case "ArrowLeft":
                goToPreviousChapter();
                break;
            case "ArrowDown": {
                e.preventDefault();
                const nextVerse = findAdjacentVerse(1);
                navigateToVerse(nextVerse);
                break;
            }
            case "ArrowUp": {
                e.preventDefault();
                const prevVerse = findAdjacentVerse(-1);
                navigateToVerse(prevVerse);
                break;
            }
            case "Escape": {
                const slug = slugify(activeChapterRef);
                navigate(`/read/${slug}`);
                break;
            }
            default:
                break;
        }
    }, [
        goToNextChapter,
        goToPreviousChapter,
        findAdjacentVerse,
        navigateToVerse,
        activeChapterRef,
        history,
    ]);

    useEffect(() => {
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [handleKeyDown]);

    // ---------------------------------------------------------
    // Scroll handler - throttled and optimized
    // ---------------------------------------------------------
    const throttledScrollHandler = useThrottle(() => {
        const currentScrollY = window.scrollY;
        
        if (currentScrollY > lastScrollY.current + 10) {
            hasUserScrolled.current = true;
        }
        lastScrollY.current = currentScrollY;
        
        if (!isOperationRunning("loadNext") && !isContentLoading) {
            const { scrollHeight, scrollTop, clientHeight } = document.documentElement;
            const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
            const scrollProgress = scrollTop / (scrollHeight - clientHeight);
            
            if (distanceFromBottom < 50 && scrollProgress > 0.8) {
                loadNextChapter(false);
            }
        }
    }, 200);

    useEffect(() => {
        window.addEventListener("scroll", throttledScrollHandler, { passive: true });
        return () => {
            window.removeEventListener("scroll", throttledScrollHandler);
        };
    }, [throttledScrollHandler, loadNextChapter, isContentLoading]);

    // ---------------------------------------------------------
    // Load the initial content - with loading state
    // ---------------------------------------------------------
    useEffect(() => {
        if (!initialLoad) return;
        if (!chapterRef) return;

        setContent(null);
        setAllChapters([]);
        document.title = chapterRef;

        setPassageNotesData({});
        setPassageNotesLoading(PASSAGE_NOTES_ENABLED);

        executeOperation(
            "loadContent",
            async (signal) => {
                setIsContentLoading(true);
                try {
                    const data = await BoMOnlineAPI({ read: chapterRef }, { signal });
                    if (signal.aborted) return null;

                    const mainKey = Object.keys(data.read)[0];
                    const chapterData = data.read[mainKey];
                    if (chapterData) {
                        setContent(chapterData);
                        setInitialLoad(false);
                        lastContentLoadTime.current = Date.now();
                        localStorage.setItem("chapterRef", chapterRef);
                        loadedChapterRefs.current = new Set([chapterRef]);

                        const currentSlug = window.location.pathname.replace(/^\/read\//, "");
                        // Keep the verse a deeplink pointed at: canonicalize to
                        // the verse slug, not the bare chapter (notes-E4).
                        const hv = highlightedVersesRef.current;
                        const expectedSlug = (hv?.length && verseIdToSlug(hv)) || slugify(chapterRef);
                        if (expectedSlug && expectedSlug !== currentSlug) {
                            window.history.replaceState(null, "", `/read/${expectedSlug}`);
                            document.title = chapterRef;
                        }

                        if (PASSAGE_NOTES_ENABLED) {
                            const sectionMap = buildSectionVerseIdsMap(chapterRef, chapterData);
                            if (Object.keys(sectionMap).length > 0) {
                                const notes = await fetchPassageNotesForSections(sectionMap, signal);
                                if (!signal.aborted) {
                                    setPassageNotesData(prev => ({ ...prev, ...notes }));
                                }
                            }
                        }
                        if (!signal.aborted) setPassageNotesLoading(false);
                    } else if (!signal.aborted) {
                        setPassageNotesLoading(false);
                    }
                    return chapterData;
                } finally {
                    // finally runs even on abort/unmount; guard the setState so
                    // it can't fire on an unmounted component.
                    if (!signal.aborted) setIsContentLoading(false);
                }
            },
            { abortPrevious: true }
        );
    }, [chapterRef, initialLoad, executeOperation]);

    // ---------------------------------------------------------
    // Auto-scroll to highlighted verse - debounced to prevent flickering
    // ---------------------------------------------------------
    const debouncedHighlightedVerses = useDebounce(highlightedVerses, 300);
    const landStopRef = useRef(null);
    useEffect(() => () => landStopRef.current?.(), []);
    
    useEffect(() => {
        if (!debouncedHighlightedVerses?.length || isContentLoading) return;
        // Only scroll when the highlight itself changed — appends used to
        // be excluded via an allChapters.length guard that also blocked
        // all multi-chapter highlight scrolling.
        const key = debouncedHighlightedVerses.join(",");
        if (lastScrolledHighlightKey.current === key) return;
        // Scroll to the SECTION containing the (max) highlighted verse — deep
        // links (e.g. from the fax modal) should land at the section heading for
        // context, not the bare verse. Falls back to the verse if it's sectionless.
        const maxVerse = Math.max(...debouncedHighlightedVerses);
        const verseElement = findVerseElement(maxVerse);
        if (verseElement) {
            lastScrolledHighlightKey.current = key;
            const section = verseElement.closest(".read-section");
            // A long section (Mormon 8:13–25 on a phone) would leave the verse
            // screens below its heading — then center the verse itself.
            const fits = section &&
                verseElement.getBoundingClientRect().top - section.getBoundingClientRect().top <= window.innerHeight * 0.45;
            // landTarget keeps re-landing while the chapter is still growing
            // (a first scroll that clamped at the document end left Helaman
            // 5:50 below the fold — R6 notes-D4); html scroll-padding clears
            // the fixed header and phone bottom nav.
            const verseId = maxVerse;
            landStopRef.current?.();
            landStopRef.current = landTarget(
                () => {
                    const v = findVerseElement(verseId);
                    return fits ? v?.closest(".read-section") || v : v;
                },
                { block: fits ? "start" : "center", behavior: "smooth" },
            );
        }
    }, [debouncedHighlightedVerses, isContentLoading]);

    // ---------------------------------------------------------
    // Pre-load short content - optimized
    // ---------------------------------------------------------
    useEffect(() => {
        if (!content || isContentLoading) return;
        
        const checkShortContent = () => {
            const doc = document.documentElement;
            const contentHeight = doc.scrollHeight;
            const viewportHeight = doc.clientHeight;

            if (
                contentHeight <= viewportHeight * 1.2 && 
                hasUserScrolled.current && 
                !nextChapterPreloaded.current &&
                nextChapterRef &&
                allChapters.length === 0
            ) {
                nextChapterPreloaded.current = true;
                loadNextChapter(false);
            }
        };
        
        const t = setTimeout(checkShortContent, 500);
        return () => clearTimeout(t);
    }, [content, nextChapterRef, loadNextChapter, allChapters.length, isContentLoading]);

    // ---------------------------------------------------------
    // Update URL - debounced to prevent excessive updates
    // ---------------------------------------------------------
    const debouncedHighlightedVersesForUrl = useDebounce(highlightedVerses, 500);
    
    useCanonicalReadSlug(
        debouncedHighlightedVersesForUrl
            ? verseIdToSlug(debouncedHighlightedVersesForUrl) || slugify(activeChapterRef)
            : null,
        match.url.replace(/^\/read\//, ""),
    );

    // ---------------------------------------------------------
    // Render all chapters - memoized to prevent unnecessary re-renders
    // ---------------------------------------------------------
    const buildContent = useCallback((readData) => {
        const combinedChapters = [
            { ref: chapterRef, data: readData },
            ...allChapters
        ].filter(ch => ch.data);

        return (
            <div className="read-content">
                {/* TOP NAV */}
                <div className="read-header-nav">
                    {/* Header prev/next = jump (full teardown via handleExplicitChapterNavigation); the footer next button = continue reading (appends). */}
                    {prevChapterRef ? (
                        <button onClick={goToPreviousChapter} className="btn btn-primary" aria-label={prevChapterRef}>
                            ◀<span className="read-nav-label"> {prevChapterRef}</span>
                        </button>
                    ) : (
                        <button className="btn btn-primary disabled" disabled>  ◀  </button>
                    )}
                    <h1 className="title lg-4 text-center h3">
                        {activeChapterRef || label("menu_read")}
                    </h1>
                    {nextChapterRef ? (
                        <button onClick={goToNextChapter} className="btn btn-primary" aria-label={nextChapterRef}>
                            <span className="read-nav-label">{nextChapterRef} </span>▶
                        </button>
                    ) : (
                        <button className="btn btn-primary disabled" disabled>  ▶ </button>
                    )}
                </div>

                {/* Chapter Navigation Bar */}
                <ChapterNav
                    chapterRef={activeChapterRef}
                    onChapterClick={handleExplicitChapterNavigation}
                />

                {/* MAIN CHAPTER CONTENTS */}
                {combinedChapters.map((chapItem) => (
                    <ChapterContent
                        key={chapItem.ref}
                        chapterItem={chapItem}
                        highlightedVerses={highlightedVerses}
                        hoveredVerse={hoveredVerse}
                        setHoveredVerse={setHoveredVerse}
                        activeChapterRef={activeChapterRef}
                        DEBUG_SKELETON={DEBUG_SKELETON}
                        passageNotesData={passageNotesData}
                        passageNotesLoading={passageNotesLoading}
                    />
                ))}

                {/* Loading indicator for content: before the first chapter, or
                    while the next one is appended. Not while the initial load
                    is only fetching passage notes for a chapter already on
                    screen: that left a skeleton under the text which the
                    chapter shoved off-screen and then removed (CLS ~0.55). */}
                {isContentLoading && (combinedChapters.length === 0 || isOperationRunning("loadNext")) && <SkeletonLoader />}

                {/* If no data at all and not loading, show skeleton */}
                {!readData && combinedChapters.length === 0 && !isContentLoading && <SkeletonLoader />}

                {/* Manual NEXT button at the bottom */}
                {!!readData && !DEBUG_SKELETON && (
                    <div className="read-section-footer">
                        {nextChapterRef ? (
                            <button 
                                onClick={() => loadNextChapter(true)}
                                className="btn btn-primary btn-lg"
                                style={{ minWidth: '200px' }}
                                disabled={isContentLoading}
                            >
                                {isOperationRunning("loadNext") || isContentLoading ? (
                                    <>
                                        <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                                        <span style={{ marginLeft: '8px' }}></span>
                                    </>
                                ) : (
                                    <>{nextChapterRef} ▶</>
                                )}
                            </button>
                        ) : (
                            <div className="text-muted">
                      
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    }, [
        chapterRef, 
        allChapters, 
        prevChapterRef, 
        nextChapterRef, 
        goToPreviousChapter, 
        goToNextChapter, 
        activeChapterRef, 
        handleExplicitChapterNavigation,
        highlightedVerses,
        hoveredVerse,
        isContentLoading,
        isOperationRunning,
        loadNextChapter,
        passageNotesData,
        passageNotesLoading,
    ]);

    // ---------------------------------------------------------
    // Final render with loading state consideration
    // ---------------------------------------------------------
    return (
        <div className="container" style={{ display: 'block' }}>
            <div id="page" className="read">
                {buildContent(content)}
            </div>
        </div>
    );
}
