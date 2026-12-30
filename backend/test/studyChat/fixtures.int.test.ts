import { randomBytes, randomInt } from 'node:crypto'
import type { RowDataPacket } from 'mysql2/promise'
import { Runner } from '../../scripts/study-chat/run.js'
import { expect, it } from 'vitest'
import { verified } from '../../scripts/study-chat/target.js'
import { cleanRun, seedRun, seedRoots, rootIds, fixture, runCounts } from '../../scripts/study-chat/fixtures.js'

it('orders tied roots by numeric ID across different lengths', async () => {
  const id = randomBytes(6).toString('hex')
  const { private: channel, ids } = fixture(id)
  const suffix = randomInt(10000000, 100000000)
  const shorter = '9' + suffix
  const longer = '10' + suffix
  await seedRun(id)
  try {
    await verified(async db => {
      await db.execute(
        `INSERT INTO messenger_messages (message_id,channel_url,user_id,message,created_at)
         VALUES (?,?,?,?,UTC_TIMESTAMP()),(?,?,?,?,UTC_TIMESTAMP())`,
        [shorter, channel, ids[0], 'A', longer, channel, ids[0], 'B'])
    })
    expect(await rootIds(channel)).toEqual([longer, shorter])
  } finally {
    await cleanRun(id)
  }
})

it('cleans a failed run while preserving unrelated data', async () => {
  const control = process.env.STUDY_RUN_ID!
  const controlRows = () => verified(async db => {
    const [rows] = await db.execute<RowDataPacket[]>(
      'SELECT channel_url,name,custom_type,user_id,role,state FROM messenger_channels JOIN messenger_members USING (channel_url) WHERE channel_url=? ORDER BY user_id',
      [fixture(control).private])
    return rows
  })
  const original = await controlRows()
  expect(original).toHaveLength(2)
  const before = await runCounts(control)
  expect(before.users).toBe(3)
  const id = randomBytes(6).toString('hex')
  const channel = fixture(id).private
  async function scenario() {
    await seedRun(id)
    try {
      const ids = await seedRoots(channel, 65)
      expect(ids.length).toBe(65)
      expect(await rootIds(channel)).toEqual(ids)
      await verified(async db => {
        await db.execute('UPDATE messenger_messages SET is_deleted=1 WHERE message_id=?', [ids[0]])
        await db.execute('UPDATE messenger_messages SET parent_message_id=? WHERE message_id=?', [ids[2], ids[1]])
      })
      expect(await rootIds(channel)).toEqual(ids.slice(2))
      throw new Error('forced failure')
    } finally {
      await cleanRun(id)
    }
  }
  await expect(scenario()).rejects.toThrow('forced failure')
  expect(Object.values(await runCounts(id)).every(n => n === 0)).toBe(true)
  expect(await runCounts(control)).toEqual(before)
  expect(await rootIds(channel)).toEqual([])
  expect(await controlRows()).toEqual(original)
})

it('stops a stubborn descendant after its launcher exits before cleaning the failed run', async () => {
  const runner = new Runner()
  const id = randomBytes(6).toString('hex')
  await seedRun(id)
  let group = 0
  try {
    const stubborn = `
      process.on('SIGTERM', () => {})
      process.stdout.write('ready')
      setInterval(() => {}, 1000)
    `
    const launcher = `
      const child = require('node:child_process').spawn(process.execPath, ['-e', process.argv[1]], {
        stdio: ['ignore', 'pipe', 'ignore']
      })
      child.stdout.once('data', () => process.exit(1))
    `
    const service = runner.launch(process.execPath, ['-e', launcher, stubborn], {})
    group = service.child.pid!
    expect(await service.done).toBe(1)
    expect(process.kill(-group, 0)).toBe(true)
  } finally {
    await runner.finish(async () => {
      try {
        expect(group).toBeGreaterThan(0)
        expect(() => process.kill(-group, 0)).toThrow()
      } finally {
        await cleanRun(id)
      }
    })
  }
  expect(Object.values(await runCounts(id)).every(n => n === 0)).toBe(true)
})
