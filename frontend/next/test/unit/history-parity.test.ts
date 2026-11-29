import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LOST_PAGES_NARRATIVES } from '../../lib/historyNarratives'
import { HISTORY_COLLECTIONS } from '../../lib/historyCollections'

// The Next image can't import the webapp tree, so the SSR tables mirror the app's.
// These tests fail when they drift (the CRA and crawler views must group alike).
const web = (f: string) => readFileSync(join(__dirname, '../../../webapp/src/views/History', f), 'utf8')

test('SSR narrative table matches the app (keys, titles, gaps, order)', () => {
  const src = web('narratives.js')
  const keys = [...src.matchAll(/key: "([^"]+)"/g)].map((m) => m[1])
  expect(LOST_PAGES_NARRATIVES.map((n) => n.key)).toEqual(keys)
  for (const n of LOST_PAGES_NARRATIVES) {
    expect(src, n.key).toContain(`title: "${n.title}"`)
    if (n.gap) expect(src, n.key).toContain(n.gap)
  }
})

test('every SSR collection exists in the app sections registry (path, archive, title)', () => {
  const src = web('sections.js')
  for (const c of HISTORY_COLLECTIONS) {
    expect(src, c.key).toContain(`path: "${c.path}"`)
    expect(src, c.key).toContain(`title: "${c.title}"`)
    if (c.key !== 'joseph-smith' && c.key !== 'witnesses') expect(src, c.key).toContain(`archive: "${c.archive}"`)
  }
})
