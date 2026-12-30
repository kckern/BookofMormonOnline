import type { Page } from '@playwright/test'
import { test, expect } from './readers'
import { fixture } from '../../backend/scripts/study-chat/fixtures'

const f = fixture()
const user = f.ids[2]!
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

async function connected(page: Page) {
  await expect.poll(() => page.evaluate(() => (window as any).__messengerSocket?.connected), { timeout: 15000 }).toBe(true)
}

test('two tabs share one presence across group changes', async ({ readers, isMobile }) => {
  const { operator, outsider: first } = readers
  const join = async (url: string) => {
    expect((await graph(operator, `mutation { ok: messengerInviteMembers(channelUrl:"${url}",userIds:["${user}"]) }`)).ok).toBe(true)
    expect((await graph(first, `mutation { ok: messengerAcceptInvitation(channelUrl:"${url}",userId:"${user}") }`)).ok).toBe(true)
  }
  const remove = (url: string) => graph(operator, `mutation { ok: messengerRemoveMember(channelUrl:"${url}",userId:"${user}") }`)
  const online = async (url: string) => {
    const result = await graph(operator, `query { messengerChannel(channelUrl:"${url}") { members { user_id is_online } } }`)
    return result.messengerChannel.members.find((m: { user_id: string }) => m.user_id === user)?.is_online
  }
  const events = () => operator.evaluate(() => (window as any).presenceEvents)
  const row = operator.locator('.groupListItem').filter({ hasText: f.public })
  const avatar = row.locator(`.groupMembers > div:has(img[alt="${f.users[2]}"])`)
  const disconnect = (page: Page) => page.evaluate(() => { (window as any).__messengerSocket?.disconnect() })
  let last: Page | undefined
  stage('setup')
  await Promise.all([connected(operator), connected(first)])
  try {
    await join(f.open)
    await operator.evaluate(({ user, rooms }) => {
      const events: string[] = (window as any).presenceEvents = []
      window.addEventListener('memberPresenceChanged', event => {
        const detail = (event as CustomEvent).detail
        if (detail.userId === user && rooms.includes(detail.channelUrl)) events.push(detail.channelUrl + ':' + detail.isOnline)
      })
    }, { user, rooms: [f.open, f.public] })
    stage('initial-close')
    await disconnect(first)
    await expect.poll(events, { timeout: 10000 }).toEqual([f.open + ':false'])
    await expect.poll(() => online(f.open)).toBe(false)
    await operator.evaluate(() => { (window as any).presenceEvents.length = 0 })
    stage('reconnect')
    await first.evaluate(() => { (window as any).__messengerSocket.connect() })
    await connected(first)
    stage('online-event')
    await expect.poll(events, { timeout: 10000 }).toEqual([f.open + ':true'])
    stage('second-tab')
    last = await first.context().newPage()
    await last.goto('/home/user', { waitUntil: 'domcontentloaded' })
    await connected(last)
    stage('change')
    await join(f.public)
    stage('remove')
    expect((await remove(f.open)).ok).toBe(true)
    await disconnect(first)
    await first.close()
    stage('first-close')
    await expect.poll(() => online(f.public)).toBe(true)
    const metadata = JSON.stringify(JSON.stringify({ activeGroup: f.public }))
    expect((await graph(last, `mutation { ok: messengerUpdateUserMetadata(userId:"${user}",metadata:${metadata}) }`)).ok).toBe(true)
    stage('online-avatar')
    if (isMobile) await operator.evaluate(() => {
      history.pushState({}, '', '/groups')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    else await operator.locator('.StudyGroupSelect:visible').first().click({ timeout: 10000 })
    await expect(avatar).toBeVisible()
    await expect(avatar).toHaveClass(/green|yellow/)
    expect(await events()).toEqual([f.open + ':true'])
    stage('final-close')
    await disconnect(last)
    await last.close()
    stage('offline-event')
    await expect.poll(events, { timeout: 10000 }).toEqual([f.open + ':true', f.public + ':false'])
    stage('offline-lookup')
    await expect.poll(() => online(f.public)).toBe(false)
    stage('offline-avatar')
    await expect(avatar).toHaveClass(/grey/)
  } finally {
    if (!first.isClosed()) await disconnect(first)
    if (last && !last.isClosed()) await disconnect(last)
    await remove(f.open)
    await remove(f.public)
  }
  stage('complete')
})
