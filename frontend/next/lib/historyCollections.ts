// Pure data (no React/Next imports) so unit tests can load it.
// Blurbs mirror webapp/src/views/History/sections.js.
export interface HistoryCollection {
  key: string
  path: string
  archive: string
  title: string
  blurb: string
  unit: string
}

export const HISTORY_COLLECTIONS: HistoryCollection[] = [
  { key: 'joseph-smith', path: '/history/joseph-smith', archive: 'joseph-smith-statements', title: 'Joseph Smith', blurb: 'Statements by Joseph Smith about the Book of Mormon.', unit: 'statements' },
  { key: 'witnesses', path: '/history/witnesses', archive: 'witnesses', title: 'The Witnesses', blurb: 'Those who testified they saw and handled the plates.', unit: 'accounts' },
  { key: 'translation', path: '/history/translation', archive: 'translation', title: 'Translation Process', blurb: 'How the Book of Mormon was brought forth and rendered into English.', unit: 'documents' },
  { key: 'reception', path: '/history/reception', archive: 'reception', title: 'Reception History', blurb: 'How the book was reviewed, attacked, and defended in its own day.', unit: 'documents' },
  { key: 'lost-116-pages', path: '/history/lost-116-pages', archive: 'lost-116-pages', title: 'The Lost 116 Pages', blurb: 'Primary sources on what the lost manuscript contained.', unit: 'sources' },
]
