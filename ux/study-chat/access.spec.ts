import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './readers'
import { fixture } from '../../backend/scripts/study-chat/fixtures'

const { io } = createRequire(resolve('backend/package.json'))('socket.io-client')
const f = fixture()
const target = f.ids[2]!
const stage = (name: string) => console.log('STUDY_STAGE ' + name)

async function graph(page: Page, query: string, anonymous = false) {
  const result = await page.evaluate(async ({ query, anonymous }) => {
    const token = anonymous ? null : localStorage.getItem('token')
    const response = await fetch('/graphql', {
      method: 'POST', credentials: 'omit',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ query, variables: { token } })
    })
    return response.json()
  }, { query, anonymous })
  expect(result.errors).toBeUndefined()
  return result.data
}

async function change(page: Page, channel: string, operation: string, extra = '', success = true) {
  const args = operation === 'InviteMembers' ? `userIds:["${target}"]` : `userId:"${target}"`
  const data = await graph(page, `mutation { ok: messenger${operation}(channelUrl:"${channel}", ${args}${extra}) }`)
  expect(data.ok, operation).toBe(success)
}

async function actor(page: Page, index: number) {
  const socket = io(new URL(page.url()).origin, {
    path: '/messenger', transports: ['polling'], upgrade: false, reconnection: false, forceNew: true,
    auth: { userId: f.ids[index], token: await page.evaluate(() => localStorage.getItem('token')) }
  })
  const events: string[] = []
  let ready = false
  socket.once('rooms_ready', () => { ready = true })
  socket.onAny((event: string, data?: {channelUrl?: string, channel_url?: string}) => {
    if ((data?.channelUrl ?? data?.channel_url) === f.private) events.push(event)
  })
  await expect.poll(() => ready).toBe(true)
  async function ack(event: string, fields = {}, success = true) {
    const result = await socket.timeout(4000).emitWithAck(event, { channelUrl: f.private, ...fields })
    expect(result.error).not.toBe('rate limit exceeded')
    expect(result.success, event).toBe(success)
    return result.message?.message_id
  }
  return { socket, events, ack }
}

async function matrix(operator: Page, page: Page) {
  const url = f.private
  const owner = await actor(operator, 0)
  const a = await actor(page, 2)
  const b = await actor(page, 2)
  try {
    const id = await owner.ack('send_message', { message: 'private passage', customType: 'lehites' })
    const reply = await owner.ack('send_message', { message: 'private reply', parentMessageId: id })
    const reaction = { messageId: id, reactionKey: 'heart' }
    await owner.ack('add_reaction', reaction)
    const read = async (allowed: boolean, anonymous = false) => {
      const data = await graph(page, `query ($token:String) {
        channel: messengerChannel(channelUrl:"${url}") { members { user_id is_online } }
        history: messengerMessages(channelUrl:"${url}") { message_id }
        root: messengerMessage(messageId:"${id}") { reactions { reaction_key } }
        thread: messengerThreadMessages(parentMessageId:"${id}") { message_id }
        page: pagecomments(channelUrl:"${url}",pageSlug:"lehites") { messages { message_id } }
        homefeed(token:$token,channel:["${url}"],message:["${id}"]) { feed { msg } groups { url } }
        homethread(token:$token,channel:"${url}",message:"${id}") { msg }
        mixed: homethread(token:$token,channel:"${f.open}",message:"${id}") { msg }
      }`, anonymous)
      expect(data.mixed ?? []).toEqual([])
      if (!allowed) {
        expect(data).toEqual({homefeed:{}})
        return
      }
      expect(data.channel.members).toContainEqual(expect.objectContaining({user_id:target}))
      expect(data.history).toContainEqual({message_id:id})
      expect(data.root.reactions).toContainEqual({reaction_key:'heart'})
      expect(data.thread).toContainEqual({message_id:reply})
      expect(data.page.messages).toContainEqual({message_id:id})
      expect(data.homefeed.feed).toEqual([{msg:'private passage'}])
      expect(data.homethread).toContainEqual({msg:'private reply'})
    }
    const activity = (client: typeof a) => {
      client.socket.emit('typing_start', { channelUrl:url })
      client.socket.emit('fire_action', { channelUrl:url, action:'page' })
    }
    const denied = async (state: string, parentMessageId?: string) => {
      stage(state)
      owner.events.length = 0
      activity(a)
      await read(false)
      await a.ack('subscribe_public_channel', {}, false)
      await a.ack('mark_read', {}, false)
      await a.ack('send_message', {message:'denied', parentMessageId}, false)
      await a.ack('add_reaction', reaction, false)
      const remove = (messageId: string) => a.socket.timeout(4000).emitWithAck('delete_message', {channelUrl:url,messageId})
      const denial = await remove(id)
      expect(denial.success).toBe(false)
      expect(await remove('missing')).toEqual(denial)
      expect(owner.events).not.toContain('typing')
      expect(owner.events).not.toContain('channel_action')
    }
    stage('anonymous')
    await read(false, true)
    a.socket.emit('update_state', {activeGroup:url})
    await denied('outsider')
    const active = async () => (await graph(page, 'query { messengerUser { metadata } }')).messengerUser.metadata?.activeGroup
    expect(await active()).not.toBe(url)
    const metadata = JSON.stringify(JSON.stringify({activeGroup:url}))
    const update = await graph(page, `mutation { messengerUpdateUserMetadata(userId:"${target}",metadata:${metadata}) }`)
    expect(update.messengerUpdateUserMetadata).toBe(false)
    await change(operator, url, 'InviteMembers')
    await denied('invited', id)
    stage('joined')
    await change(page, url, 'AcceptInvitation')
    for (const client of [a,b]) {
      await expect.poll(() => client.events).toContain('user_joined')
      await client.ack('subscribe_public_channel')
    }
    await operator.evaluate(() => { (window as any).__messengerSocket.disconnect() })
    owner.socket.disconnect()
    await expect.poll(() => a.events).toContain('user_presence')
    owner.socket.connect()
    await expect.poll(() => owner.socket.connected).toBe(true)
    await expect.poll(() => a.events.filter(event => event === 'user_presence')).toHaveLength(2)
    activity(a)
    a.socket.emit('update_state', {activeGroup:url})
    await expect.poll(active).toBe(url)
    await expect.poll(() => owner.events).toEqual(expect.arrayContaining(['typing','channel_action']))
    await read(true)
    for (const op of ['SetMute','RemoveMember','BanMember']) {
      const result = await graph(page, `mutation { ok: messenger${op}(channelUrl:"${url}", userId:"${f.ids[1]}"${op === 'SetMute' ? ',muted:true' : ''}) }`)
      expect(result.ok).toBe(false)
    }
    const prefs = await graph(page, `mutation { setStudyAlertPreferences(channelUrl:"${url}", muted:true) { mutedGroups } }`)
    expect(prefs.setStudyAlertPreferences.mutedGroups).toContain(url)
    const mine = await a.ack('send_message', {message:'joined'})
    await a.ack('add_reaction', reaction)
    await a.ack('remove_reaction', reaction)
    stage('muted')
    await change(operator, url, 'SetMute', ',muted:true')
    await read(true)
    await a.ack('send_message', {message:'muted'}, false)
    await a.ack('send_message', {message:'muted',parentMessageId:id}, false)
    await a.ack('edit_message', {messageId:mine,message:'muted edit'}, false)
    await change(operator, url, 'SetMute', ',muted:false')
    await a.ack('send_message', {message:'restored',parentMessageId:id})
    stage('remove')
    await change(operator, url, 'RemoveMember')
    for (const client of [a,b]) {
      await expect.poll(() => client.events).toContain('user_left')
      client.events.length = 0
    }
    b.socket.disconnect().connect()
    await expect.poll(() => b.socket.connected).toBe(true)
    await b.ack('subscribe_public_channel', {}, false)
    await denied('removed')
    owner.socket.disconnect().connect()
    await expect.poll(() => owner.socket.connected).toBe(true)
    activity(owner)
    await owner.ack('send_message', {message:'after removal'})
    await owner.ack('remove_reaction', reaction)
    await expect.poll(() => owner.events).toContain('reaction_changed')
    await page.waitForTimeout(200)
    expect(a.events).toEqual([])
    expect(b.events).toEqual([])
    await change(operator, url, 'InviteMembers')
    await change(page, url, 'AcceptInvitation')
    await change(operator, url, 'BanMember')
    await denied('banned', id)
    await change(operator, url, 'InviteMembers', '', false)
    await change(page, url, 'AcceptInvitation', '', false)
    await change(operator, url, 'UnbanMember')
  } finally {
    for (const client of [owner,a,b]) client.socket.close()
  }
}

async function failFirstRefresh(page: Page) {
  let attempts = 0
  let fail!: () => void
  const first = new Promise<void>(resolve => { fail = resolve })
  let resume!: () => void
  const pending = new Promise<void>(resolve => { resume = resolve })
  await page.route(new URL('/graphql', page.url()).href, async route => {
    const query = route.request().postDataJSON()?.query || ''
    if (!query.includes('messengerMyChannels(')) return route.fallback()
    attempts++
    if (attempts === 1) {
      await first
      return route.fulfill({status:503, json:{errors:[{message:'offline'}]}})
    }
    await pending
    return route.fallback()
  })
  await page.evaluate(() => { (window as any).__messengerSocket.connect() })
  return { attempts: () => attempts, fail, resume }
}

async function selectorDuringRetry(page: Page, sender: Awaited<ReturnType<typeof actor>>) {
  stage('selector-preview')
  const reader = await actor(page, 0)
  try {
    await reader.ack('mark_read')
  } finally {
    reader.socket.close()
  }
  await page.evaluate(() => { (window as any).__messengerSocket.disconnect() })
  await page.waitForTimeout(1050)
  await sender.ack('send_message', {message:'private selector preview', customType:'comment'})
  await page.evaluate(() => { (window as any).__messengerSocket.connect() })
  const toggle = page.locator('.StudyGroupSelect:visible').first()
  const total = toggle.locator('.totalUnreadCount')
  const row = page.locator('.groupListItem').filter({hasText:f.private})
  await expect(total).toHaveText('1')
  await toggle.click()
  await expect(row.locator('.speaker')).toBeVisible()
  await expect(row.locator('.lastMessage .message')).toHaveText('private selector preview')
  await expect(row.locator('.groupListItemBadge')).toHaveText('1')
  await page.evaluate(() => { (window as any).__messengerSocket.disconnect() })
  const refresh = await failFirstRefresh(page)
  try {
    stage('selector-suspended')
    await expect.poll(refresh.attempts).toBe(1)
    await expect(row).toHaveCount(0, {timeout:2000})
    await expect(total).toHaveCount(0)
    refresh.fail()
    await expect.poll(refresh.attempts).toBe(2)
    await expect(row).toHaveCount(0)
    await expect(total).toHaveCount(0)
    await expect(page.locator('.groupListItem').filter({hasText:f.open})).toBeVisible()
  } finally {
    refresh.fail()
    refresh.resume()
  }
  await expect(row.locator('.lastMessage .message')).toHaveText('private selector preview')
  await expect(total).toHaveText('1')
  await page.unrouteAll({behavior:'wait'})
  await toggle.click()
}

test('private access through moderation and reconnect', async ({ readers }, info) => {
  const { operator, member, outsider } = readers
  member.setDefaultTimeout(6000)
  outsider.setDefaultTimeout(10000)
  const channel = f.unjoined[2]!
  stage('preview')
  await expect.poll(() => outsider.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
  await change(member, channel, 'InviteMembers')
  const preview = await graph(outsider, `query { loadGroupsFromHash(hash:["${process.env.STUDY_RUN_ID}"]) {
    name members { user_id } messages { message }
  } }`)
  expect(preview.loadGroupsFromHash).toEqual([{name:channel}])
  const sender = await actor(member, 1)
  const text = 'private-' + info.project.name
  try {
    if (info.project.name === 'desktop') await selectorDuringRetry(operator, sender)
    await sender.ack('send_message', {channelUrl:channel, message:text, customType:'comment'})
    await outsider.evaluate(path => {
      history.pushState({}, '', path)
      dispatchEvent(new PopStateEvent('popstate'))
    }, '/invite/' + process.env.STUDY_RUN_ID)
    await expect(outsider.locator('.inviteHeader')).toContainText(channel)
    await expect(outsider.getByText(text, {exact:true})).toHaveCount(0)
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    let held = false
    let delivered = false
    const offline = info.project.name === 'mobile'
    await outsider.route(new URL('/graphql', outsider.url()).href, async route => {
      const query = route.request().postDataJSON()?.query || ''
      if (!query.includes('messengerMessages(') || !query.includes(channel)) return route.fallback()
      const response = await route.fetch({ maxRedirects:0 })
      held = (await response.text()).includes(text)
      await pending
      await route.fulfill({response})
      await response.dispose()
      delivered = true
    })
    stage('history')
    await outsider.locator('.accept_decline .btn-success').click()
    const heading = outsider.locator('.StudyGroupHeader .GroupName:visible, .MobileChatHeaderTitle:visible')
    await expect(heading).toHaveText(channel)
    await expect.poll(() => held).toBe(true)
    const input = outsider.locator('.StudyGroupChatInput textarea:visible').first()
    await input.fill('private draft')
    await expect(outsider.locator('.groupAdminButton:visible, .requestToggle:visible')).toHaveCount(0)
    stage('revoke')
    await outsider.evaluate(() => { (window as any).__messengerSocket.disconnect() })
    if (offline) await change(member, channel, 'RemoveMember')
    const refresh = await failFirstRefresh(outsider)
    try {
      refresh.fail()
      await expect.poll(refresh.attempts).toBe(2)
      await expect(heading).toHaveCount(0)
      await expect(outsider.locator('.StudyGroupChatInput textarea').first()).toHaveValue('private draft')
      refresh.resume()
      if (!offline) {
        await expect(heading).toHaveText(channel)
        await expect(input).toHaveValue('private draft')
        stage('admin')
        await member.locator('.StudyGroupSelect:visible').first().click()
        const row = member.locator('.groupListItem').filter({hasText:channel})
        if (!(await row.evaluate(el => el.classList.contains('active')))) {
          await row.locator('.groupName').click()
          await expect(row).toHaveClass(/active/)
        }
        await row.locator('.groupName').click()
        stage('admin-open')
        await member.locator('.StudyGroupSideBar .groupAdminButton').click()
        stage('admin-menu')
        const card = member.locator('.userAdminBox').filter({hasText:f.users[2]})
        const actions = card.locator('.actions')
        await actions.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await actions.click({ button: 'right', timeout: 5000 })
        stage('admin-remove')
        const remove = card.getByText('Remove from group', { exact: true })
        await expect(remove).toBeVisible()
        await expect(remove).toBeInViewport()
        stage('remove-visible')
        await remove.click({ timeout: 5000 })
      }
      await expect(outsider.locator('.StudyGroupChatInput textarea')).toHaveCount(0, {timeout:15000})
      await expect(heading.filter({hasText:channel})).toHaveCount(0)
    } finally {
      refresh.resume()
      release()
    }
    await expect.poll(() => delivered).toBe(true)
    await outsider.unrouteAll({behavior:'wait'})
    await outsider.waitForTimeout(150)
    await expect(outsider.locator('.StudyGroupChat .Message').filter({hasText:text})).toHaveCount(0)
    await expect(outsider.locator('.StudyGroupChatInput textarea').filter({visible:true})).toHaveCount(0)
    expect(await outsider.evaluate(() => localStorage.getItem('activeGroup'))).not.toBe(channel)
    await expect(outsider.locator('.groupListItem').filter({hasText:channel})).toHaveCount(0)
  } finally {
    sender.socket.close()
    await graph(member, `mutation { messengerRemoveMember(channelUrl:"${channel}",userId:"${target}") }`)
  }
  if (info.project.name === 'desktop') await matrix(operator, outsider)
  stage('complete')
})
