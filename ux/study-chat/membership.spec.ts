import type { Locator, Page } from '@playwright/test'
import { test, expect } from './readers'
import { fixture } from '../../backend/scripts/study-chat/fixtures'
import { verified } from '../../backend/scripts/study-chat/target'

const f = fixture()
const outsider = f.ids[2]!
const stage = (name: string) => console.log('STUDY_STAGE ' + name)

async function graphql(page: Page, query: string) {
  const result = await page.evaluate(async query => {
    const token = localStorage.getItem('token')
    const response = await fetch('/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ query, variables: { token } })
    })
    return response.json()
  }, query)
  expect(result.errors).toBeUndefined()
  return result.data
}

async function state(url: string, user = outsider) {
  return verified(async db => {
    const [rows] = await db.query('SELECT state FROM messenger_members WHERE channel_url=? AND user_id=?', [url, user])
    return (rows as unknown as { state: string }[])[0]?.state ?? null
  })
}

async function navigate(page: Page, path: string) {
  await page.evaluate(path => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function post(page: Page, channelUrl: string, message: string) {
  return page.evaluate(({ channelUrl, message }) => new Promise<boolean>((resolve, reject) => {
    const socket = (window as any).__messengerSocket
    if (!socket?.connected) throw new Error("Disconnected reader")
    socket.timeout(5000).emit('send_message', { channelUrl, message, customType: 'comment' },
      (error: unknown, ack: {success: boolean}) => error ? reject(new Error("Missing acknowledgement")) : resolve(ack.success))
  }), { channelUrl, message })
}

const selected = (page: Page) => page.evaluate(() => localStorage.getItem('activeGroup'))
const heading = (page: Page) => page.locator('.StudyGroupHeader .GroupName:visible, .MobileChatHeaderTitle:visible')

async function live(page: Page, owner: Page, url: string, tag: string) {
  await expect.poll(() => state(url)).toBe('joined')
  await expect.poll(() => selected(page)).toBe(url)
  await expect(heading(page)).toHaveText(url)
  await expect(page.locator('.StudyGroupChat:visible')).toBeVisible()
  const message = tag + '-' + test.info().project.name + '-' + url
  await expect(page.locator('.StudyGroupChat .emptyHall, .StudyGroupChat .messageContainer').first()).toBeVisible()
  expect(await post(owner, url, message)).toBe(true)
  const received = page.locator('.StudyGroupChat:visible .Message').filter({hasText:message})
  await expect(received).toHaveCount(1)
  await expect(received).toBeVisible()
}

async function decide(page: Page, url: string, grant: boolean) {
  return (await graphql(page, `mutation ($token:String) {
    processRequest(token:$token, channel:"${url}", user_id:"${outsider}", grant:${grant})
  }`)).processRequest
}

async function invite(page: Page, url: string) {
  return (await graphql(page, `mutation {
    messengerInviteMembers(channelUrl:"${url}", userIds:["${outsider}"])
  }`)).messengerInviteMembers
}

test('membership transitions and first live posts', async ({ readers }, info) => {
  test.setTimeout(210000)
  const { outsider: page, operator, member } = readers
  const [open, approvalUrl, privateUrl] = f.unjoined as [string, string, string]
  const hash = process.env.STUDY_RUN_ID!
  const mobile = info.project.name === 'mobile'
  const types = ['open', 'public', 'private', 'solo'] as const
  const name = (type: typeof types[number]) => f[type] + '-' + info.project.name
  const errors: string[] = []
  const activate = async (target: Locator) => {
    await expect(target).toBeVisible()
    await target.evaluate(el => el.scrollIntoView({ block: 'center' }))
    if (mobile) await target.tap()
    else await target.click()
  }
  const card = (url: string) => page.locator('.groupCard').filter({ hasText: url }).first()
  for (const viewer of Object.values(readers)) {
    viewer.setDefaultTimeout(10000)
    viewer.on('pageerror', error => {
      if (error.stack?.includes('/@vite/client') && /WebSocket.*closed/i.test(error.message)) {
        stage('vite-client-websocket-closed')
        return
      }
      const category = error.message.includes('Invalid language tag') ? 'locale' : 'application'
      stage('page-error-' + category)
      errors.push(category)
    })
    await expect.poll(() => viewer.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
  }
  const closeChat = async () => {
    if (mobile) await page.locator('.MobileChatHeaderBack:visible').click()
    else await page.locator('.StudyGroupDrawer.open h1').click()
  }
  const share = async (url: string, targeted: boolean) => {
    const row = member.locator('.groupListItem').filter({ hasText: url })
    if (mobile) await navigate(member, '/groups')
    else if (!await row.isVisible()) await activate(member.locator('.StudyGroupSelect[role=button]:visible').first())
    await activate(row.locator('.threedots'))
    await activate(row.locator('.dropdown-item').nth(-2))
    const dialog = member.locator('.sweet-alert-modal:visible')
    if (targeted) {
      stage('target-invite')
      await dialog.getByRole('textbox', { name: /profile/i }).fill('@' + f.users[2])
      await activate(dialog.getByRole('button', { name: /send invitation/i }))
      await expect.poll(() => state(url)).toBe('invited')
      stage('target-recorded')
    }
    const link = await dialog.locator('code').innerText()
    expect(new URL(link).origin).toBe(new URL(page.url()).origin)
    await activate(dialog.getByRole('link', { name: /^close$/i }))
    return new URL(link).pathname
  }
  const enroll = async (url: string) => {
    await navigate(page, '/home/community/' + url)
    const banner = page.locator('.homeBanner').filter({hasText:url})
    await banner.locator('.groupCTA button').click()
  }
  try {
    if (mobile) await navigate(operator, '/groups')
    for (const type of types) await test.step('create-' + type, async () => {
      if (!mobile) await operator.locator('.StudyGroupSelect:visible').first().click()
      await activate(operator.locator('.newgroupbutton'))
      await operator.locator('input[name=groupName]').fill(name(type))
      const radio = operator.locator(`.groupPrivacy input[value="${type}"]`)
      await activate(operator.locator(`.groupPrivacy label:has(input[value="${type}"])`))
      await expect(radio).toBeChecked()
      await activate(operator.locator('button.create'))
      await expect(heading(operator)).toHaveText(name(type))
      const url = (await selected(operator))!
      const rows = await verified(async db => (await db.query(
        'SELECT c.custom_type, m.user_id, m.role, m.state FROM messenger_channels c JOIN messenger_members m USING(channel_url) WHERE c.channel_url=? AND c.name=?',
        [url, name(type)]
      ))[0])
      expect(rows).toEqual([{ custom_type: type, user_id: f.ids[0], role: 'operator', state: 'joined' }])
      if (type === 'solo') {
        expect(await post(operator, url, name(type))).toBe(true)
        await expect(operator.locator('.StudyGroupChat .Message').filter({ hasText: name(type) })).toBeVisible()
      }
      await activate(operator.locator(mobile ? '.MobileChatHeaderBack' : '.StudyGroupDrawer.open h1'))
    })
    await test.step('discovery', async () => {
      await navigate(page, '/home/community')
      await expect(page.locator('.groupTitle').first()).toBeVisible({timeout:15000})
      if (!mobile) await page.locator('.seeMore').first().click()
      await expect(card(name('open'))).toBeVisible()
      await expect(card(name('public'))).toBeVisible()
      await expect(card(name('private'))).toHaveCount(0)
      await expect(card(name('solo'))).toHaveCount(0)
      await expect(card(f.open)).toBeVisible()
      await expect(card(f.public)).toBeVisible()
      await expect(card(f.private)).toHaveCount(0)
      await expect(card(f.solo)).toHaveCount(0)
      await enroll(f.open)
      await live(page, operator, f.open, 'open')
      await closeChat()
    })
    await test.step('requests', async () => {
      await navigate(page, '/home/community')
      const prior = await selected(page)
      expect(await post(page, f.public, 'before approval')).toBe(false)
      await enroll(f.public)
      await expect.poll(() => state(f.public)).toBe('requested')
      expect(await decide(member, f.public, false)).toBe(false)
      expect(await decide(member, f.public, true)).toBe(false)
      await navigate(operator, '/home/community/' + f.public)
      await activate(operator.locator('.homeBanner .groupCTA button'))
      await expect(heading(operator)).toHaveText(f.public)
      if (!mobile) await expect(operator.locator('.studyAlertsPrompt')).toBeHidden()
      await activate(operator.locator(mobile ? '.MobileChatHeader .requestToggle' : '.StudyGroupSideBar .groupAdminButton'))
      const requests = operator.locator('.membershipRequests')
      await expect(requests).toContainText(f.users[2]!)
      await activate(requests.locator('button.btn-danger'))
      await expect.poll(() => state(f.public)).toBeNull()
      await expect(requests).toBeHidden()
      expect(await selected(page)).toBe(prior)
      await expect(page.locator('.homeBanner .groupCTA')).not.toHaveClass(/applied/)
      await page.locator('.homeBanner .groupCTA button').click()
      await expect.poll(() => state(f.public)).toBe('requested')
      await expect(requests).toContainText(f.users[2]!)
      await activate(requests.locator('button.btn-success'))
      await expect(requests).toBeHidden()
      await expect.poll(() => state(f.public)).toBe('joined')
      await live(page, operator, f.public, 'approval')
      await closeChat()
    })
    await test.step('hash', async () => {
      await navigate(page, '/invite/o' + hash)
      await expect(page.locator('.inviteHeader')).toContainText(open)
      await page.locator('.accept_decline .btn-success').click()
      await live(page, member, open, 'hash')
      await closeChat()
    })
    await test.step('public-link', async () => {
      stage('public-link')
      await navigate(page, await share(approvalUrl, false))
      await expect(page.locator('.inviteHeader')).toContainText(approvalUrl)
      await activate(page.locator('.accept_decline .btn-success'))
      await expect.poll(() => state(approvalUrl)).toBe('requested')
      expect(await post(page, approvalUrl, 'not approved')).toBe(false)
      expect(await selected(page)).not.toBe(approvalUrl)
    })
    await test.step('private', async () => {
      const prior = await selected(page)
      await navigate(page, '/home/community')
      await expect(page.locator('.inviteHeader')).toHaveCount(0)
      await navigate(page, '/invite/' + hash)
      await expect(page.locator('.inviteHeader')).toContainText(privateUrl)
      const accept = page.locator('.accept_decline .btn-success')
      await accept.click()
      await expect(page.locator('.invitation .alert-warning')).toBeVisible()
      await expect(accept).toBeEnabled()
      expect(await state(privateUrl)).toBeNull()
      expect(await selected(page)).toBe(prior)
      expect(await invite(operator, privateUrl)).toBe(false)
      expect(await share(privateUrl, true)).toBe('/invite/' + hash)
      expect(await state(privateUrl)).toBe('invited')
      expect(await post(page, privateUrl, 'before acceptance')).toBe(false)
      await accept.click()
      await live(page, member, privateUrl, 'private')
    })
    await test.step('solo', async () => {
      expect((await graphql(page, `query { messengerChannel(channelUrl:"${f.solo}") {name} }`)).messengerChannel).toBeFalsy()
      expect(await post(page, f.solo, 'not owner')).toBe(false)
      expect(await invite(operator, f.solo)).toBe(false)
      expect(await state(f.solo)).toBeNull()
    })
    await test.step('solo-create', async () => {
      const result = await graphql(operator, `mutation {
        messengerCreateChannel(name:"${name('solo')}", customType:"solo", userIds:["${outsider}"]) {channel_url}
      }`)
      expect(result.messengerCreateChannel).toBeFalsy()
    })
    await test.step('grant', async () => {
      expect(await decide(operator, f.private, true)).toBe(false)
      expect(await state(f.private)).toBeNull()
    })
    await test.step('switch', async () => {
      const list = async () => {
        if (mobile) {
          if (await heading(page).isVisible()) await closeChat()
          else await navigate(page, '/groups')
        } else {
          if (await heading(page).isVisible()) await closeChat()
          await page.locator('.StudyGroupSelect:visible').first().click()
        }
      }
      const row = (url: string) => page.locator('.groupListItem').filter({hasText:url})
      await list()
      await expect(row(privateUrl)).toHaveClass(/active/)
      await row(f.open).locator('.groupName').click()
      await expect(row(f.open)).toHaveClass(/active/)
      await expect.poll(() => selected(page)).toBe(f.open)
      expect(await state(f.open)).toBe('joined')
      await expect(row(f.open)).toBeVisible()
      if (mobile) await navigate(page, '/groups')
      await page.reload({waitUntil:'domcontentloaded'})
      if (!mobile) await page.locator('.StudyGroupSelect[role=button]:visible').first().click({timeout:20000})
      await expect(row(f.open)).toHaveClass(/active/, {timeout:20000})
      await activate(row(f.open).locator('.threedots'))
      await activate(row(f.open).locator('.dropdown-item').last())
      await activate(page.locator('.custom-alert .btn-danger'))
      await expect.poll(() => state(f.open)).toBeNull()
      await expect.poll(() => selected(page)).not.toBe(f.open)
      await expect(row(f.open)).toHaveCount(0)
      if (mobile) {
        await navigate(page, '/groups')
        await expect(page.locator('.groupListItem.active')).toBeVisible()
      }
      await page.reload({waitUntil:'domcontentloaded'})
      if (!mobile) await page.locator('.StudyGroupSelect[role=button]:visible').first().click({timeout:20000})
      await expect(page.locator('.groupListItem.active')).toBeVisible({timeout:20000})
      await expect(row(f.open)).toHaveCount(0)
      expect(await selected(page)).not.toBe(f.open)
      expect(await state(f.open)).toBeNull()
    })
    await test.step('delegation', async () => {
      expect(await invite(member, f.private)).toBe(false)
      const flag = await graphql(operator, `mutation {
        messengerUpdateChannel(channelUrl:"${f.private}", membersCanInvite:true) { channel_url }
      }`)
      expect(flag.messengerUpdateChannel.channel_url).toBe(f.private)
      expect(await invite(member, f.private)).toBe(true)
      expect(await state(f.private)).toBe('invited')
      const result = await graphql(page, `mutation {
        messengerAcceptInvitation(channelUrl:"${f.private}", userId:"${outsider}")
      }`)
      expect(result.messengerAcceptInvitation).toBe(true)
      expect(await state(f.private)).toBe('joined')
    })
    expect(errors).toEqual([])
  } finally {
    await verified(async db => {
      await db.query('UPDATE messenger_channels SET metadata=NULL WHERE channel_url=?', [f.private])
      for (const url of [f.open, f.public, f.private, f.solo, open, approvalUrl, privateUrl]) {
        await db.query('DELETE FROM messenger_messages WHERE channel_url=?', [url])
        await db.query('DELETE FROM messenger_members WHERE channel_url=? AND user_id=?', [url, outsider])
      }
      const [rows] = await db.query('SELECT channel_url FROM messenger_channels WHERE name IN (?)', [types.map(name)])
      for (const { channel_url } of rows as unknown as { channel_url: string }[]) {
        await db.query('DELETE FROM messenger_messages WHERE channel_url=?', [channel_url])
        await db.query('DELETE FROM bom_shortlinks WHERE string=?', [channel_url])
        await db.query('DELETE FROM messenger_members WHERE channel_url=?', [channel_url])
        await db.query('DELETE FROM messenger_channels WHERE channel_url=?', [channel_url])
      }
    })
  }
})
