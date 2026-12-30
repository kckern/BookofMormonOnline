import { act, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { StudyGroupChatPanel } from '../StudyHall'
import MessengerController from 'src/models/MessengerController'

let app, messenger
vi.mock('src/contexts/AppControllerContext', () => ({ useAppController: () => app }))
vi.mock('src/contexts/MessengerContext', () => ({ useMessenger: () => messenger }))
vi.mock('src/views/_Common/Study/Study.js', () => ({ LikeButton: () => null, CommentInput: () => null }))
vi.mock('react-quill-new', () => ({ default: () => null }))
vi.mock('src/models/analytics/index.js', () => ({ analytics: { goal: vi.fn() }, GOALS: {} }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function discussion(overrides = {}) {
  const observers = new Map()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback) { this.callback = callback }
    observe(node) { observers.set(node, this.callback) }
    disconnect() {
      for (const [node, callback] of observers) if (callback === this.callback) observers.delete(node)
    }
  })
  messenger = Object.create(MessengerController.prototype)
  messenger.userId = 'me'
  const emit = vi.fn().mockResolvedValue({ success: true })
  messenger.socket = { connected: true, emit, timeout: () => ({ emitWithAck: emit }) }
  const channel = messenger._normalizeChannel({
    channel_url: 'a', custom_type: 'private', members: [{ user_id: 'me', state: 'joined' }]
  })
  const studyGroup = { activeGroup: channel, groupList: [channel], isDrawerOpen: true, studyModeOn: true, ...overrides }
  app = { states: { studyGroup, editor: {}, parentMessage: {}, user: { social: { user_id: 'me' } } } }
  messenger.loadStudyPage = vi.fn().mockResolvedValue(['10', '9'].map(messageId => ({
    messageId, channelUrl: 'a', createdAt: 100, message: 'root ' + messageId, data: '',
    sender: { userId: 'me' }, mentionedUsers: [], parentMessageId: 0
  })))
  const panel = () => <MemoryRouter><StudyGroupChatPanel channel={channel} /></MemoryRouter>
  const view = render(panel())
  await view.findByText('root 10')
  const intersect = isIntersecting => act(() => {
    const target = view.container.querySelector('[messageid="10"]')
    observers.get(target)?.([{ target, isIntersecting }])
  })
  const queued = observers.get(view.container.querySelector('[messageid="10"]'))
  return { intersect, queued, emit, cover: open => {
    app.states.popUp = { type: 'group/a', ids: ['leaderboard'], open }
    view.rerender(panel())
  }, setOpen: value => {
    studyGroup.isDrawerOpen = value
    view.rerender(panel())
  } }
}

it('waits for the newest root to intersect, rechecks on tab return and sends its ID once', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const { intersect, emit } = await discussion()
  intersect(true)
  expect(emit).not.toHaveBeenCalled()
  intersect(false)
  visibility.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(emit).not.toHaveBeenCalled()
  visibility.mockReturnValue('hidden')
  intersect(true)
  visibility.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  intersect(true)
  expect(emit).toHaveBeenCalledExactlyOnceWith('mark_read', { channelUrl: 'a', throughMessageId: '10' })
})

it('discards a hidden positive intersection when the root is offscreen on tab return', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const { intersect, queued, emit } = await discussion()
  intersect(true)
  visibility.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  queued([{ isIntersecting: true }])
  intersect(false)
  expect(emit).not.toHaveBeenCalled()
  intersect(true)
  expect(emit).toHaveBeenCalledOnce()
})

async function reconnect() {
  await act(async () => {
    window.dispatchEvent(new Event('messengerDisconnected'))
    window.dispatchEvent(new Event('messengerReconnected'))
  })
}

it('rechecks a continuously visible root when the first connection outlasts the retry', async () => {
  const { intersect, emit } = await discussion()
  const handlers = {}
  messenger.socket.connected = false
  messenger.socket.on = (event, handler) => { handlers[event] = handler }
  messenger.publicSubscriptions = new Set()
  messenger.setupEventHandlers()
  const mark = vi.spyOn(app.states.studyGroup.activeGroup, 'markAsRead')
  vi.useFakeTimers()
  vi.spyOn(IntersectionObserver.prototype, 'observe').mockImplementation(function (target) {
    this.callback([{ target, isIntersecting: true }])
  })
  intersect(true)
  await vi.advanceTimersByTimeAsync(2500)
  expect(mark).toHaveBeenCalledTimes(2)
  expect(emit).not.toHaveBeenCalled()
  messenger.socket.connected = true
  await act(async () => handlers.connect())
  expect(emit).not.toHaveBeenCalled()
  await act(async () => handlers.rooms_ready())
  expect(emit).toHaveBeenCalledExactlyOnceWith('mark_read', { channelUrl: 'a', throughMessageId: '10' })
  expect(messenger.loadStudyPage).toHaveBeenCalledTimes(2)
})

it('retries a dropped read only after fresh visibility and ignores late failures', async () => {
  const { intersect, emit } = await discussion()
  const dropped = Promise.withResolvers()
  emit.mockReturnValueOnce(dropped.promise)
  intersect(true)
  intersect(true)
  expect(emit).toHaveBeenCalledOnce()
  await reconnect()
  intersect(false)
  expect(emit).toHaveBeenCalledOnce()
  intersect(true)
  expect(emit).toHaveBeenCalledTimes(2)
  await act(async () => dropped.resolve({ success: false }))
  await reconnect()
  intersect(true)
  expect(emit).toHaveBeenCalledTimes(2)
})

it('retries transient failures but settles a stale cursor after a lost acknowledgement', async () => {
  const { intersect, emit } = await discussion()
  emit.mockResolvedValueOnce({ success: false, error: 'temporarily unavailable' })
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce({ success: false, error: 'invalid or stale read cursor' })
  for (let i = 1; i <= 3; i++) {
    await act(async () => intersect(true))
    expect(emit).toHaveBeenCalledTimes(i)
    await reconnect()
  }
  intersect(true)
  expect(emit).toHaveBeenCalledTimes(3)
})

it('never marks a closed drawer and observes again after reopening', async () => {
  const { intersect, emit, setOpen } = await discussion({ isDrawerOpen: false })
  intersect(true)
  expect(emit).not.toHaveBeenCalled()
  setOpen(true)
  intersect(true)
  expect(emit).toHaveBeenCalledOnce()
})

it('ignores a queued intersection delivered after the panel closes', async () => {
  const { queued, emit, setOpen } = await discussion()
  setOpen(false)
  queued([{ isIntersecting: true }])
  expect(emit).not.toHaveBeenCalled()
})

it.each([{ pendingGroupUrls: ['a'] }, { activeGroup: { url: 'b' } }])('ignores pending and inactive groups', async overrides => {
  const { intersect, emit } = await discussion(overrides)
  intersect(true)
  expect(emit).not.toHaveBeenCalled()
})

it('keeps a personal read update when earlier channel and reconnect requests resolve late', async () => {
  const handlers = {}
  const controller = Object.create(MessengerController.prototype)
  const pending = Promise.withResolvers()
  Object.assign(controller, {
    readVersion: 0, latestReads: new Map(), channelVersions: new Map(),
    channels: new Map(), userId: 'me', socket: { on: (event, handler) => { handlers[event] = handler } },
    appController: { functions: { updateListedStudyGroup: vi.fn() } },
    gqlRequest: () => pending.promise
  })
  controller.setupEventHandlers()
  const refresh = controller.refetchChannel('a')
  const reconnect = controller.getStudyGroups(true)
  handlers.unread_count_changed({ channelUrl: 'a', unreadCount: 0 })
  clearTimeout(controller._unreadRefreshTimer)
  const group = { channel_url: 'a', custom_type: 'private', unread_message_count: 2 }
  pending.resolve({ messengerChannel: group, messengerMyChannels: [group] })
  expect((await refresh).unreadMessageCount).toBe(0)
  expect((await reconnect)[0].unreadMessageCount).toBe(0)
})

it('ignores intersections behind a mobile drawer and requires fresh visibility after close', async () => {
  vi.stubGlobal('innerWidth', 390)
  const scroll = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = vi.fn()
  try {
    const { cover, intersect, queued, emit } = await discussion({ isMobileChat: true })
    cover(true)
    queued([{ isIntersecting: true }])
    intersect(true)
    expect(emit).not.toHaveBeenCalled()
    cover(false)
    expect(emit).not.toHaveBeenCalled()
    intersect(true)
    expect(emit).toHaveBeenCalledOnce()
  } finally {
    Element.prototype.scrollIntoView = scroll
  }
})

it('catches up only after application readiness on the first connection and reconnect', async () => {
  const { emit } = await discussion()
  const handlers = {}
  messenger.socket.on = (name, fn) => { handlers[name] = fn }
  messenger.publicSubscriptions = new Set()
  messenger.reconcileStudyGroups = vi.fn()
  messenger.setupEventHandlers()
  for (const n of [1, 2]) {
    await act(async () => handlers.connect())
    expect(messenger.loadStudyPage).toHaveBeenCalledTimes(n)
    await act(async () => handlers.rooms_ready?.())
    expect(messenger.loadStudyPage).toHaveBeenCalledTimes(n + 1)
    await act(async () => handlers.disconnect())
  }
  expect(emit).not.toHaveBeenCalled()
})
