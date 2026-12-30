import type { Page } from '@playwright/test'
import { test, expect } from './readers'
import { fixture } from '../../backend/scripts/study-chat/fixtures'
import { verified } from '../../backend/scripts/study-chat/target'

const f = fixture()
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

async function send(page: Page, message: string, parentMessageId?: string) {
  await expect.poll(() => page.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
  const id = await page.evaluate(async payload => {
    const socket = (window as any).__messengerSocket
    const ack = await socket.timeout(5000).emitWithAck('send_message', payload)
    return ack.message?.message_id
  }, {
    channelUrl: f.private, message, customType: 'comment', parentMessageId,
    data: parentMessageId ? JSON.stringify({ mentionedUserIds: f.ids.slice(1) }) : undefined
  })
  expect(id).toBeTruthy()
  return id
}

async function studyHistory(keys: string[]) {
  await verified(async db => {
    for (let days = 1; days <= 4; days++) {
      const created = new Date(Date.now() - days * 86400000)
      const payload = { channel_url: f.private, message_id: null, actor: null, text: 'Operator started studying day ' + days }
      const key = 'study:' + f.ids[0] + ':' + created.toISOString().slice(0, 10)
      await db.execute('INSERT INTO bom_notification (user_id,type,actor_id,dedupe_key,payload,created_at) VALUES (?,?,?,?,?,?)',
        [f.ids[1], 'study', f.ids[0], key, JSON.stringify(payload), created])
      keys.push(key)
    }
  })
}

test('opts in, mutes study alerts and follows current and revoked bell targets', async ({ readers, isMobile }) => {
  const { member, operator, outsider } = readers
  const historicalKeys: string[] = []
  member.setDefaultTimeout(7000)
  const user = JSON.stringify(f.ids[1])
  const change = async (page: Page, action: string, args: string) => {
    const data = await graph(page, `mutation { ok: messenger${action}(channelUrl:"${f.private}",${args}) }`)
    expect(data.ok).toBe(true)
  }
  const prefs = async () => (await graph(member, 'query { studyAlertPreferences { prompted share receive mutedGroups } }')).studyAlertPreferences
  const preferences = async () => {
    if (isMobile) {
      const tab = member.locator('.mobileuser .nav-tabs').first().locator('.nav-item').nth(2).locator('a')
      await tab.click()
    }
    await expect(member.locator('.studyAlerts')).toBeVisible()
  }
  const feed = async (page: Page) => {
    const { notifications = [] } = await graph(page, 'query { notifications(all:true) { type channel_url } }')
    return notifications.filter((n: { channel_url: string }) => n.channel_url === f.private)
  }
  const bell = member.locator('.notificationBell')
  const items = member.locator('.NotificationList-item').filter({ hasText: 'Operator started studying' })
  const heading = member.locator('.StudyGroupHeader .GroupName:visible, .MobileChatHeaderTitle:visible')
  const mute = member.locator('#studyAlertsMute-' + f.private)
  const text = isMobile ? 'mobile private passage' : 'desktop private passage'
  let removed = false
  let id: string | undefined
  let reply: string | undefined
  try {
    stage('preferences')
    await graph(member, 'mutation { setStudyAlertPreferences(share:false,prompted:false,receive:true,channelUrl:"' + f.private + '",muted:false) { share } }')
    await member.evaluate(() => {
      history.pushState({}, '', '/home/user/preferences')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await preferences()
    await expect(member.locator('#studyAlertsShare')).not.toBeChecked()
    await expect(member.locator('#studyAlertsReceive')).toBeChecked()
    stage('consent')
    await member.locator(isMobile ? '#studyAlertsShare' : '.studyAlertsPrompt-yes').click()
    await expect.poll(prefs).toMatchObject({ share: true, prompted: true })
    await expect(member.locator('.studyAlertsPrompt')).toHaveCount(0)
    stage('mute')
    await mute.click()
    await expect.poll(prefs).toMatchObject({ share: true, receive: true, mutedGroups: [f.private] })
    await member.reload({ waitUntil: 'domcontentloaded' })
    await preferences()
    await expect(member.locator('#studyAlertsShare')).toBeChecked()
    await expect(mute).toBeChecked()
    stage('posting')
    id = await send(member, text)
    await mute.uncheck()
    await expect.poll(async () => (await prefs()).mutedGroups ?? []).toEqual([])
    stage('bell')
    const unread = async () => (await graph(member, `query { messengerChannel(channelUrl:"${f.private}") { unread_message_count } }`)).messengerChannel.unread_message_count
    const count = await unread()
    await studyHistory(historicalKeys)
    await bell.click()
    await expect(items).toHaveCount(3)
    await member.locator('.NotificationList-moreBtn').click()
    await expect(items).toHaveCount(4)
    expect(await unread()).toBe(count)
    stage('navigate')
    await items.first().click()
    await expect(heading).toHaveText(f.private, { timeout: 12000 })
    const saved = new URL(member.url()).pathname
    expect(saved).toBe('/group/' + f.private)
    const post = member.locator('.StudyGroupChat [messageid="' + id + '"]')
    await expect(post).toContainText(text, { timeout: 10000 })
    await member.goto('/home/user', { waitUntil: 'domcontentloaded' })
    stage('mention')
    await expect.poll(() => member.evaluate(() => (window as any).__messengerSocket?.connected), { timeout: 15000 }).toBe(true)
    await bell.click()
    await expect(items).toHaveCount(3)
    reply = await send(operator, 'member and outsider', id)
    await expect(member.locator('.unread .NotificationList-item').filter({ hasText: 'mentioned you' })).toHaveCount(1)
    await expect(member.locator('.unread .NotificationList-item').filter({ hasText: 'replied to' })).toHaveCount(1)
    await expect(outsider.locator('.notificationBadge')).toHaveCount(0)
    expect(await feed(outsider)).toEqual([])
    stage('revoked')
    await change(operator, 'RemoveMember', 'userId:' + user)
    removed = true
    await expect(member.locator('.notificationBadge')).toHaveCount(0)
    await expect(items).toHaveCount(0)
    await bell.click()
    await member.evaluate(path => {
      history.pushState({}, '', path)
      dispatchEvent(new PopStateEvent('popstate'))
    }, saved)
    expect(await feed(member)).toEqual([])
    await expect(heading.filter({ hasText: f.private })).toHaveCount(0)
    await expect(post).toHaveCount(0)
    await expect(member.locator('.messageContainer').filter({ hasText: text })).toHaveCount(0)
    await bell.click()
    await expect(items).toHaveCount(0)
    stage('complete')
  } finally {
    await graph(member, 'mutation { setStudyAlertPreferences(share:false,prompted:false) { share } }')
    if (removed) {
      await change(operator, 'InviteMembers', 'userIds:[' + user + ']')
      await change(member, 'AcceptInvitation', 'userId:' + user)
    }
    await verified(async db => {
      if (historicalKeys.length) await db.query("DELETE FROM bom_notification WHERE user_id=? AND actor_id=? AND type='study' AND dedupe_key IN (?)",
        [f.ids[1], f.ids[0], historicalKeys])
      if (reply) await db.query('DELETE FROM bom_notification WHERE user_id IN (?) AND dedupe_key IN (?)',
        [f.ids, ['reply:' + reply, ...f.ids.map(uid => 'mention:' + reply + ':' + uid)]])
      if (id) await db.execute('DELETE FROM messenger_messages WHERE channel_url=? AND (parent_message_id=? OR message_id=?)', [f.private, id, id])
    })
  }
})
