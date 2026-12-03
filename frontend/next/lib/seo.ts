import type { Metadata } from 'next'
import { cache } from 'react'
import { headers } from 'next/headers'
import { LANG_HOST, bcp47, safeHost, ogLocale, isNonIndexableLanguageHost } from './locales'
import { seoIntentForPath } from './features'
import { getLabels } from './labels'
import { seoEntityDescription, seoImageAlt, seoPageDescription, type SeoCopyKey } from './seo-copy'

// Constants mirrored from the PHP SSR box head (the parity benchmark).
export const SITE_SUFFIX = 'Book of Mormon Online'
export const DEFAULT_TITLE = 'Book of Mormon Online: A Book of Mormon Study Resource'
// Full default body text (two paragraphs) — the PHP box renders this verbatim and
// derives the meta description from its first 159 chars.
export const DEFAULT_BODY =
  'Book of Mormon Online is an interactive study resource designed to enhance accessibility and comprehension of the Book of Mormon. The text is broken into digestible sections, each supplemented with narrative synopses emphasizing context and connections. The platform is enriched with images, commentary, audio resources, and quick links to a database featuring people, places, facsimiles, maps, and events within the Book of Mormon, supported by historical and analytical resources to facilitate comprehensive research and study. \n\nDesigned for both casual and serious students of the Book of Mormon, Book of Mormon Online provides a systematic, immersive study experience complete with context explanations and multimedia support. Whether the student is seeking a basic overview or detailed study, the website presents narrative expositions, doctrinal commentary, artistic interpretations, study groups, and other multimedia offerings to foster an engaging, interactive experience for gaining a thorough understanding and appreciation for the text, narratives, characters, and teachings of the Book of Mormon.'
// Default body paragraph is NOT in the labels table (verified) — per-language here.
// English = the existing DEFAULT_BODY constant; Korean captured from 몰몬경.kr.
const DEFAULT_BODY_BY_LANG: Record<string, string> = {
  en: DEFAULT_BODY,
  ko: '몰몬경·KR은 몰몬경의 글에 가능한 한 쉽게 접근할 수 있도록 도모하는 학습 자원이다. 문맥과 연결에 초점을 맞춰 정리된 소제목들과 구절 각각에 요약된 해설이 독자 친화적으로 글을 분할하여 이해를 돕는다.\n\n본문은 이미지, 해설, 오디오가 더해져 한층 보완되고 인물, 장소, 스캔 사본, 지도 및 사건들의 데이터베이스가 연결된다. 추가된 역사적이고 분석적인 자원들의 제공 역시 깊이 있는 연구와 학습이 가능하도록 해준다.',
}

// cache() dedupes per request (defaultMetadata + buildMetadata both call it). On a
// labels-fetch failure, degrade to the English chrome rather than 500 the non-en page.
export const getSiteChrome = cache(async (): Promise<{ siteSuffix: string; defaultTitle: string; defaultBody: string }> => {
  const enChrome = { siteSuffix: SITE_SUFFIX, defaultTitle: DEFAULT_TITLE, defaultBody: DEFAULT_BODY }
  const lang = (await headers()).get('x-lang') ?? 'en'
  if (lang === 'en') return enChrome
  try {
    const labels = await getLabels()
    const homeTitle = labels['home_title'] ?? SITE_SUFFIX
    const homeHeading = labels['home_heading'] // required for a fully-localized default title
    return {
      siteSuffix: homeTitle,
      defaultTitle: homeHeading ? `${homeTitle}: ${homeHeading}` : DEFAULT_TITLE,
      defaultBody: DEFAULT_BODY_BY_LANG[lang] ?? DEFAULT_BODY,
    }
  } catch {
    return enChrome // labels outage → English chrome (page content is unaffected)
  }
})

// Fixed nav list rendered in the default shell, in PHP-box order.
export const DEFAULT_NAV: ReadonlyArray<{ href: string; label: string }> = [
  { href: '/contents', label: 'Table of Contents' },
  { href: '/timeline', label: 'Timeline' },
  { href: '/map', label: 'Map' },
  { href: '/people', label: 'People' },
  { href: '/places', label: 'Places' },
  { href: '/fax', label: 'Facsimiles' },
  { href: '/about', label: 'About' },
  { href: '/about/privacy', label: 'Privacy Policy' },
  { href: '/about/tos', label: 'Terms of Service' },
]
const KEYWORDS = 'Mormon, Book of Mormon, Book of Mormon Study, Read the Book of Mormon'
const TWITTER_SITE = '@BkMormonOnline'
const FB_APP_ID = '806253479718989'

// The PHP box truncates every description to a hard 159 chars + '…' (no word
// boundary). Verified across root/page/textblock/people/place/about: len == 160.
// The PHP box collapses horizontal whitespace (spaces/tabs) but PRESERVES
// newlines, then hard-truncates to 159 chars + '…'. Newlines count toward the
// limit (visible on /about, whose description keeps a '\n\n' paragraph break).
export function truncateDesc(text: string, max = 159): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max) + '…' : t
}

export function sanitizeMetadataText(value: string): string {
  return (value ?? '')
    .replace(/\[c\][^\[]*\[\/c\]/gi, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_~`>#]+/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&#8217;|&rsquo;/gi, '’')
    .replace(/&#8212;|&mdash;/gi, '—')
    .replace(/\s+/g, ' ')
    .trim()
}

// Strip [c]id[/c] citation markers and HTML tags from text-block content,
// decode the handful of entities the data contains, collapse whitespace.
export function stripMarkup(html: string): string {
  return (html ?? '')
    .replace(/\[c\][^\[]*\[\/c\]/g, ' ') // citation markers: [c]1012904101[/c]
    .replace(/<[^>]+>/g, '') // html tags — PHP strip_tags removes with no space
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8217;|&rsquo;/g, '’')
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ') // collapse spaces/tabs but keep newlines (see truncateDesc)
    .trim()
}

interface SeoInput {
  /** Page-specific title, e.g. "1 Nephi 5:17–19 | Lehi's Family Reunion". */
  title: string
  /** Raw description text; sanitized and truncated before emission. */
  description: string
  /** Route path used for canonical, og:url, and the og image. */
  path: string
  /** Append " • Book of Mormon Online" (default true; false for the literal default title). */
  withSuffix?: boolean
  /** Subtitle line drawn on the OG card (e.g. section name). */
  ogSub?: string
  /** Thumbnail id/slug for the og:image card (art id, or people/place slug). */
  ogImg?: string
  /** Which media type ogImg addresses (drives the /og imgtype param). */
  ogImgType?: 'art' | 'people' | 'places'
  /** Emit hreflang alternates (default true; false for language-variant slugs, e.g. /특별반). */
  hreflang?: boolean
  /** Absolute canonical URL override (used for both canonical + og:url). For pages that
   *  consolidate cross-host to a fixed origin, e.g. /read → the en apex. */
  canonicalUrl?: string
  /** Language override for the og-card lang param + naver tag (defaults to the x-lang
   *  header). /read passes 'en' because its content is English on every host. */
  lang?: string
  /** Semantic surface controls Open Graph/schema expectations. */
  surface?: 'website' | 'collection' | 'article' | 'profile'
  /** Localized fallback copy key when the supplied description is blank. */
  fallbackKey?: SeoCopyKey
  /** Accessible description for the generated social card. */
  imageAlt?: string
  /** Force `noindex, follow` regardless of path/host intent (slug-chooser pages). */
  noindex?: boolean
}

// Absolute URL for the current request host (self-referential, like the canonical).
export async function absoluteUrl(path: string): Promise<string> {
  const h = await headers()
  const host = safeHost(h.get('x-forwarded-host') ?? h.get('host'))
  // Every registered public origin is HTTPS-only. Internal localhost harnesses
  // may still use http, but client-influenced proxy headers must never downgrade
  // production canonical or social URLs.
  const proto = host.split(':')[0].toLowerCase() === 'localhost'
    ? (h.get('x-forwarded-proto') ?? 'http')
    : 'https'
  return `${proto}://${host}${path}`
}

// The host-derived language for this request (matches x-lang set in middleware).
export async function currentLang(): Promise<string> {
  return (await headers()).get('x-lang') ?? 'en'
}

// hreflang alternates for the backend-supported language domains + x-default.
// Slugs are language-invariant, so the path is identical across every domain.
function hreflangLanguages(path: string): Record<string, string> {
  const langs: Record<string, string> = {}
  for (const [code, host] of Object.entries(LANG_HOST)) {
    langs[bcp47(code)] = `https://${host}${path}`
  }
  langs['x-default'] = `https://${LANG_HOST.en}${path}`
  return langs
}

// Single source of truth for the head tag-set the PHP box emits, expressed as a
// Next.js Metadata object. Uses title.absolute for exact control so the layout
// template never double-appends the suffix.
export async function buildMetadata(input: SeoInput): Promise<Metadata> {
  const { title, description, path, withSuffix = true, ogSub, ogImg, ogImgType, hreflang = true, canonicalUrl, lang: langOverride, surface = 'article', fallbackKey, imageAlt, noindex: forceNoindex = false } = input
  const { siteSuffix } = await getSiteChrome()
  const fullTitle = withSuffix ? `${title} • ${siteSuffix}` : title

  const h = await headers()
  const lang = langOverride ?? h.get('x-lang') ?? 'en'
  const cleanDescription = sanitizeMetadataText(description)
  const fallback = fallbackKey ? seoPageDescription(lang, fallbackKey) : seoEntityDescription(lang, title)
  const desc = truncateDesc(cleanDescription || fallback)

  // og:image — our next/og route replaces the retired GD preview service.
  // Path-based identity keeps URLs clean and the card content matches the page.
  const ogParams = new URLSearchParams({ title })
  if (ogSub) ogParams.set('sub', ogSub)
  if (lang !== 'en') ogParams.set('lang', lang)
  if (ogImg) {
    ogParams.set('img', ogImg)
    if (ogImgType) ogParams.set('imgtype', ogImgType)
  }
  const ogImage = `/og?${ogParams.toString()}`

  const abs = canonicalUrl ?? (await absoluteUrl(path))
  const origin = new URL(abs).origin
  const ogImageAbs = new URL(ogImage, origin).toString()
  const alt = imageAlt ?? seoImageAlt(lang, title)
  const intent = seoIntentForPath(path)
  const requestHost = h.get('x-forwarded-host') ?? h.get('host')
  const noindex = forceNoindex || intent === 'noindex' || isNonIndexableLanguageHost(requestHost)
  const alternateLocale = hreflang
    ? Object.keys(LANG_HOST).filter((code) => code !== lang).map(ogLocale)
    : []
  const ogType = surface === 'website' || surface === 'collection'
    ? 'website'
    : surface === 'profile'
      ? 'profile'
      : 'article'

  return {
    title: { absolute: fullTitle },
    description: desc,
    ...(lang === 'en' ? { keywords: KEYWORDS } : {}),
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
    alternates: {
      canonical: abs,
      ...(hreflang && seoIntentForPath(path) === 'crawl'
        ? { languages: hreflangLanguages(path) }
        : {}),
    },
    openGraph: {
      title: fullTitle,
      description: desc,
      url: abs,
      type: ogType,
      siteName: siteSuffix,
      locale: ogLocale(lang),
      alternateLocale,
      images: [{ url: ogImageAbs, secureUrl: ogImageAbs, width: 1200, height: 630, alt }],
    },
    twitter: {
      card: 'summary_large_image',
      site: TWITTER_SITE,
      creator: TWITTER_SITE,
      title: fullTitle,
      description: desc,
      images: [{ url: ogImageAbs, alt }],
    },
    other: {
      'fb:app_id': FB_APP_ID,
      'twitter:domain': new URL(abs).hostname,
      ...(lang === 'ko' ? { 'naver-site-verification': '2e4aebbde9e85f415075e53c9ebcad129e3a83e4' } : {}),
    },
  }
}

// The generic fallback metadata the PHP box serves for any route it has no
// specific handler for (e.g. /search, /user, /objects, and the homepage).
export async function defaultMetadata(path = '/'): Promise<Metadata> {
  const { defaultTitle, defaultBody } = await getSiteChrome()
  const key: SeoCopyKey = path === '/search' ? 'search' : path === '/user' ? 'user' : 'home'
  const lang = await currentLang()
  return buildMetadata({ title: defaultTitle, description: seoPageDescription(lang, key) || defaultBody, path, withSuffix: false, fallbackKey: key, surface: 'website' })
}
