// .mjs, not .ts: Next must load this at runtime, and a .ts config forces typescript
// (a dev dependency) to stay in the production image.
/** @type {import('next').NextConfig} */
const config = {
  // Allow the GraphQL backend (same host) during SSR fetch
  experimental: {},

  // Suppress Next.js warning about cross-origin image URLs from media CDN
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'media.bookofmormon.online' },
    ],
  },

}

export default config
