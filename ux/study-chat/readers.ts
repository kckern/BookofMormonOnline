import { test as base, expect, type Page, type BrowserContext } from '@playwright/test'
import { roles, fixture, signedIn } from '../../backend/scripts/study-chat/fixtures'
import { host, localOrigin } from '../../backend/scripts/study-chat/target'

export { expect }
type Readers = Record<typeof roles[number], Page>

export async function loseNextMessageAck(page: Page) {
  await page.evaluate(() => {
    const socket = (window as any).__messengerSocket
    const send = socket.emitWithAck.bind(socket)
    socket.emitWithAck = async (event: string, ...args: unknown[]) => {
      const result = await send(event, ...args)
      if (event === 'send_message' && result.success) {
        socket.emitWithAck = send
        throw Error('Timeout')
      }
      return result
    }
  })
}

async function disconnectReader(page: Page) {
  await page.evaluate(async () => {
    const socket = (window as any).__messengerSocket
    const engine = socket?.io.engine
    socket?.disconnect()
    if (engine?.readyState === 'closing') {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Socket drain timeout')), 10000)
        engine.once('close', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  })
}

export async function closePages(context: BrowserContext) {
  const pages = context.pages()
  try {
    await Promise.all(pages.map(disconnectReader))
  } finally {
    await Promise.all(pages.map(page => page.close()))
    await context.unrouteAll({ behavior: 'wait' })
  }
}

async function closeReaders(contexts: BrowserContext[]) {
  const results = await Promise.allSettled(contexts.map(async context => {
    try {
      await closePages(context)
    } finally {
      await context.close()
    }
  }))
  for (const result of results) {
    if (result.status === 'rejected') {
      console.log('STUDY_STAGE reader-teardown')
      throw result.reason
    }
  }
}

export async function restrictRequests(context: BrowserContext, origins: Set<string>) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!origins.has(url.origin)) return route.abort('blockedbyclient')
    url.hostname = host
    const response = await route.fetch({ url: url.href, maxRedirects: 0 }).catch(() => null)
    if (!response) return route.abort()
    try {
      if (response.status() >= 300 && response.status() < 400 && response.status() !== 304)
        await route.abort('blockedbyclient')
      else await route.fulfill({ response })
    } finally {
      await response.dispose()
    }
  })
  await context.routeWebSocket('**/*', socket => {
    const url = new URL(socket.url())
    if (url.hostname === host && origins.has(url.origin.replace(/^ws:/, 'http:'))) socket.connectToServer()
    else void socket.close()
  })
}

export const test = base.extend<{ readers: Readers }>({
  readers: async ({ browser, viewport, isMobile, hasTouch }, use, info) => {
    const origin = await localOrigin(host, Number(process.env.STUDY_WEB_PORT))
    const origins = new Set([origin])
    for (const name of ['staging.study.test', 'apex.study.test']) {
      try { origins.add(await localOrigin(name, Number(process.env.STUDY_WEB_PORT))) } catch {}
    }
    const passwords = JSON.parse(process.env.STUDY_PASSWORDS!)
    const contexts: BrowserContext[] = []
    const readers = {} as Readers
    let stage = 'context'
    try {
      for (const [i, role] of roles.entries()) {
        const context = await browser.newContext({ viewport, isMobile, hasTouch, baseURL: origin, serviceWorkers: 'block' })
        contexts.push(context)
        await restrictRequests(context, origins)
        const page = await context.newPage()
        readers[role] = page
        const user = fixture().users[i]!
        stage = 'navigation'
        await page.goto('/home/user', { waitUntil: 'domcontentloaded' })
        stage = 'form'
        await page.locator('#username').fill(user, { timeout: 30000 })
        await page.locator('#password').fill(passwords[i])
        stage = 'login'
        await page.locator('.Login button.login').first().click()
        await expect(page.locator('#username')).toBeHidden({ timeout: 15000 })
        stage = 'identity'
        const token = await page.evaluate(() => localStorage.getItem('token'))
        expect(!!token && await signedIn(user, token)).toBe(true)
      }
    } catch {
      console.log('STUDY_STAGE ' + info.project.name + '-' + stage)
      await closeReaders(contexts)
      throw new Error('Study reader setup failed during ' + stage)
    }
    try {
      await use(readers)
    } finally {
      await closeReaders(contexts)
    }
  }
})
