import { test, expect } from '@playwright/test'

test.describe('Android TWA association resources', () => {
  test('SSR documents link the manifest and install icons', async ({ request }) => {
    const html = await (await request.get('/about')).text()
    expect(html).toContain('rel="manifest" href="/manifest.json"')
    expect(html).toContain('rel="apple-touch-icon"')
    expect(html).toContain('name="theme-color" content="#323b4d"')
    expect(html).toContain('href="/icons/apple-touch-icon.png"')
  })
  test('/manifest.json is a web manifest, never the CRA HTML shell', async ({ request }) => {
    const response = await request.get('/manifest.json')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/manifest+json')

    const manifest = await response.json()
    expect(manifest.name).toBe('Book of Mormon Online')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sizes: '192x192' }),
        expect.objectContaining({ sizes: '512x512' }),
      ])
    )
  })

  test('manifest colours match the logo field (#323b4d) and its icons serve', async ({ request }) => {
    const manifest = await (await request.get('/manifest.json')).json()
    expect(manifest.theme_color).toBe('#323b4d')
    expect(manifest.background_color).toBe('#323b4d')
    expect(manifest.id).toBe('/')
    expect(manifest.icons.filter((i: { purpose: string }) => i.purpose === 'maskable')).toHaveLength(2)
    for (const icon of [...manifest.icons, { src: '/icons/apple-touch-icon.png' }]) {
      const r = await request.get(icon.src)
      expect(r.status(), icon.src).toBe(200)
      expect(r.headers()['content-type'], icon.src).toContain('image/png')
    }
  })

  test('Korean host manifest returns the Korean name, same colours', async ({ request }) => {
    const headers = { 'x-forwarded-host': 'xn--289a67xla.kr', 'x-forwarded-proto': 'https' }
    const manifest = await (await request.get('/manifest.json', { headers })).json()
    expect(manifest.name).toBe('몰몬경·KR')
    expect(manifest.short_name).toBe('몰몬경·KR')
    expect(manifest.lang).toBe('ko')
    expect(manifest.theme_color).toBe('#323b4d')
    expect(manifest.background_color).toBe('#323b4d')
    expect(manifest.start_url).toBe('/')
  })

  test('/offline.html is the static offline page, never an SSR shell', async ({ request }) => {
    const response = await request.get('/offline.html')
    expect(response.status()).toBe(200)
    expect(response.headers()['x-bom-render-mode']).toBe('cra')
    const html = await response.text()
    expect(html).toContain('data-bom-offline')
    expect(html).not.toContain('/_next/')
  })

  test('/.well-known/assetlinks.json delegates to the existing Play identity', async ({ request }) => {
    const response = await request.get('/.well-known/assetlinks.json')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/json')

    const links = await response.json()
    expect(links).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'online.bookofmormon.twa',
          sha256_cert_fingerprints: [
            'AA:03:3F:59:4A:10:FB:EE:19:75:6D:5A:D9:6F:FF:92:49:A5:50:B4:A5:5B:96:33:0F:13:D2:09:BB:13:BF:A0',
          ],
        },
      },
    ])
  })
})
