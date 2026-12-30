import { expect, it, vi } from 'vitest'
import type { AppContext } from '../../src/graphql/context.js'
import { messengerResolvers } from '../../src/graphql/resolvers/messenger.js'

const invite = messengerResolvers.Mutation!.messengerInviteMembers as (
  root: object, args: {channelUrl: string, userIds: string[]}, ctx: AppContext
) => Promise<boolean>

it.each(['disabled', 'unavailable'])('blocks delegated invitations when policy is %s', async mode => {
  const insertInto = vi.fn()
  const readPolicy = vi.fn(() => {
    if (mode === 'unavailable') throw new Error('Policy read failed')
    return { enabled: 0, membership_policy: 'request' }
  })
  const db = {
    insertInto,
    selectFrom(table: string) {
      return {
        select() { return this },
        selectAll() { return this },
        where() { return this },
        async executeTakeFirst() {
          if (table === 'messenger_members') return { state: 'joined', role: 'member' }
          if (table === 'messenger_channels') return {
            custom_type: 'private', metadata: JSON.stringify({ membersCanInvite: true })
          }
          if (table === 'messenger_channel_policy') return readPolicy()
          throw new Error('Unexpected table')
        }
      }
    }
  }
  const ctx = { db, auth: { userId: 'reader' } } as unknown as AppContext
  expect(await invite({}, { channelUrl: 'room', userIds: ['guest'] }, ctx)).toBe(false)
  expect(readPolicy).toHaveBeenCalledOnce()
  expect(insertInto).not.toHaveBeenCalled()
})
