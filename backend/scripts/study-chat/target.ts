import { createServer, Socket, type AddressInfo } from 'node:net'
import { lookup } from 'node:dns/promises'
import { readdirSync, readFileSync, readlinkSync } from 'node:fs'
import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise'

export const host = '127.0.0.1'

if (process.env.STUDY_LOCAL_ONLY === '1') {
  const connect = Socket.prototype.connect
  Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0]
    const address = typeof first === 'object' ? first.host : typeof args[1] === 'string' ? args[1] : undefined
    if (address && ![host, 'localhost', '::1'].includes(address)) throw new Error('Nonlocal connection blocked')
    return Reflect.apply(connect, this, args)
  } as typeof connect
}
const database = 'bom_study_test'
const forbidden = /^(MYSQL_WRITE_|AWS_|REACT_APP_|VITE_|MAIL_|REDIS_|S3_|BOT_|OPENAI_|PROD|ALLOW_PROD|DOTENV_|MESSENGER_|STUDY_CHAT_(?!TEST$)|STUDY_RUN_|STUDY_LOCAL_|STUDY_PASSWORDS|NODE_OPTIONS|DATABASE_|BASE_ORIGIN)|(_PROD|_PRODUCTION|_ORIGIN|_URL|_PORT)$/

export function assertStudyTarget(env: NodeJS.ProcessEnv, actualDb: string): void {
  if (env.STUDY_CHAT_TEST !== '1' || env.MYSQL_HOST !== host ||
      env.MYSQL_DB !== database || actualDb !== database ||
      !env.MYSQL_USER || /^root$/i.test(env.MYSQL_USER) || !env.MYSQL_PASSWORD ||
      !/^\d{1,5}$/.test(env.MYSQL_PORT ?? '') || Number(env.MYSQL_PORT) < 1 || Number(env.MYSQL_PORT) > 65535 ||
      env.NODE_ENV === 'production' || env.SANDBOX || env.PORT || env.BIND_HOST ||
      Object.keys(env).some(k => k !== 'MYSQL_PORT' && forbidden.test(k) && env[k])) {
    throw new Error('Unsafe study target or inherited override')
  }
}

export function credentials(e = process.env): NodeJS.ProcessEnv {
  const { STUDY_CHAT_TEST, MYSQL_HOST, MYSQL_PORT, MYSQL_DB, MYSQL_USER, MYSQL_PASSWORD } = e
  return { STUDY_CHAT_TEST, MYSQL_HOST, MYSQL_PORT, MYSQL_DB, MYSQL_USER, MYSQL_PASSWORD }
}

export async function verified<T>(work: (db: Connection) => Promise<T>): Promise<T> {
  const e = credentials()
  assertStudyTarget(e, e.MYSQL_DB!)
  const db = await mysql.createConnection({
    host, port: Number(e.MYSQL_PORT), user: e.MYSQL_USER, password: e.MYSQL_PASSWORD, // pragma: allowlist secret
    database, timezone: 'Z', connectTimeout: 3000
  })
  try {
    const [rows] = await db.query<RowDataPacket[]>('SELECT DATABASE() AS db')
    assertStudyTarget(e, rows[0]?.db)
    const [grants] = await db.query<RowDataPacket[]>('SHOW GRANTS')
    const scoped = /^GRANT (?:SELECT|INSERT|UPDATE|DELETE)(?:, (?:SELECT|INSERT|UPDATE|DELETE))* ON `bom_study_test`\.\* TO /
    for (const row of grants) {
      const grant = String(Object.values(row)[0])
      if ((!grant.startsWith('GRANT USAGE ON *.* TO ') && !scoped.test(grant)) || grant.includes('WITH GRANT OPTION'))
        throw new Error('Unscoped fixture account')
    }
    const [marker] = await db.query<RowDataPacket[]>("SELECT purpose FROM study_chat_test_marker WHERE purpose='isolated'")
    if (marker[0]?.purpose !== 'isolated') throw new Error('Missing isolation marker')
    return await work(db)
  } finally {
    await db.end()
  }
}

export async function checkPorts(ports: number[]): Promise<number[]> {
  const servers = []
  try {
    for (const port of ports) {
      const server = createServer()
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(port, host, resolve)
      })
      servers.push(server)
    }
    return servers.map(s => (s.address() as AddressInfo).port)
  } finally {
    for (const server of servers) server.close()
  }
}

export function ownsListener(pid: number | undefined, port: number): boolean {
  if (!pid) return false
  const address = '0100007F:' + port.toString(16).toUpperCase().padStart(4, '0')
  const listeners = readFileSync('/proc/net/tcp', 'utf8').split('\n')
    .map(line => line.trim().split(/\s+/))
    .filter(fields => fields[1] === address && fields[3] === '0A')
  if (listeners.length !== 1) return false
  const directory = '/proc/' + pid + '/fd'
  try {
    return readdirSync(directory).some(fd => {
      try { return readlinkSync(directory + '/' + fd) === 'socket:[' + listeners[0]![9] + ']' }
      catch { return false }
    })
  } catch {
    return false
  }
}

export async function localOrigin(name: string, port: number) {
  if (![host, 'localhost', 'staging.study.test', 'apex.study.test'].includes(name) ||
      !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Unsafe browser origin')
  const addresses = await lookup(name, { all: true })
  if (!addresses.length || addresses.some(a => a.address !== host && a.address !== '::1'))
    throw new Error('Nonlocal resolution')
  return 'http://' + name + ':' + port
}
