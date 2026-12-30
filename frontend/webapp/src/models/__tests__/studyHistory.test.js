import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { StudyGroupChatPanel } from 'src/views/_Common/Study/StudyHall'

let app, messenger
vi.mock('src/contexts/AppControllerContext', () => ({ useAppController: () => app }))
vi.mock('src/contexts/MessengerContext', () => ({ useMessenger: () => messenger }))
vi.mock('src/views/_Common/Study/Study.js', () => ({ LikeButton: () => null, CommentInput: () => null }))
vi.mock('react-quill-new', () => ({ default: () => null }))
vi.mock('src/models/analytics/index.js', () => ({ analytics: { goal: vi.fn() }, GOALS: {} }))
import MessengerController from '../MessengerController'
import { mergeStudyPage } from '../studyHistory'
import { shapeThreadInfo } from '../messengerShapes'

it('keeps the socket replier avatars when a root is edited', () => {
  const info = shapeThreadInfo({ reply_count: 1, most_replies: [{ user_id: 'author', nickname: 'Reader' }] })
  expect(info.mostRepliedUsers[0]?.userId).toBe('author')
})

it('suspends private groups on reconnect and checks membership after room admission', async () => {
  const events = {}
  const controller = Object.create(MessengerController.prototype)
  const group = { url: 'private', customType: 'private' }
  const setPendingStudyGroups = vi.fn()
  controller.appController = { states: { studyGroup: { groupList: [group] } },
    functions: { setPendingStudyGroups, setStudyGroups: vi.fn() } }
  controller.socket = { connected: true, id: 'new', on: (key, cb) => { events[key] = cb } }
  controller.publicSubscriptions = new Set()
  controller.hasConnected = true
  let joined = true
  controller.getStudyGroups = vi.fn(async () => joined ? [group] : [])
  controller.revokeStudyGroup = vi.fn()
  controller.setupEventHandlers()
  await events.connect()
  expect(setPendingStudyGroups).toHaveBeenCalledWith(['private'])
  joined = false
  await events.rooms_ready()
  await Promise.resolve()
  expect(controller.revokeStudyGroup).toHaveBeenCalledWith('private')
  expect(setPendingStudyGroups).toHaveBeenLastCalledWith([])
})

const rows = Array.from({ length: 65 }, (_, i) => ({
  messageId: String(65 - i), createdAt: 100, channelUrl: 'a', parentMessageId: 0
}))

it('retains both boundaries and ignores another group and replies', () => {
  const merged = mergeStudyPage('a', null, rows.slice(0, 30), [
    ...rows.slice(30, 60), { ...rows[0], messageId: 65, message: 'edited' },
    { ...rows[60], channelUrl: 'b' }, { ...rows[61], parentMessageId: '65' }
  ])
  expect(merged.map(row => String(row.messageId))).toEqual(rows.slice(0, 60).map(row => row.messageId))
  expect(merged[0].message).toBe('edited')
})

it('isolates a thread and orders by date before numeric id', () => {
  const reply = { ...rows[1], parentMessageId: 65 }
  const newer = { ...reply, messageId: '9', createdAt: 101 }
  expect(mergeStudyPage('a', '65', [rows[0], reply], [
    { ...reply, parentMessageId: '64' }, { ...reply, channelUrl: 'b' }, newer
  ])).toEqual([newer, reply])
})

it('keeps study pages newest first and legacy loaders oldest first, and propagates failures', async () => {
  const controller = Object.create(MessengerController.prototype)
  const wire = ['11', '10'].map(message_id => ({ message_id, channel_url: 'a', created_at: 100 }))
  controller.gqlRequest = vi.fn().mockResolvedValue({ messengerMessages: wire })
  const page = await controller.loadStudyPage('a', '12')
  expect(page.map(row => String(row.messageId))).toEqual(['11', '10'])
  expect(controller.gqlRequest.mock.calls[0][0]).toContain('channelUrl: "a", limit: 30, before: "12"')
  const group = { url: 'a' }
  for (const result of [await controller.loadGroupMessages(group), await controller.loadPreviousMessages({ group, id: '12' })]) {
    expect(result.map(row => String(row.messageId))).toEqual(['10', '11'])
  }
  controller.gqlRequest.mockRejectedValue(new Error('offline'))
  await expect(controller.loadStudyPage('a')).rejects.toThrow('offline')
  await expect(controller.loadThreadedMessages(page[0], { rejectErrors: true })).rejects.toThrow('offline')
})

async function discussion(lastParent = null, lookup = vi.fn(), size = 2) {
  const roots = rows.slice(0, size).map(row => ({
    ...row, message: 'root ' + row.messageId, data: '', mentionedUsers: [], threadInfo: null, sender: { userId: 'me' }
  }))
  const channel = {
    url: 'a', myMemberState: 'joined', members: [], markAsRead: vi.fn(),
    lastMessage: { parentMessageId: lastParent }, updateUserMessage: vi.fn(), deleteMessage: vi.fn()
  }
  app = {
    states: {
      studyGroup: { activeGroup: channel, groupList: [channel] },
      editor: {}, parentMessage: {}, user: { social: { user_id: 'me' } }
    },
    functions: { setSlug: vi.fn() }
  }
  messenger = {
    sb: { message: { getMessage: lookup } },
    loadStudyPage: vi.fn().mockResolvedValue(roots),
    loadThreadedMessages: vi.fn().mockResolvedValue({ threadedMessages: [] })
  }
  const view = render(<MemoryRouter><StudyGroupChatPanel channel={channel} /></MemoryRouter>)
  await view.findByText('root 65')
  const find = selector => view.container.querySelector(selector)
  const open = id => fireEvent.click(find(`[messageid="${id}"] .timeStamp a`))
  return { ...view, roots, channel, open, find }
}

it('discards automatic selection after a reader opens and dismisses another thread', async () => {
  const pending = Promise.withResolvers()
  const { open, roots, find } = await discussion('65', () => pending.promise)
  open(64)
  expect(find('.thread').textContent).toContain('root 64')
  fireEvent.click(find('.thread .close'))
  await act(async () => pending.resolve(roots[0]))
  expect(find('.thread')).toBeNull()
})

it('retries a failed automatic parent lookup', async () => {
  const lookup = vi.fn().mockRejectedValueOnce(new Error('offline'))
  const view = await discussion('65', lookup)
  lookup.mockResolvedValue(view.roots[0])
  fireEvent.click(await view.findByText('Retry opening thread'))
  await waitFor(() => expect(view.find('.thread')?.textContent).toContain('root 65'))
})

it('keeps the selected thread when an older delete completes', async () => {
  const { open, channel, find } = await discussion()
  const pending = Promise.withResolvers()
  channel.deleteMessage.mockReturnValue(pending.promise)
  open(65)
  fireEvent.click(find('.thread .delete'))
  fireEvent(window, Object.assign(new CustomEvent('deleteMessage'), { isDelete: true, hideDeleteMessageAlert: vi.fn() }))
  expect(channel.deleteMessage).toHaveBeenCalledOnce()
  open(64)
  await act(async () => pending.resolve(true))
  expect(find('.thread')?.textContent).toContain('root 64')
  expect(find('[messageid="65"]')).toBeNull()
})

it('isolates abandoned and in-flight edits from the next thread editor', async () => {
  const { open, channel, find, roots } = await discussion()
  const pending = Promise.withResolvers()
  channel.updateUserMessage.mockReturnValue(pending.promise)
  open(65)
  fireEvent.click(find('.thread .edit'))
  open(64)
  fireEvent.click(find('.thread .edit'))
  fireEvent.change(find('.thread .updateInput'), { target: { value: 'only for 64' } })
  fireEvent.click(find('.thread button'))
  expect(channel.updateUserMessage.mock.calls).toEqual([['64', { message: 'only for 64', customType: 'comment' }]])
  open(65)
  fireEvent.click(find('.thread .edit'))
  const editor = find('.thread .updateInput')
  fireEvent.change(editor, { target: { value: 'new draft' } })
  await act(async () => pending.resolve({ ...roots[1], message: 'only for 64' }))
  expect(find('.thread .updateInput')?.value).toBe('new draft')
})

it('retries parent recovery and ignores its response after switching threads', async () => {
  const lookup = vi.fn().mockRejectedValueOnce(new Error('offline'))
  const view = await discussion(null, lookup)
  view.open(65)
  fireEvent(window, new CustomEvent('messengerReconnected'))
  const pending = Promise.withResolvers()
  lookup.mockReturnValue(pending.promise)
  fireEvent.click(await view.findByText('Retry loading thread'))
  expect(lookup).toHaveBeenCalledTimes(2)
  view.open(64)
  await act(async () => pending.resolve(null))
  expect(view.find('.thread')?.textContent).toContain('root 64')
})

it('renders the recovered parent and closes the thread when it disappears', async () => {
  const lookup = vi.fn()
  const view = await discussion(null, lookup)
  view.open(65)
  lookup.mockResolvedValueOnce({ ...view.roots[0], message: 'recovered edit' })
  fireEvent(window, new CustomEvent('messengerReconnected'))
  await waitFor(() => expect(view.find('.thread .Message')?.textContent).toContain('recovered edit'))
  lookup.mockResolvedValueOnce(null)
  fireEvent(window, new CustomEvent('messengerReconnected'))
  await waitFor(() => expect(view.find('.thread')).toBeNull())
})

it('accepts filtered empty collections only on successful requests', async () => {
  const c = Object.create(MessengerController.prototype)
  const fetch = vi.spyOn(globalThis, 'fetch')
  const thread = () => c.loadThreadedMessages({ messageId: '1' }, { rejectErrors: true })
  try {
    fetch.mockImplementation(async () => ({ ok: true, json: async () => ({ data: {} }) }))
    await expect(c.loadStudyPage('a', '30')).resolves.toEqual([])
    await expect(thread()).resolves.toMatchObject({ threadedMessages: [] })
    for (const response of [
      { ok: false, json: async () => ({ data: {} }) },
      { ok: true, json: async () => ({ data: {}, errors: [{ message: 'denied' }] }) },
      { ok: true, json: async () => ({ data: null }) },
      { ok: true, json: async () => ({ data: { messengerMessages: {}, messengerThreadMessages: null } }) }
    ]) {
      fetch.mockResolvedValue(response)
      await expect(c.loadStudyPage('a')).rejects.toThrow()
      await expect(thread()).rejects.toThrow()
    }
  } finally {
    fetch.mockRestore()
  }
})

it('drops absent roots below an unchanged newest row and preserves intervening edits and additions', async () => {
  const { find, roots } = await discussion()
  const pending = Promise.withResolvers()
  messenger.loadStudyPage.mockReturnValueOnce(pending.promise)
  fireEvent(window, new Event('messengerReconnected'))
  const edit = { ...roots[0], message: 'live edit' }
  fireEvent(window, Object.assign(new Event('updateMessage'), { message: edit }))
  fireEvent(window, Object.assign(new Event('addMessage'), { message: { ...edit, messageId: '66', message: 'live' } }))
  await act(async () => pending.resolve([roots[0]]))
  expect(find('[messageid="65"]').textContent).toContain('live edit')
  expect(find('[messageid="66"]')).toBeTruthy()
  expect(find('[messageid="64"]')).toBeNull()
})

it('keeps a newer live reply count through a delayed root edit', async () => {
  const { roots, find } = await discussion()
  const reply = { channelUrl: 'a', messageId: '90', parentMessageId: '65', sender: { nickname: 'Reader' } }
  fireEvent(window, Object.assign(new Event('addMessageToThread65'), { message: reply }))
  const edit = { ...roots[0], message: 'updated', updatedAt: 301, threadInfo: { replyCount: 0, mostRepliedUsers: [] } }
  fireEvent(window, Object.assign(new Event('updateMessage'), { message: edit }))
  expect(find('[messageid="65"]').textContent).toContain('updated')
  expect(find('[messageid="65"] .messageResponses')?.getAttribute('data-reply-count')).toBe('1')
})

it('refreshes mounted reply counts, deduplicating server, echo and retry', async () => {
  const { roots, find } = await discussion()
  const count = () => find('[messageid="65"] .messageResponses')?.getAttribute('data-reply-count')
  const reply = { channelUrl: 'a', messageId: '80', parentMessageId: '65', sender: { nickname: 'Reader' } }
  const echo = () => fireEvent(window, Object.assign(new Event('addMessageToThread65'), { message: reply }))
  const refresh = async ids => {
    messenger.loadStudyPage.mockResolvedValueOnce([{ ...roots[0], threadInfo: {
      replyCount: ids.length, replyIds: ids, mostRepliedUsers: []
    } }])
    await act(async () => fireEvent(window, new Event('messengerReconnected')))
  }
  await refresh(['80'])
  expect(count()).toBe('1')
  echo()
  echo()
  expect(count()).toBe('1')
  await refresh([])
  expect(count()).toBeUndefined()
})

it('retries the same older cursor and reconciles the full loaded range after reconnect', async () => {
  const callbacks = new Map()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(fn) { this.fn = fn }
    observe(node) { callbacks.set(node, this.fn) }
    disconnect() {}
  })
  try {
    const view = await discussion(null, vi.fn(), 30)
    const data = rows.map(row => ({ ...view.roots[0], ...row, message: 'root ' + row.messageId }))
    messenger.loadStudyPage.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(data.slice(30, 60))
    await act(async () => callbacks.get(view.find('[messageid="36"]'))([{ isIntersecting: true }]))
    fireEvent.click(await view.findByText('Retry loading history'))
    await view.findByText('root 6')
    expect(messenger.loadStudyPage.mock.calls.slice(-2)).toEqual([['a', '36'], ['a', '36']])
    messenger.loadStudyPage.mockResolvedValueOnce(data.slice(0, 30))
      .mockResolvedValueOnce([{ ...data[30], message: 'older corrected' }, ...data.slice(32, 61)])
    await act(async () => fireEvent(window, new Event('messengerReconnected')))
    expect(view.find('[messageid="35"]').textContent).toContain('older corrected')
    expect(view.find('[messageid="34"]')).toBeNull()
    expect(view.find('[messageid="6"]')).toBeTruthy()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('combines a refreshed thread with a newer live reply and delete during recovery', async () => {
  const { roots, find } = await discussion()
  const pending = Promise.withResolvers()
  messenger.loadStudyPage.mockReturnValueOnce(pending.promise)
  fireEvent(window, new Event('messengerReconnected'))
  const message = { channelUrl: 'a', parentMessageId: '65', messageId: '90', sender: { nickname: 'One' } }
  const echo = () => fireEvent(window, Object.assign(new Event('addMessageToThread65'), { message }))
  echo()
  fireEvent(window, new CustomEvent('messengerMessageDeleted', { detail: { channelUrl: 'a', messageId: '89' } }))
  await act(async () => pending.resolve([{ ...roots[0], threadInfo: {
    replyCount: 3, replyIds: ['87', '88', '89'], mostRepliedUsers: []
  } }]))
  echo()
  expect(find('[messageid="65"] .messageResponses')?.getAttribute('data-reply-count')).toBe('3')
})

it('sends bookmark details only to the active study group and suppresses them when study is off', () => {
  const controller = Object.create(MessengerController.prototype)
  const channels = [{ url: 'private' }, { url: 'open' }]
  const studyGroup = { activeGroup: channels[0], studyModeOn: true }
  controller.appController = { states: { studyGroup } }
  controller.gqlRequest = vi.fn().mockResolvedValue({})
  controller.socket = { emit: vi.fn() }
  const summary = () => controller.updateUserSummary({ channels, summaryData: { completed: 3, slug: 'page' } })
  summary()
  studyGroup.studyModeOn = false
  summary()
  const actions = controller.socket.emit.mock.calls.map(([, payload]) => JSON.parse(payload.action).val)
  expect(JSON.parse(actions[0].bookmark)).toMatchObject({ channel: 'private', slug: 'page' })
  for (const action of actions.slice(1)) expect(action).toEqual({ summary: '{"completed":3}' })
})
