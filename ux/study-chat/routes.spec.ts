import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect, restrictRequests, closePages } from './readers'
import { fixture, signedIn } from '../../backend/scripts/study-chat/fixtures'
import { host, localOrigin, verified } from '../../backend/scripts/study-chat/target'

const { io } = createRequire(resolve('backend/package.json'))('socket.io-client')
const f = fixture()
const port = Number(process.env.STUDY_WEB_PORT)
const staging = 'http://staging.study.test:' + port
const apex = 'http://apex.study.test:' + port
const stage = (name: string) => console.log('STUDY_STAGE ' + name)
const socket = (page: Page) => page.evaluate(() => !!(window as any).__messengerSocket?.connected)
const heading = (page: Page) => page.locator('.StudyGroupHeader .GroupName:visible, .MobileChatHeaderTitle:visible')

const pageErrors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ context, page }) => {
  const origin = await localOrigin(host, port)
  await restrictRequests(context, new Set([origin, staging, apex]))
  const errors: string[] = []
  page.on('pageerror', error => {
    if ([staging, apex].some(origin => error.stack?.includes(origin + '/@vite/client')) &&
        /WebSocket.*closed/i.test(error.message)) return
    errors.push(error.name === 'RangeError' ? 'locale' : 'application')
    stage('page-error-' + errors.at(-1))
  })
  pageErrors.set(page, errors)
})

test.afterEach(async ({ page }) => {
  await closePages(page.context())
  expect(pageErrors.get(page)).toEqual([])
})

async function ownerActor(page: Page, channelUrl: string, message: string) {
  const origin = await localOrigin(host, port)
  const token = randomBytes(16).toString('hex')
  const request = async (query: string, variables = {}) => {
    const response = await page.request.post(origin + '/graphql', {
      maxRedirects: 0, headers: { authorization: 'Bearer ' + token }, data: { query, variables }
    })
    expect(response.ok()).toBe(true)
    return (await response.json()).data
  }
  const data = await request('query ($user:String,$pass:String,$token:String) { signin(username:$user,password:$pass,token:$token) { isSuccess } }',
    { user: f.users[0], pass: JSON.parse(process.env.STUDY_PASSWORDS!)[0], token })
  expect(data.signin.isSuccess).toBe(true)
  const client = io(origin, { path: '/messenger', transports: ['polling'], reconnection: false, auth: { userId: f.ids[0], token } })
  try {
    const ack = await client.timeout(6000).emitWithAck('send_message', { channelUrl, message })
    expect(ack.success).toBe(true)
    return { id: ack.message.message_id as string, request }
  } finally {
    client.disconnect()
  }
}

async function navigate(page: Page, path: string) {
  await page.evaluate(path => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function login(page: Page, index: number) {
  await page.locator('#username').fill(f.users[index]!, { timeout: 25000 })
  await page.locator('#password').fill(JSON.parse(process.env.STUDY_PASSWORDS!)[index])
  await page.locator('#password').press('Enter')
  await expect(page.locator('#username')).toBeHidden({ timeout: 10000 })
  const token = await page.evaluate(() => localStorage.getItem('token'))
  expect(!!token && await signedIn(f.users[index]!, token)).toBe(true)
}

async function graph(page: Page, query: string) {
  const result = await page.evaluate(async query => {
    const token = localStorage.getItem('token')
    const response = await fetch('/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ query, variables: { token } })
    })
    return response.json()
  }, query)
  expect(result.errors).toBeUndefined()
  return result.data
}

async function hidden(page: Page) {
  await expect(page.locator('.notificationBell, a[href="/groups"], .StudyGroupChat, a[href="/home/community"], a[href="/home/feed"]')).toHaveCount(0)
}

test('fixed audience on apex survives history and closes on reader routes', async ({ page }) => {
  const { id } = await ownerActor(page, f.open, 'Audience discussion')
  const hash = 'fixed' + process.env.STUDY_RUN_ID
  await verified(async db => {
    await db.query(`INSERT INTO messenger_channel_policy
      (channel_url,visibility,membership_policy,root_post_policy,reply_policy,reaction_policy,listed,enabled)
      VALUES (?,'unlisted','fixed','members','authenticated','authenticated',0,1)`, [f.open])
  })
  try {
    await verified(async db => { await db.query('INSERT INTO bom_shortlinks (hash,string) VALUES (?,?)', [hash, f.open]) })
    stage('hard-redirect')
    await page.goto(apex + '/groups', { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(apex + '/', { timeout: 15000 })
    await hidden(page)
    stage('anonymous')
    await page.goto(apex + '/home/feed', { waitUntil: 'domcontentloaded' })
    const root = page.locator('[data-feed-id="' + id + '"]')
    await expect(root).toContainText('Audience discussion', { timeout: 15000 })
    await hidden(page)
    stage('apex-login')
    await navigate(page, '/home/user')
    await login(page, 2)
    await hidden(page)
    expect(await socket(page)).toBe(false)
    await page.goBack()
    await expect(root).toBeVisible()
    stage('audience')
    await expect.poll(() => socket(page)).toBe(true)
    const data = await graph(page, `mutation ($token:String) { joinGroup(token:$token,hash:"${hash}") { isSuccess } }`)
    expect(data.joinGroup.isSuccess).toBe(false)
    const results = await page.evaluate(async ({ id, channelUrl, privateUrl }) => {
      const client = (window as any).__messengerSocket
      const ack = async (event: string, fields: object) =>
        (await client.timeout(5000).emitWithAck(event, { channelUrl, ...fields })).success
      return [
        await ack('send_message', { message: 'forbidden root' }),
        await ack('send_message', { message: 'audience reply', parentMessageId: id }),
        await ack('add_reaction', { messageId: id, reactionKey: 'heart' }),
        await ack('send_message', { channelUrl: privateUrl, message: 'forbidden private' })
      ]
    }, { id, channelUrl: f.open, privateUrl: f.private })
    expect(results).toEqual([false, true, true, false])
    stage('badge')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(root.locator('.audienceBadge')).toBeVisible({ timeout: 12000 })
    await hidden(page)
    stage('reader')
    await navigate(page, '/lehites')
    await expect.poll(() => socket(page)).toBe(false)
    await hidden(page)
    await page.goBack()
    await expect.poll(() => socket(page)).toBe(true)
    await page.goForward()
    await expect.poll(() => socket(page)).toBe(false)
    for (const path of ['/groups', '/group/' + f.private, '/group/' + f.private + '/' + id, '/invite/' + hash]) {
      await navigate(page, path)
      await expect(page).toHaveURL(apex + '/')
      await hidden(page)
    }
  } finally {
    await verified(async db => {
      await db.query('DELETE FROM messenger_channel_policy WHERE channel_url=?', [f.open])
      await db.query('DELETE FROM bom_shortlinks WHERE hash=? AND string=?', [hash, f.open])
      await db.query('DELETE FROM messenger_reactions WHERE message_id=?', [id])
    })
  }
})

test('staging restores navigation and opens the requested thread after login', async ({ page }) => {
  const { id } = await ownerActor(page, f.private, 'Requested thread')
  const target = staging + '/group/' + f.private + '/' + id
  stage('thread-login')
  await page.goto(target, { waitUntil: 'domcontentloaded' })
  await login(page, 0)
  stage('thread')
  const thread = page.locator('.thread .messageContainer').first()
  await expect(thread).toContainText('Requested thread', { timeout: 18000 })
  await expect(page).toHaveURL(target)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(thread).toContainText('Requested thread', { timeout: 18000 })
  await expect(page).toHaveURL(target)
  await page.goto(staging + '/home/feed', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.home-feed .rightPanelScroll')).toBeVisible({ timeout: 15000 })
  await hidden(page)
  stage('stage-user')
  await navigate(page, '/user')
  await expect(page).toHaveURL(staging + '/home/user')
  await expect(page.locator('.notificationBell')).toBeVisible()
  await navigate(page, '/groups')
  await expect(page.locator('.mobilestudy, .home.container').first()).toBeVisible()
  await navigate(page, '/group/' + f.private)
  await expect(heading(page)).toHaveText(f.private)
  await navigate(page, '/home/feed')
  await expect(page.locator('.home-feed .rightPanelScroll')).toBeVisible({ timeout: 15000 })
  await hidden(page)
  await expect(page.locator('body')).not.toHaveClass(/noscroll/)
  await navigate(page, '/invite/missing')
  await expect(page.locator('.noInvite')).toBeVisible()
  await navigate(page, '/group/%2F%2Fother.test')
  await expect(page).toHaveURL(staging + '/')
})

test('signed-out open invite resumes on the intended group', async ({ page }) => {
  stage('open-invite')
  await page.goto(staging + '/invite/o' + process.env.STUDY_RUN_ID, { waitUntil: 'domcontentloaded' })
  await page.locator('.accept_decline .btn-success').click({ timeout: 15000 })
  await page.locator('.selectUpIn button').last().click()
  try {
    await login(page, 2)
    await expect(heading(page)).toHaveText(f.unjoined[0]!, { timeout: 12000 })
    await expect(page).toHaveURL(staging + '/group/' + f.unjoined[0])
  } finally {
    await verified(async db => {
      await db.query('DELETE FROM messenger_members WHERE channel_url=? AND user_id=?', [f.unjoined[0], f.ids[2]])
    })
  }
})

test('does not reopen a revoked group after sign-in', async ({ page }) => {
  stage('revoked')
  const { id, request } = await ownerActor(page, f.private, 'Revoked discussion')
  try {
    await page.goto(staging + '/group/' + f.private + '/' + id, { waitUntil: 'domcontentloaded' })
    const result = await request(`mutation { messengerRemoveMember(channelUrl:"${f.private}",userId:"${f.ids[1]}") }`)
    expect(result.messengerRemoveMember).toBe(true)
    const memberships = page.waitForResponse(response => response.url().endsWith('/graphql') &&
      response.request().postData()?.includes('messengerMyChannels') === true)
    await login(page, 1)
    const resultBody = await (await memberships).json()
    const joined = resultBody.data.messengerMyChannels.map((group: { channel_url: string }) => group.channel_url)
    expect(joined).toContain(f.open)
    expect(joined).not.toContain(f.private)
    await expect.poll(async () => joined.includes(
      await page.evaluate(() => localStorage.getItem('activeGroup'))
    )).toBe(true)
    await expect(page.locator('.notificationBell')).toBeVisible()
    await expect.poll(() => socket(page)).toBe(true)
    await expect(page).toHaveURL(staging + '/group/' + f.private + '/' + id)
    await expect(page.getByText('Revoked discussion', { exact: true })).toHaveCount(0)
    expect((await graph(page, `query { messengerMessage(messageId:"${id}") { message_id } }`)).messengerMessage).toBeFalsy()
  } finally {
    await verified(async db => {
      await db.query("INSERT INTO messenger_members (channel_url,user_id,role,state) VALUES (?,?,'member','joined') ON DUPLICATE KEY UPDATE state='joined'", [f.private, f.ids[1]])
    })
  }
})
