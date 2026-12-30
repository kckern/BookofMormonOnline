import { randomBytes } from 'node:crypto'
import type { Connection, RowDataPacket } from 'mysql2/promise'
import { md5 } from '../../src/auth/identity.js'
import { hashPassword } from '../../src/auth/password.js'
import { verified } from './target.js'

export const roles = ['operator', 'member', 'outsider'] as const
const types = ['private', 'public', 'open', 'solo'] as const
const runs = new Map<string, { passwords: string[], token: string }>()

export function fixture(id = process.env.STUDY_RUN_ID!) {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('Invalid fixture id')
  const users = roles.map(role => 'sc' + id + role)
  const prefix = 'study-' + id + '-'
  return {
    users, ids: users.map(md5), passage: prefix + 'verse', bot: md5(prefix + 'bot'),
    unjoined: ['open', 'public', 'private'].map(type => prefix + 'join-' + type),
    private: prefix + 'private', public: prefix + 'public', open: prefix + 'open', solo: prefix + 'solo'
  }
}

export function secrets(id: string) {
  const entry = runs.get(id)
  if (!entry) throw new Error('Missing run credentials')
  return entry
}

async function transaction<T>(work: (db: Connection) => Promise<T>) {
  return verified(async db => {
    await db.beginTransaction()
    try {
      const result = await work(db)
      await db.commit()
      return result
    } catch (error) {
      await db.rollback()
      throw error
    }
  })
}

export async function seedRun(id: string): Promise<void> {
  const f = fixture(id)
  const passwords = roles.map(() => randomBytes(16).toString('hex')) // pragma: allowlist secret
  const token = randomBytes(32).toString('hex')
  const hashes = await Promise.all(passwords.map(hashPassword))
  await transaction(async db => {
    for (const [i, user] of f.users.entries()) {
      await db.query("INSERT INTO bom_user (user,pass,email,name,lang,created_at) VALUES (?,?,?,?,'en',UTC_TIMESTAMP())",
        [user, hashes[i], user + '@example.invalid', user])
      await db.query("INSERT INTO messenger_users (user_id,bom_user_id,nickname,is_bot,profile_url) VALUES (?,?,?,0,'/fixture-avatar.png')",
        [f.ids[i], user, user])
    }
    await db.query('INSERT INTO bom_user_token (token,user) VALUES (?,?)', [token, f.users[0]])
    await db.query('INSERT INTO bom_text (guid,content,link,min_verse_id) VALUES (?,?,1,1)',
      [f.passage, 'A synthetic passage for reading together.'])
    await db.query("INSERT INTO messenger_users (user_id,nickname,is_bot) VALUES (?,'Fixture bot',1)", [f.bot])
    await db.query("INSERT INTO bom_bot (bot_id,display_name,bot_class,enabled,lang) VALUES (?,'Fixture bot','study',1,'en')", [f.bot])
    for (const [i, url] of f.unjoined.entries()) {
      await db.query("INSERT INTO messenger_channels (channel_url,name,custom_type,lang) VALUES (?,?,?,'en')",
        [url, url, ['open', 'public', 'private'][i]])
      await db.query("INSERT INTO messenger_members (user_id,channel_url,role,state) VALUES (?,?,'operator','joined')",
        [f.ids[1], url])
    }
    await db.query('INSERT INTO bom_shortlinks (hash,string) VALUES (?,?)', [id, f.unjoined[2]])
    await db.query('INSERT INTO bom_shortlinks (hash,string) VALUES (?,?)', ['o' + id, f.unjoined[0]])
    for (const type of types) {
      await db.query("INSERT INTO messenger_channels (channel_url,name,custom_type,lang) VALUES (?,?,?,'en')",
        [f[type], f[type], type])
      await db.query("INSERT INTO messenger_members (user_id,channel_url,role,state) VALUES (?,?,'operator','joined')",
        [f.ids[0], f[type]])
      if (type !== 'solo') {
        await db.query("INSERT INTO messenger_members (user_id,channel_url,role,state) VALUES (?,?,'member','joined')",
          [f.ids[1], f[type]])
      }
    }
  })
  runs.set(id, { passwords, token })
}

export async function signedIn(user: string, token: string) {
  return verified(async db => {
    const [rows] = await db.execute<RowDataPacket[]>('SELECT user FROM bom_user_token WHERE token=?', [token])
    return rows.length === 1 && rows[0]?.user === user
  })
}

function ownedRows(id: string) {
  const f = fixture(id)
  const channels = [...types.map(t => f[t]), ...f.unjoined]
  return [
    ['messenger_messages', 'channel_url', channels],
    ['messenger_members', 'channel_url', channels],
    ['messenger_channels', 'channel_url', channels],
    ['bom_bot', 'bot_id', [f.bot]],
    ['messenger_users', 'user_id', [...f.ids, f.bot]],
    ['bom_shortlinks', 'string', channels],
    ['bom_notification', 'user_id', [...f.ids, ...f.users]],
    ['bom_log', 'user', f.users],
    ['bom_user_meta', 'user', f.users],
    ['bom_user_token', 'user', f.users],
    ['bom_user', 'user', f.users],
    ['bom_text', 'guid', [f.passage]]
  ] as const
}

export async function runCounts(id: string) {
  return verified(async db => {
    const counts: Record<string, number> = {}
    for (const [table, column, values] of ownedRows(id)) {
      const [rows] = await db.query<RowDataPacket[]>('SELECT COUNT(*) n FROM ?? WHERE ?? IN (?)', [table, column, values])
      counts[table] = Number(rows[0]!.n)
    }
    return { ...counts, users: counts.bom_user }
  })
}

export async function cleanRun(id: string): Promise<void> {
  if (!runs.has(id)) throw new Error('Unowned run')
  await transaction(async db => {
    for (const [table, column, values] of ownedRows(id)) {
      await db.query('DELETE FROM ?? WHERE ?? IN (?)', [table, column, values])
    }
  })
  runs.delete(id)
}

export async function seedRoots(channelUrl: string, count: number): Promise<string[]> {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Invalid root count')
  const owner = [...runs.keys(), process.env.STUDY_RUN_ID].find(id =>
    id && types.some(t => fixture(id)[t] === channelUrl))
  if (!owner) throw new Error('Unowned channel')
  const user = fixture(owner).ids[0]
  const batch = randomBytes(4).toString('hex').slice(0, 7)
  if (count >= 36 ** 4) throw new Error('Too many roots')
  const rows = Array.from({ length: count }, (_, i) =>
    [batch + (count - i).toString(36).padStart(4, '0'), channelUrl, user, 'Study root ' + (i + 1)])
  return transaction(async db => {
    await db.query('INSERT INTO messenger_messages (message_id,channel_url,user_id,message) VALUES ?', [rows])
    return rows.map(row => row[0]!)
  })
}

export async function rootIds(channelUrl: string): Promise<string[]> {
  return verified(async db => {
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT message_id FROM messenger_messages
       WHERE channel_url=? AND is_deleted=0 AND parent_message_id IS NULL
       ORDER BY created_at DESC, LPAD(message_id, 11, '0') DESC`,
      [channelUrl])
    return rows.map(row => String(row.message_id))
  })
}
