import { randomUUID } from 'node:crypto'
import { test, expect, restrictRequests, closePages } from './readers'
import { fixture, rootIds } from '../../backend/scripts/study-chat/fixtures'
import { verified } from '../../backend/scripts/study-chat/target'

test.afterEach(async ({ context }) => closePages(context))

test('rollback hides general entry and preserves the conversation', async ({ readers, page }) => {
  const member = readers.member
  const f = fixture()
  const channel = f.unjoined[2]!
  const candidate = 'http://staging.study.test:' + process.env.STUDY_WEB_PORT
  const restricted = 'http://apex.study.test:' + process.env.STUDY_WEB_PORT
  await restrictRequests(page.context(), new Set([candidate, restricted]))
  const token = await member.evaluate(() => localStorage.getItem('token')!)
  await page.addInitScript(({ origins, token }) => {
    if (origins.includes(location.origin)) localStorage.setItem('token', token)
  }, { origins: [candidate, restricted], token })
  await expect.poll(() => member.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
  const send = (channelUrl: string) => member.evaluate(async ({ channelUrl, clientMessageId }) => {
    const socket = (window as any).__messengerSocket
    const ack = await socket.timeout(10000).emitWithAck('send_message', {
      channelUrl, clientMessageId, message: 'Synthetic rollback probe'
    })
    if (!ack.success) throw Error('Probe rejected')
    return ack.message.message_id as string
  }, { channelUrl, clientMessageId: randomUUID() })
  const ids = [await send(channel), await send(channel), await send(channel)]
  const before = await rootIds(channel)
  expect(before.filter(id => ids.includes(id))).toHaveLength(3)
  const beta = await send(f.open)
  const visit = (url: string) => page.goto(url, { waitUntil: 'domcontentloaded' })
  const navigation = page.locator('.notificationBell, a[href="/groups"], a[href="/home/feed"]')
  const discussion = async () => {
    await visit(candidate + '/group/' + channel)
    await expect(page.locator('.notificationBell')).toBeVisible({ timeout: 15000 })
    await expect(page.locator('#inputGroupChat')).toBeVisible()
    await expect.poll(() => page.locator('.StudyGroupChat [messageid]').evaluateAll(
      rows => rows.map(row => row.getAttribute('messageid'))
    ), { timeout: 10000 }).toEqual(before)
  }
  const feed = async (origin: string) => {
    await visit(origin + '/home/feed')
    await expect(page.locator('[data-feed-id="' + beta + '"]')).toBeVisible({ timeout: 15000 })
    await expect(navigation).toHaveCount(0)
  }
  await verified(async db => {
    await db.query(`INSERT INTO messenger_channel_policy
      (channel_url,visibility,membership_policy,root_post_policy,reply_policy,reaction_policy,listed,enabled)
      VALUES (?,'unlisted','fixed','members','authenticated','authenticated',0,1)`, [f.open])
  })
  try {
    console.log('STUDY_STAGE rollback-candidate')
    await discussion()
    await feed(candidate)
    console.log('STUDY_STAGE rollback-restricted')
    await visit(restricted + '/group/' + channel)
    await expect(page).toHaveURL(restricted + '/', { timeout: 15000 })
    await expect(navigation).toHaveCount(0)
    await expect(page.locator('.StudyGroupChat')).toHaveCount(0)
    await feed(restricted)
    expect(await rootIds(channel)).toEqual(before)
    console.log('STUDY_STAGE rollback-restored')
    await discussion()
    await feed(candidate)
    expect(await rootIds(channel)).toEqual(before)
  } finally {
    await verified(async db => {
      await db.query('DELETE FROM messenger_channel_policy WHERE channel_url=?', [f.open])
    })
  }
})
