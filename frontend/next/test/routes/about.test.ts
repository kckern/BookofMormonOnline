import { test, expect } from '@playwright/test'
import { expectSsrPage } from '../helpers/ssr'

test.describe('About route /about', () => {
  test('/about renders SSR content', async ({ request }) => {
    await expectSsrPage(request, '/about', { titleIncludes: 'about' })
  })
})

test.describe('Policy routes', () => {
  for (const [path, title] of [['/about/privacy', 'privacy policy'], ['/about/tos', 'terms of service']]) {
    test(`${path} renders the full policy`, async ({ request }) => {
      const html = await expectSsrPage(request, path, { titleIncludes: title })
      expect(html.length).toBeGreaterThan(8000)
    })
  }
  test('unknown policy is 404', async ({ request }) => {
    expect((await request.get('/about/nope')).status()).toBe(404)
  })
  test('home links to the privacy policy', async ({ request }) => {
    expect(await (await request.get('/')).text()).toContain('href="/about/privacy"')
  })
})
