import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { HomeFeed } from '../Feed'
import api from 'src/models/BoMOnlineAPI'
import MessengerController from 'src/models/MessengerController'

let app, messenger
vi.mock('src/contexts/AppControllerContext', () => ({ useAppController: () => app }))
vi.mock('src/contexts/MessengerContext', () => ({ useMessenger: () => messenger }))
vi.mock('src/models/BoMOnlineAPI', () => ({ default: vi.fn() }))
vi.mock('src/models/analytics/index.js', () => ({ analytics: { goal: vi.fn() }, GOALS: {} }))
vi.mock('../Community.js', () => ({
  GroupLeaderBoard: () => null, GroupCallToAction: () => null, communityHref: () => '/', groupImgFallback: vi.fn()
}))
vi.mock('src/views/_Common/Study/StudyInFeed', () => ({ TextInFeed: ({ textData }) => <span>{textData.body}</span> }))
vi.mock('react-quill-new', () => ({ default: () => null }))

function mount(delay, beta = false) {
  messenger = Object.create(MessengerController.prototype)
  const emitWithAck = vi.fn()
  messenger.socket = { connected: true, emit: vi.fn(), timeout: () => ({ emitWithAck }) }
  messenger.userId = 'reader'
  const group = messenger._normalizeChannel({
    channel_url: 'private', custom_type: 'private', members: [{ user_id: 'reader', state: 'joined' }]
  })
  const studyGroup = { activeGroup: group, groupList: [group] }
  const user = { user: 'reader', token: 'test', social: { user_id: 'reader' }, progress: {} }
  app = { states: { user, studyGroup } }
  const item = { id: '1', msg: 'private post', user: user.social, channel_url: group.url, link: { key: 'text', val: '1', lang: 'en' } }
  const result = { homefeed: [{ groups: [{ name: 'private banner', url: group.url, privacy: 'private', ...(beta && { membership_policy: 'fixed', reply_policy: 'authenticated' }) }], feed: [item] }] }
  const linked = { textInFeed: { 1: { body: 'private passage' } } }
  const pending = Promise.withResolvers()
  api.mockImplementation(async query => {
    if (query.homefeed) return delay === 'posts' ? pending.promise : result
    if (query.homethread) return { homethread: [{ ...item, id: '2', msg: 'private reply' }] }
    return delay === 'links' ? pending.promise : linked
  })
  const draw = () => <MemoryRouter><HomeFeed activeGroup={group.url} unlistedBeta={beta} /></MemoryRouter>
  if (beta) {
    studyGroup.groupList = []
    messenger.subscribePublicChannel = vi.fn()
    messenger.unsubscribePublicChannel = vi.fn()
    Object.defineProperty(messenger, 'sb', { value: { groupChannel: { getChannel: async () => group } } })
  }
  const view = render(draw())
  return { ...view, emitWithAck, invalidate: async change => {
    if (change === 'suspend') studyGroup.pendingGroupUrls = [group.url]
    else if (change === 'resume') {
      studyGroup.pendingGroupUrls = []
      studyGroup.groupList = [group]
    }
    else if (change === 'logout') app.states.user = { progress: {} }
    else studyGroup.groupList = []
    view.rerender(draw())
    await act(async () => pending.resolve(delay === 'posts' ? result : linked))
  } }
}

it('keeps a discoverable group banner when the API omits its empty feed', async () => {
  api.mockResolvedValueOnce({ homefeed: [{ groups: [{ url: 'private', name: 'Group with no posts', privacy: 'open' }] }] })
  const view = mount()
  expect(await view.findByText('Group with no posts')).toBeVisible()
  expect(view.getByRole('status')).toHaveTextContent('No discussions to show yet')
})

it('distinguishes a failed query from an empty discussion and retries it', async () => {
  api.mockResolvedValueOnce({})
  const view = mount()
  const retry = await view.findByRole('button', { name: /retry/i })
  expect(view.container.textContent).not.toContain('No discussions yet')
  fireEvent.click(retry)
  await view.findByText('private reply')
})

it.each(['suspend', 'logout', 'remove'])('clears all private feed content on %s', async change => {
  const view = mount()
  await view.findByText('private reply')
  expect(view.getByText('private passage')).toBeVisible()
  await view.invalidate(change)
  expect(view.container.textContent).not.toContain('private')
})

it.each(['links', 'posts'])('discards delayed %s after removal', async delay => {
  const view = mount(delay)
  await act(async () => {})
  await view.invalidate('remove')
  expect(view.container.textContent).not.toContain('private')
})

it('keeps a retry across pending membership but discards it after actual removal', async () => {
  const view = mount()
  const box = await view.findByRole('textbox')
  const ack = Promise.withResolvers()
  view.emitWithAck.mockReturnValueOnce(ack.promise).mockResolvedValueOnce({
    success: true, message: { channel_url: 'private', message_id: '3', message: 'my draft', user: { user_id: 'reader' } }
  })
  fireEvent.change(box, { target: { value: 'my draft' } })
  fireEvent.keyPress(box, { key: 'Enter', charCode: 13 })
  await view.invalidate('suspend')
  expect(view.queryByRole('textbox')).toBeNull()
  await act(async () => ack.reject(new Error('disconnected')))
  await view.invalidate('resume')
  const restored = await view.findByRole('textbox')
  expect(restored).toHaveValue('my draft')
  fireEvent.keyPress(restored, { key: 'Enter', charCode: 13 })
  await view.findByText('my draft')
  expect(view.emitWithAck.mock.calls[1]).toEqual(view.emitWithAck.mock.calls[0])
  fireEvent.change(restored, { target: { value: 'delete this on removal' } })
  await view.invalidate('remove')
  await view.invalidate('resume')
  expect(await view.findByRole('textbox')).toHaveValue('')
})

it('recovers the Home reply after a deadline with the original id and draft', async () => {
  const view = mount()
  const box = await view.findByRole('textbox')
  view.emitWithAck.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({
    success: true, message: { channel_url: 'private', message_id: '3', message: 'my reply', user: { user_id: 'reader' } }
  })
  fireEvent.change(box, { target: { value: 'my reply' } })
  fireEvent.keyPress(box, { key: 'Enter', charCode: 13 })
  await act(async () => {})
  expect(box).toBeEnabled()
  expect(box).toHaveValue('my reply')
  fireEvent.click(view.getByRole('button', { name: 'Retry' }))
  await view.findByText('my reply')
  expect(view.emitWithAck.mock.calls[0][1].clientMessageId).toBeTruthy()
  expect(view.emitWithAck.mock.calls[1]).toEqual(view.emitWithAck.mock.calls[0])
  expect(box).toHaveValue('')
})

it('retains the separately authorized unlisted audience feed and its reply path', async () => {
  const view = mount(null, true)
  await view.findByText('private post')
  await view.findByText('private reply')
  expect(view.getByRole('textbox')).toBeEnabled()
})
