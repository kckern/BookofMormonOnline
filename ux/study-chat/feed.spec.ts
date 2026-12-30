import type { Page } from '@playwright/test'
import { test, expect, loseNextMessageAck } from './readers'
import { fixture } from '../../backend/scripts/study-chat/fixtures'
import { verified } from '../../backend/scripts/study-chat/target'

const f = fixture()
const stage = (name: string) => console.log('STUDY_STAGE ' + name)
const connected = (page: Page) => expect.poll(() => page.evaluate(() => !!(window as any).__messengerSocket?.connected),
  { timeout: 15000 }).toBe(true)

test('Home retries one private reply and drops pending and visible feed data on removal', async ({ readers }) => {
  const { member, operator } = readers
  await Promise.all([connected(operator), connected(member)])
  const id = await operator.evaluate(async channelUrl => {
    const socket = (window as any).__messengerSocket
    return (await socket.timeout(5000).emitWithAck('send_message', {
      channelUrl, message: 'Group reading', customType: 'comment'
    })).message.message_id
  }, f.private)
  const path = '/home/community/' + f.private + '/' + id
  const card = (page: Page) => page.locator('[data-feed-id="' + id + '"]')
  const count = () => verified(async db => {
    const [rows] = await db.execute('SELECT message_id FROM messenger_messages WHERE channel_url=? AND parent_message_id=?',
      [f.private, id])
    return (rows as unknown[]).length
  })
  const gate = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const pending = await member.context().newPage()
  let removed = false
  try {
    stage('home-private')
    await member.goto(path, { waitUntil: 'domcontentloaded' })
    await expect(card(member)).toContainText('Group reading', { timeout: 20000 })
    await connected(member)
    const input = card(member).locator('textarea')
    await expect(input).toBeEnabled()
    stage('home-retry')
    await loseNextMessageAck(member)
    await input.fill('Read together')
    await input.press('Enter')
    const retry = card(member).getByRole('button', { name: 'Retry' })
    await expect(retry).toBeVisible()
    await expect(input).toBeEnabled()
    await expect(input).toHaveValue('Read together')
    await retry.click()
    await expect(input).toHaveValue('')
    await expect(card(member).getByText('Read together', { exact: true })).toHaveCount(1)
    expect(await count()).toBe(1)
    stage('home-pending')
    let held = false
    const origin = new URL(member.url()).origin
    await pending.route(url => url.origin === origin && /^\/graphql(?:\/[\w-]+)?$/.test(url.pathname), async route => {
      if (held || !route.request().postData()?.includes('homefeed(')) return route.fallback()
      const response = await route.fetch({ maxRedirects: 0 })
      try {
        expect(await response.text()).toContain(id)
        held = true
        await gate.promise
        await route.fulfill({ response })
        released.resolve()
      } finally {
        await response.dispose()
      }
    })
    await pending.goto(path, { waitUntil: 'domcontentloaded' })
    await connected(pending)
    await expect.poll(() => held).toBe(true)
    await pending.evaluate(() => {
      const socket = (window as any).__messengerSocket
      socket.once('user_left', () => { (window as any).receivedRemoval = true })
    })
    stage('home-revoke')
    removed = await operator.evaluate(async ({ url, userId }) => {
      const response = await fetch('/graphql', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('token') },
        body: JSON.stringify({ query: `mutation { messengerRemoveMember(channelUrl:"${url}",userId:"${userId}") }` })
      })
      return (await response.json()).data.messengerRemoveMember
    }, { url: f.private, userId: f.ids[1] })
    expect(removed).toBe(true)
    await expect.poll(() => pending.evaluate(() => (window as any).receivedRemoval)).toBe(true)
    await expect(card(member)).toHaveCount(0)
    gate.resolve()
    await released.promise
    await expect(pending.locator('.homeFeedLoading')).toHaveCount(0)
    await expect(card(pending)).toHaveCount(0)
    expect(await count()).toBe(1)
    stage('home-cleared')
  } finally {
    gate.resolve()
    await verified(async db => {
      if (removed) await db.execute("INSERT INTO messenger_members (channel_url,user_id,role,state) VALUES (?,?,'member','joined')",
        [f.private, f.ids[1]])
      await db.execute('DELETE FROM messenger_messages WHERE channel_url=? AND (parent_message_id=? OR message_id=?)', [f.private, id, id])
    })
  }
})
