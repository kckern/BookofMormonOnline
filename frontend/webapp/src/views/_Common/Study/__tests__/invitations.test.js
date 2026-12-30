import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import InviteLinkModal from '../../AppModal/Components/InviteLink'
import Invitation from '../../../User/Invitation'
import api from 'src/models/BoMOnlineAPI'

const messenger = { userId: 'me', inviteMembers: vi.fn(), selectJoinedGroup: vi.fn() }
vi.mock('src/contexts/AppControllerContext', () => ({ useAppController: () => ({ states: { user: { user: 'me', token: 'local' } } }) }))
vi.mock('src/contexts/MessengerContext', () => ({ useMessenger: () => messenger }))
vi.mock('src/models/routeParams', () => ({ useLegacyParams: () => ({ hash: 'share' }) }))
vi.mock('src/models/BoMOnlineAPI', () => ({ default: vi.fn() }))
vi.mock('../StudyGroupSelect', () => ({ generateGroupHash: vi.fn() }))
vi.mock('../../../User/SignIn', () => ({ default: () => null }))
vi.mock('../../../User/SignUp.js', () => ({ SignUp: () => null }))
vi.mock('../../../User/SocialSignIn', () => ({ default: () => null }))

it('issues a private invitation to the exact profile user before presenting the link', async () => {
  const group = { customType: 'private', myRole: 'operator', url: 'private', getMetaData: async () => ({ hash: 'share' }) }
  const view = render(<MemoryRouter><InviteLinkModal /></MemoryRouter>)
  await act(async () => fireEvent(window, Object.assign(new Event('showInviteLink'), { studyGroup: group })))
  const field = view.getByRole('textbox', { name: /profile/i })
  const send = view.getByRole('button', { name: /send invitation/i })
  expect(view.container.querySelector('code')).toBeNull()
  fireEvent.change(field, { target: { value: 'invalid' } })
  fireEvent.click(send)
  expect(messenger.inviteMembers).not.toHaveBeenCalled()
  const id = 'a'.repeat(32)
  messenger.inviteMembers.mockResolvedValueOnce({ messengerInviteMembers: false })
    .mockResolvedValueOnce({ messengerInviteMembers: true })
  fireEvent.change(field, { target: { value: window.location.origin + '/home/profile/' + id } })
  await act(async () => fireEvent.click(send))
  expect(messenger.inviteMembers).toHaveBeenCalledWith(group, [id])
  expect(view.container.querySelector('code')).toBeNull()
  await act(async () => fireEvent.click(send))
  expect(view.container.querySelector('code')?.textContent).toContain('/invite/share')
})

it('requests public membership without selecting or immediately joining the group', async () => {
  api.mockResolvedValueOnce({ loadGroupsFromHash: { share: { channel_url: 'public', custom_type: 'public', name: 'Shared' } } })
    .mockResolvedValueOnce({ requestToJoinGroup: { isSuccess: true } })
  const view = render(<MemoryRouter><Invitation /></MemoryRouter>)
  await view.findByText('Shared')
  fireEvent.click(view.container.querySelector('.accept_decline button'))
  await waitFor(() => expect(api).toHaveBeenCalledWith(
    { requestToJoinGroup: { url: 'public', userToken: 'local' } }, { useCache: false }
  ))
  expect(messenger.selectJoinedGroup).not.toHaveBeenCalled()
})

it('requires invitation authority and rejects a profile link from an unrelated site', async () => {
  const group = { customType: 'private', myRole: 'member', url: 'private', getMetaData: vi.fn().mockResolvedValue({ hash: 'share' }) }
  const view = render(<MemoryRouter><InviteLinkModal /></MemoryRouter>)
  const open = studyGroup => act(async () => fireEvent(window, Object.assign(new Event('showInviteLink'), { studyGroup })))
  await open(group)
  expect(group.getMetaData).not.toHaveBeenCalled()
  expect(view.queryByRole('textbox')).toBeNull()
  expect(view.container.querySelector('code')).toBeNull()
  await open({ ...group, metadata: { membersCanInvite: true } })
  const input = view.getByRole('textbox', { name: /profile/i })
  const submit = view.getByRole('button', { name: /send invitation/i })
  const id = 'b'.repeat(32)
  fireEvent.change(input, { target: { value: 'https://example.invalid/home/profile/' + id } })
  expect(submit.disabled).toBe(true)
  fireEvent.change(input, { target: { value: id } })
  expect(submit.disabled).toBe(false)
  messenger.inviteMembers.mockRejectedValueOnce(new Error('offline'))
  await act(async () => fireEvent.click(submit))
  expect(view.getByRole('alert').textContent).toContain('try again')
  expect(submit.disabled).toBe(false)
  expect(view.container.querySelector('code')).toBeNull()
})
