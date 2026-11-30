export const ANDROID_PACKAGE_NAME = 'online.bookofmormon.twa'

// Google Play app-signing certificate, recovered from generated APK metadata
// for the existing version-code 2 bundle. This is intentionally the Play
// app-signing certificate, not the replaceable upload-key certificate.
export const ANDROID_APP_SIGNING_SHA256 =
  'AA:03:3F:59:4A:10:FB:EE:19:75:6D:5A:D9:6F:FF:92:49:A5:50:B4:A5:5B:96:33:0F:13:D2:09:BB:13:BF:A0'

// The logo/splash field colour: the navy behind the gold book in every icon
// (public/icons/icon-*-maskable.png) and the pre-hydration shell background in
// webapp/index.html. theme_color and background_color are the SAME value so the
// Android splash, the status bar and the first painted frame never change
// colour; layout.tsx (SSR theme-color) reads it from here too.
export const PWA_BRAND_COLOR = '#323b4d'

export const PWA_MANIFEST = {
  id: '/',
  name: 'Book of Mormon Online',
  short_name: 'BkMrmn',
  description:
    'A dynamic, social study resource for all students of the Book of Mormon',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  orientation: 'portrait-primary',
  background_color: PWA_BRAND_COLOR,
  theme_color: PWA_BRAND_COLOR,
  categories: ['books', 'education', 'reference', 'religion'],
  lang: 'en',
  dir: 'ltr',
  icons: [
    {
      src: '/icons/icon-192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/icons/icon-192-maskable.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: '/icons/icon-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/icons/icon-512-maskable.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
  shortcuts: [
    { name: 'Read', short_name: 'Read', url: '/read' },
    { name: 'Study', short_name: 'Study', url: '/study' },
    { name: 'People', short_name: 'People', url: '/people' },
    { name: 'Theater', short_name: 'Theater', url: '/theater' },
  ],
  iarc_rating_id: 'e84b072d-71b3-4d3e-86ae-31a8ce4e53b7',
  prefer_related_applications: false,
  related_applications: [],
} as const

// Korean edition (몰몬경.kr). Same app id/scope/icons/colours; only the
// user-visible strings change. Names follow the site chrome (labels table
// home_title = '몰몬경·KR'), shortcut names the Korean menu labels (menu_study,
// menu_people, menu_theater; menu_read is untranslated in the table, so 읽기).
export const PWA_MANIFEST_KO = {
  ...PWA_MANIFEST,
  name: '몰몬경·KR',
  short_name: '몰몬경·KR',
  description: '읽기 쉬운 본문과 문맥 요약, 해설, 미술, 지도, 인물, 장소 및 학습 자료를 통해 몰몬경을 탐구해 보세요.',
  lang: 'ko',
  shortcuts: [
    { name: '읽기', short_name: '읽기', url: '/read' },
    { name: '학습', short_name: '학습', url: '/study' },
    { name: '인물', short_name: '인물', url: '/people' },
    { name: '극장', short_name: '극장', url: '/theater' },
  ],
} as const

// Manifest for an internal language code (langForHost). Languages without a
// localized manifest get the English one.
export function pwaManifestFor(lang: string) {
  return lang === 'ko' ? PWA_MANIFEST_KO : PWA_MANIFEST
}

export const ANDROID_ASSET_LINKS = [
  {
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: ANDROID_PACKAGE_NAME,
      sha256_cert_fingerprints: [ANDROID_APP_SIGNING_SHA256],
    },
  },
] as const

