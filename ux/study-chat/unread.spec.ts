import type { Page } from '@playwright/test'
import { test, expect } from './readers'
import { fixture, seedRoots } from '../../backend/scripts/study-chat/fixtures'

const f = fixture()
const channelUrl = f.private
const stage = (name: string) => console.log('STUDY_STAGE ' + name)

async function graph(page: Page, query: string) {
  return page.evaluate(async query => {
    const response = await fetch('/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('token') },
      body: JSON.stringify({ query })
    })
    const result = await response.json()
    if (result.errors) throw Error('Study request failed')
    return result.data
  }, query)
}

async function visit(page: Page, path: string) {
  await page.evaluate(path => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function connected(page: Page) {
  await expect.poll(() => page.evaluate(() => (window as any).__messengerSocket?.connected), { timeout: 15000 }).toBe(true)
}

async function emit(page: Page, event: string, message?: string) {
  const ok = await page.evaluate(async fields => {
    const socket = (window as any).__messengerSocket
    const result = await socket.timeout(5000).emitWithAck(fields.event, fields.payload)
    return result.success
  }, { event, payload: { channelUrl, message, customType: 'comment' } })
  expect(ok).toBe(true)
}

test('only viewing the newest root clears both devices and revoked badges stay gone', async ({ readers, isMobile }) => {
  const { member, operator } = readers
  stage(isMobile ? 'mobile' : 'desktop')
  const row = member.locator('.groupListItem').filter({ hasText: channelUrl })
  const badge = row.locator('.groupListItemBadge')
  const list = async () => {
    if (isMobile) await visit(member, '/groups')
    else await member.locator('.StudyGroupSelect:visible').first().click({ timeout: 10000 })
    await expect(row).toBeVisible()
  }
  const unread = async () => (await graph(member,
    `query { messengerChannel(channelUrl:"${channelUrl}") { unread_message_count } }`)).messengerChannel.unread_message_count
  const change = async (page: Page, action: string, args: string) => {
    const result = await graph(page, `mutation { ok: messenger${action}(channelUrl:"${channelUrl}",${args}) }`)
    expect(result.ok).toBe(true)
  }
  const user = JSON.stringify(f.ids[1])
  stage('marker')
  await Promise.all([connected(member), connected(operator), seedRoots(channelUrl, 24)])
  await emit(member, 'mark_read')
  const device = await member.context().newPage()
  await device.goto('/home/user', { waitUntil: 'domcontentloaded' })
  await connected(device)
  await visit(device, '/group/' + channelUrl)
  const chat = device.locator('.StudyGroupChat')
  await expect(chat.locator('[messageid]').nth(23)).toBeAttached({ timeout: 15000 })
  await chat.locator('.last').scrollIntoViewIfNeeded()
  await list()
  stage('away')
  const unseenText = isMobile ? 'mobile unseen root' : 'desktop unseen root'
  const latestText = isMobile ? 'mobile latest root' : 'desktop latest root'
  await emit(operator, 'send_message', unseenText)
  const newest = chat.locator('[messageid]').filter({ hasText: unseenText })
  await expect(newest).toBeAttached()
  await expect(newest).not.toBeInViewport()
  await expect(badge).toHaveText('1')
  expect(await unread()).toBe(1)
  stage('reconnect')
  await member.evaluate(() => { (window as any).__messengerSocket.disconnect() })
  await emit(operator, 'send_message', latestText)
  await member.evaluate(() => { (window as any).__messengerSocket.connect() })
  await connected(member)
  await expect(badge).toHaveText('2')
  stage('view')
  const latest = chat.locator('[messageid]').filter({ hasText: latestText })
  await latest.scrollIntoViewIfNeeded({ timeout: 5000 })
  await expect.poll(unread).toBe(0)
  await expect(badge).toHaveCount(0)
  await expect(row).toBeVisible()
  if (isMobile) {
    stage('covered')
    await device.locator('.MobileChatHeaderMembers').tap()
    await expect(device.locator('.LeaderBoardDrawer')).toBeVisible()
    await emit(operator, 'send_message', 'covered root')
    const covered = chat.locator('[messageid]').filter({ hasText: 'covered root' })
    await covered.evaluate(row => row.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await expect(covered).toBeInViewport()
    await expect(badge).toHaveText('1')
    expect(await unread()).toBe(1)
    await device.touchscreen.tap(10, 350)
    await expect(device.locator('.LeaderBoardDrawer')).toBeHidden()
    await covered.scrollIntoViewIfNeeded()
    await expect.poll(unread).toBe(0)
    await expect(badge).toHaveCount(0)
  }
  await device.close()
  stage('reload')
  await member.reload({ waitUntil: 'domcontentloaded' })
  await connected(member)
  await list()
  await expect(badge).toHaveCount(0)
  await emit(operator, 'send_message', 'before removal')
  await expect(badge).toHaveText('1')
  stage('revoke')
  await change(operator, 'RemoveMember', 'userId:' + user)
  try {
    await expect(row).toHaveCount(0)
    stage('reopen')
    if (!isMobile && await member.locator('.groupListItem').first().isVisible()) {
      await member.locator('.StudyGroupSelect:visible').first().click({ timeout: 5000 })
    }
    await visit(member, '/group/' + f.open)
    await expect(member.locator('.StudyGroupHeader .GroupName:visible, .MobileChatHeaderTitle:visible')).toHaveText(f.open)
    await member.locator(isMobile ? '.MobileChatHeaderBack:visible' : '.StudyGroupDrawer.open h1').click({ timeout: 5000 })
    if (!isMobile) await member.locator('.StudyGroupSelect:visible').first().click({ timeout: 5000 })
    await expect(member.locator('.groupListItem').filter({ hasText: f.open })).toBeVisible()
    await expect(row).toHaveCount(0)
    await expect(member.locator('.totalUnreadCount')).toHaveCount(0)
  } finally {
    await change(operator, 'InviteMembers', 'userIds:[' + user + ']')
    await change(member, 'AcceptInvitation', 'userId:' + user)
  }
  stage('complete')
})
