import { useMemo, memo, useRef, useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ReactTooltip from 'react-tooltip';
import { slugify, memoizedLookupReference } from '../../../utils/scriptureUtils';
import { label, determineLanguage } from '../../../models/Utils';
import labelOr from '../../Home/tiles/_ds/labelOr';

const lang = determineLanguage();

/**
 * Roving-tabindex step for the chapter grid (WAI-ARIA APG "roving tabindex").
 * Left/Right step one chapter, Home/End jump to the ends, Up/Down move to the
 * nearest cell in the previous/next visual row (`rects` = each cell's
 * {top,left,width}; without layout they step one chapter). Returns the new
 * index, or null for keys the grid does not handle.
 */
export function nextChapterIndex(key, index, count, rects) {
    if (!count) return null;
    const clamp = (i) => Math.max(0, Math.min(count - 1, i));
    switch (key) {
        case 'ArrowRight': return clamp(index + 1);
        case 'ArrowLeft': return clamp(index - 1);
        case 'Home': return 0;
        case 'End': return count - 1;
        case 'ArrowDown':
        case 'ArrowUp': {
            const dir = key === 'ArrowDown' ? 1 : -1;
            const cur = rects?.[index];
            if (!cur || !cur.width) return clamp(index + dir);
            const cx = cur.left + cur.width / 2;
            let rowTop = null;
            let best = null;
            for (let i = index + dir; i >= 0 && i < count; i += dir) {
                const r = rects[i];
                if (!r) continue;
                if (dir > 0 ? r.top <= cur.top + 1 : r.top >= cur.top - 1) continue; // same row
                if (rowTop === null) rowTop = r.top;
                if (Math.abs(r.top - rowTop) > 1) break; // past the adjacent row
                const d = Math.abs(r.left + r.width / 2 - cx);
                if (best === null || d < best.d) best = { i, d };
            }
            return best ? best.i : index;
        }
        default: return null;
    }
}

/**
 * Chapter navigation grid component - memoized for performance.
 * One Tab stop (the current chapter): arrow keys, Home and End move within
 * the grid, Enter opens. Before this the 239 links were 239 Tab stops between
 * the skip link and the text (desk review 2026-11-30, H11 follow-up).
 * @param {string} chapterRef - Current chapter reference
 * @param {Function} onChapterClick - Callback when chapter is clicked
 */
export const ChapterNav = memo(({ chapterRef, onChapterClick }) => {
    const navigate = useNavigate();

    // Static data - these never change
    const chapterCounts = [22,33,7,1,1,1,1,29,63,16,30,1,9,15,10];
    const book_keys = ["1_ne", "2_ne", "jacob", "enos", "jarom", "omni", "w_of_m", "mosiah", "alma", "helaman", "3_ne", "4_ne", "mormon", "ether", "moroni"];

    // Memoize book names and firsts - these are expensive label lookups
    const { bookNames, bookFirsts } = useMemo(() => ({
        bookNames: book_keys.map((book) => label(book)),
        bookFirsts: book_keys.map((book) => `${book}_first`).map(i => label(i))
    }), []);

    // Memoize current chapter's first verse ID
    const currentChapterFirstVerseId = useMemo(() => {
        try {
            return memoizedLookupReference(chapterRef, lang).verse_ids[0];
        } catch (error) {
            console.error("Error looking up current chapter reference:", chapterRef, error);
            return null;
        }
    }, [chapterRef]);

    // Memoize all chapter verse IDs with efficient caching
    const allChapterVerseIds = useMemo(() => {
        const chapterVerseMap = new Map();
        let bookIndex = 0;

        for(let bookChapterCount of chapterCounts) {
            const book = bookNames[bookIndex++];
            for(let i = 1; i <= bookChapterCount; i++) {
                const chapter = `${book} ${i}`;
                try {
                    const verseIds = memoizedLookupReference(chapter, lang).verse_ids;
                    chapterVerseMap.set(chapter, verseIds[0]);
                } catch (error) {
                    console.error("Error looking up chapter reference:", chapter, error);
                    chapterVerseMap.set(chapter, null);
                }
            }
        }
        return chapterVerseMap;
    }, [bookNames]);

    // One entry per chapter, in grid order
    const items = useMemo(() => {
        const result = [];
        let bookIndex = 0;
        for(let bookChapterCount of chapterCounts) {
            const book = bookNames[bookIndex];
            const firstLetterOfBook = bookFirsts[bookIndex];
            const bookKey = book_keys[bookIndex]; // Use original book key for unique keys
            for(let i = 1; i <= bookChapterCount; i++) {
                const chapter = `${book} ${i}`;
                const boxChapterFirstVerseId = allChapterVerseIds.get(chapter);
                result.push({
                    chapter,
                    key: `${bookKey}-${i}`,
                    isFirst: i === 1,
                    glyph: i === 1 ? firstLetterOfBook : i,
                    isActive: !!(boxChapterFirstVerseId && currentChapterFirstVerseId &&
                        boxChapterFirstVerseId === currentChapterFirstVerseId),
                });
            }
            bookIndex++;
        }
        return result;
    }, [bookNames, bookFirsts, allChapterVerseIds, currentChapterFirstVerseId]);

    // Roving tab stop: the current chapter until the reader arrows elsewhere.
    const activeIndex = Math.max(0, items.findIndex((it) => it.isActive));
    const [focusIndex, setFocusIndex] = useState(null);
    useEffect(() => { setFocusIndex(null); }, [chapterRef]);
    const tabStop = focusIndex ?? activeIndex;
    const linkRefs = useRef([]);

    const handleKeyDown = useCallback((e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const index = linkRefs.current.indexOf(e.target);
        if (index < 0) return;
        const rects = linkRefs.current.map((el) => el?.getBoundingClientRect());
        const next = nextChapterIndex(e.key, index, items.length, rects);
        if (next === null) return;
        // The grid owns these keys while it has focus: without this, Read's
        // document-level shortcuts would also change chapter (Left/Right) or
        // scroll to a verse (Up/Down).
        e.preventDefault();
        e.stopPropagation();
        setFocusIndex(next);
        linkRefs.current[next]?.focus();
    }, [items.length]);

    const boxes = useMemo(() => items.map((it, index) => {
        const handleChapterClick = (e) => {
            e.preventDefault();
            if (onChapterClick) {
                onChapterClick(it.chapter);
            }
            navigate(`/read/${slugify(it.chapter)}`);
        };
        return (
            <Link
                to={`/read/${slugify(it.chapter)}`}
                onClick={handleChapterClick}
                onFocus={() => setFocusIndex(index)}
                ref={(el) => { linkRefs.current[index] = el; }}
                tabIndex={index === tabStop ? 0 : -1}
                aria-label={it.chapter}
                aria-current={it.isActive ? "page" : undefined}
                className={`chapter-box ${it.isFirst ? "first" : ""} ${it.isActive ? "active" : ""}`}
                data-tip={it.chapter}
                data-for="chapter-nav-tip"
                key={it.key} // Use bookKey instead of translated book name
            >
                {it.glyph}
            </Link>
        );
    }), [items, tabStop, onChapterClick, navigate]);

    return (
        <nav
            className="chapter-nav"
            aria-label={labelOr("chapter_navigation", "Chapters")}
            onKeyDown={handleKeyDown}
        >
            <ReactTooltip id="chapter-nav-tip" place="top" effect="solid" />
            {boxes}
        </nav>
    );
});

ChapterNav.displayName = 'ChapterNav';
