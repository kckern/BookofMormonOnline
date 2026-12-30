import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './readers'
import { verified } from '../../backend/scripts/study-chat/target'
import { fixture, rootIds, seedRoots } from '../../backend/scripts/study-chat/fixtures'

const { io } = createRequire(resolve('backend/package.json'))('socket.io-client')
const f = fixture()
const stage = (name: string) => console.log('STUDY_STAGE ' + name)
const chat = (page: Page) => page.locator('.StudyGroupChat')
const thread = (page: Page) => page.locator('.thread')
const input = (page: Page) => page.locator('#inputGroupChat')

async function graph(page: Page, query: string) {
  return page.evaluate(async query => {
    const response = await fetch('/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('token') },
      body: JSON.stringify({ query })
    })
    const result = await response.json()
    if (result.errors) throw Error('GraphQL request failed')
    return result.data
  }, query)
}

async function visit(page: Page, url: string) {
  await page.evaluate(path => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, '/group/' + url)
  await expect(page.locator('.StudyGroupHeader .GroupName:visible, .MobileChatHeaderTitle:visible')).toHaveText(url, {timeout:12000})
  await expect(input(page)).toBeVisible()
}

async function holdHistory(page: Page, url: string) {
  const gate = Promise.withResolvers<void>()
  let held = false
  let delivered = false
  await page.route(new URL('/graphql', page.url()).href, async route => {
    const query = route.request().postDataJSON()?.query || ''
    if (held || !query.includes('messengerMessages(') || !query.includes(url)) return route.fallback()
    const response = await route.fetch({ maxRedirects: 0 })
    held = true
    await gate.promise
    await route.fulfill({ response })
    await response.dispose()
    delivered = true
  })
  return {
    ready: () => expect.poll(() => held).toBe(true),
    release: async () => {
      gate.resolve()
      await expect.poll(() => delivered).toBe(true)
      await page.unrouteAll({ behavior: 'wait' })
    }
  }
}

test('live readers recover history, reload threads and discard revoked discussion', async ({ readers }, info) => {
  test.setTimeout(180000)
  const { operator, member, outsider } = readers
  const url = info.project.name === 'desktop' ? f.public : f.open
  const sender = io(new URL(operator.url()).origin, {
    path: '/messenger', transports: ['polling'], upgrade: false, reconnection: false,
    auth: { userId: f.ids[0], token: await operator.evaluate(() => localStorage.getItem('token')) }
  })
  const send = async (channelUrl: string, message: string, parentMessageId?: string) => {
    const result = await sender.timeout(4000).emitWithAck('send_message', { channelUrl, message, parentMessageId, customType: 'comment' })
    expect(result.success).toBe(true)
    return result.message.message_id as string
  }
  const change = async (page: Page, action: string, args: string) => {
    const result = await graph(page, `mutation { ok: messenger${action}(channelUrl:"${f.private}",${args}) }`)
    expect(result.ok).toBe(true)
  }
  const memberId = '"' + f.ids[1] + '"'
  try {
    stage(info.project.name)
    stage('direct')
    let errors = 0
    for (const reader of [operator, member]) {
      reader.on('pageerror', error => {
        if (!error.stack?.includes('/@vite/client')) errors++
      })
      await expect.poll(() => reader.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
    }
    await Promise.all([operator, member].map(page => visit(page, f.private)))
    const text = 'private live ' + info.project.name
    const previous = await rootIds(f.private)
    await input(operator).fill(text)
    await input(operator).press('Enter')
    stage('delivery')
    await expect.poll(async () => (await rootIds(f.private)).length).toBe(previous.length + 1)
    for (const page of [member, operator]) {
      await expect(chat(page).locator('.Message').filter({hasText:text})).toHaveCount(1)
      await expect(input(page)).toBeVisible()
    }
    const [id] = await rootIds(f.private)
    expect(await graph(outsider, `query { messengerMessage(messageId:"${id}") { message } messengerMessages(channelUrl:"${f.private}") { message } }`)).toEqual({})
    stage('timestamp')
    await chat(member).locator('.messageContainer').filter({ hasText: text }).locator('.timeStamp a').click({timeout:5000})
    await expect(thread(member).locator('textarea')).toBeVisible()
    await expect(thread(member)).toContainText(text)
    await expect(member).toHaveURL(new RegExp('/group/' + f.private + '/' + id + '$'))
    stage('reload')
    await member.reload({waitUntil:'domcontentloaded'})
    await expect(thread(member)).toContainText(text, {timeout:15000})
    await expect(thread(member).locator('textarea')).toBeVisible()
    await expect.poll(() => member.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
    stage('private-recovery')
    await member.evaluate(() => { (window as any).__messengerSocket.disconnect() })
    const privateEdit = await sender.timeout(4000).emitWithAck('edit_message', {
      channelUrl: f.private, messageId: id, message: text + ' recovered'
    })
    expect(privateEdit.success).toBe(true)
    expect(privateEdit.message.message).toBe(text + ' recovered')
    stage('private-edited')
    await member.evaluate(() => { (window as any).__messengerSocket.connect() })
    await expect.poll(() => member.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
    stage('private-connected')
    await expect(chat(member)).toContainText(text + ' recovered', {timeout:12000})
    stage('private-root')
    await expect(thread(member)).toContainText(text + ' recovered', {timeout:12000})
    stage('revoke')
    await change(operator, 'RemoveMember', 'userId:' + memberId)
    try {
      await expect(thread(member)).toHaveCount(0)
      await seedRoots(url, 64)
      const pending = await holdHistory(member, url)
      await visit(member, url)
      await pending.ready()
      stage('live-during-fetch')
      const parent = await send(url, 'live during history')
      await expect(chat(member)).toContainText('live during history')
      await pending.release()
      await expect(chat(member)).toContainText('Study root')
      await expect(chat(member)).toContainText('live during history')
      await expect(thread(member)).toHaveCount(0)
      await expect(chat(member)).not.toContainText(text)
      stage('direct-thread')
      await member.goto('/group/' + url + '/' + parent, {waitUntil:'domcontentloaded'})
      await expect(thread(member).locator('textarea')).toBeVisible({timeout:15000})
      await expect(thread(member)).toContainText('live during history')
      await expect.poll(() => member.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
      await send(url, 'first reply', parent)
      await expect(thread(member)).toContainText('first reply')
      stage('outage')
      await member.evaluate(() => { (window as any).__messengerSocket.disconnect() })
      const missed = await seedRoots(url, 35)
      await send(url, 'missed reply', parent)
      await verified(async db => {
        await db.execute('UPDATE messenger_messages SET message=? WHERE channel_url=? AND message_id=?',
          ['edited during outage', url, parent])
      })
      await member.evaluate(() => { (window as any).__messengerSocket.connect() })
      await expect(thread(member).locator('.Message').filter({hasText:'missed reply'})).toHaveCount(1, {timeout:12000})
      stage('edited-parent')
      await expect(thread(member).locator('.Message').first()).toContainText('edited during outage')
      await expect(thread(member)).not.toContainText('live during history')
      await expect(input(member)).toBeAttached()
      await expect.poll(() => chat(member).locator('[messageid]').evaluateAll((rows, expected) => {
        const ids = rows.map(row => row.getAttribute('messageid'))
        return expected.every(id => ids.includes(id))
      }, missed), {timeout:12000}).toBe(true)
      stage('pages')
      const expected = await rootIds(url)
      expect(expected).toHaveLength(100)
      await expect.poll(async () => chat(member).evaluate(el => {
        el.querySelector('.last')?.scrollIntoView({block:'center',behavior:'instant'})
        return el.querySelectorAll('[messageid]').length
      }), {timeout:12000}).toBe(100)
      stage('order')
      expect(await chat(member).locator('.timeStamp a').evaluateAll(links =>
        links.map(a => a.getAttribute('href')?.split('/').pop()))).toEqual(expected)
      await member.evaluate(() => { (window as any).__messengerSocket.disconnect() })
      let failThread = true
      await member.route(new URL('/graphql', member.url()).href, async route => {
        if (!failThread || !route.request().postDataJSON()?.query?.includes('messengerThreadMessages(')) return route.fallback()
        failThread = false
        await route.fulfill({json:{errors:[{message:'offline'}]}})
      })
      await member.evaluate(() => { (window as any).__messengerSocket.connect() })
      const retry = thread(member).getByRole('button', {name:'Retry loading replies'})
      await expect(retry).toBeVisible({timeout:12000})
      stage('retry')
      const retried = member.waitForResponse(response => response.url().endsWith('/graphql') &&
        response.request().postDataJSON()?.query?.includes('messengerThreadMessages('), {timeout:12000})
      await retry.click({timeout:5000})
      const recovered = await (await retried).json()
      expect(recovered.data.messengerThreadMessages).toHaveLength(2)
      await expect(retry).toHaveCount(0)
      stage('deleted-parent')
      await member.evaluate(() => { (window as any).__messengerSocket.disconnect() })
      const removal = await sender.timeout(4000).emitWithAck('delete_message', { channelUrl: url, messageId: parent })
      expect(removal.success).toBe(true)
      stage('deleted')
      await member.evaluate(() => { (window as any).__messengerSocket.connect() })
      await expect.poll(() => member.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
      stage('reconnected')
      await expect(thread(member)).toHaveCount(0, {timeout:12000})
      stage('closed')
      await member.unrouteAll({behavior:'wait'})
      await expect(input(member)).toBeVisible()
      stage('late-history')
      const delayed = await holdHistory(operator, url)
      await visit(operator, url)
      await delayed.ready()
      await visit(operator, f.private)
      await expect(chat(operator)).toContainText(text)
      await delayed.release()
      await expect(chat(operator)).not.toContainText('Study root')
      await expect(chat(operator)).toContainText(text)
      await expect(thread(operator)).toHaveCount(0)
      stage('scroll-position')
      await visit(operator, url)
      const roots = chat(operator).locator('[messageid]')
      await expect(roots).toHaveCount(30)
      const page = await holdHistory(operator, url)
      await roots.last().evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}))
      await page.ready()
      stage('scroll-anchor')
      const item = await roots.evaluateAll(rows => {
        const row = rows.find(el => {
          const rect = el.getBoundingClientRect()
          return rect.top > 150 && rect.bottom < innerHeight - 160 &&
            el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
        })
        return row && { id: row.getAttribute('messageid'), top: row.getBoundingClientRect().top }
      })
      await page.release()
      expect(item).toBeTruthy()
      stage('scroll-retention')
      await expect(roots).toHaveCount(60)
      stage('scroll-loaded')
      const retained = chat(operator).locator(`[messageid="${item!.id}"]`)
      await expect(retained).toBeInViewport()
      stage('scroll-visible')
      const shift = (await retained.boundingBox())!.y - item!.top
      if (Math.abs(shift) >= 3) {
        stage(shift < 0 ? 'shift-up' : 'shift-down')
        stage(Math.abs(shift) > 150 ? 'large' : Math.abs(shift) > 40 ? 'medium' : 'small')
      }
      expect(Math.abs(shift)).toBeLessThan(3)
      stage('scroll-stable')
      expect(errors).toBe(0)
      stage('complete')
    } finally {
      await change(operator, 'InviteMembers', 'userIds:[' + memberId + ']')
      await change(member, 'AcceptInvitation', 'userId:' + memberId)
    }
  } finally {
    sender.close()
  }
})
