# History layout checks

`node scripts/history-audit/layout-check.mjs [http://localhost:8201] [--max-cls=0.1] [--shots=DIR]`  (--shots saves a screenshot per page/viewport for eyeball or external diffing)

Opens every History page at desktop and phone widths, fails on layout shift above the
threshold, horizontal scroll, or a card grid whose column count doesn't follow its item
count, then walks the document popup (crumb, "More…" link, Next swaps the document, gold
quote rule). This is the repo's regression check for the document view and the shared
History design system (`frontend/webapp/src/views/History/ds/`). Spec:
`docs/specs/2026-11-29-history-design-system.md`.

Note: on the Vite dev server a few shifts come from lazily injected CSS; run it against a
bundled build for the cleanest numbers.
