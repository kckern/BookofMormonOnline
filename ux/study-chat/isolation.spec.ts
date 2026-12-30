import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, restrictRequests } from './readers'

test('blocks redirects before reaching remote or unowned loopback destinations', async ({ page }) => {
  let hits = 0
  const redirects: string[] = []
  const sink = createServer((_, response) => {
    hits++
    response.end()
  })
  const listen = async (server: typeof sink) => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    return 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  }
  const unowned = await listen(sink)
  const source = createServer((request, response) => {
    redirects.push(request.url!)
    const location = request.url === '/remote' ? 'https://remote.invalid/' : unowned
    response.writeHead(307, { location }).end()
  })
  try {
    const origin = await listen(source)
    await restrictRequests(page.context(), new Set([origin]))
    for (const path of ['/remote', '/loopback']) {
      await expect(page.goto(origin + path)).rejects.toThrow('ERR_BLOCKED_BY_CLIENT')
    }
    expect(redirects).toEqual(['/remote', '/loopback'])
    expect(hits).toBe(0)
  } finally {
    source.close()
    sink.close()
  }
})

test('isolates reader sessions', async ({ readers }) => {
  expect(new Set(Object.values(readers).map(page => page.context())).size).toBe(3)
  const tokens = await Promise.all(Object.values(readers).map(page =>
    page.evaluate(() => localStorage.getItem('token'))))
  expect(tokens.every(Boolean) && new Set(tokens).size === 3).toBe(true)
})
