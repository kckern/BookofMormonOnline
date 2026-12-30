import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { assertStudyTarget, checkPorts, credentials, host, localOrigin, ownsListener, verified } from './target.js'
import { cleanRun, secrets, seedRun } from './fixtures.js'

const [mode, ...filters] = process.argv.slice(2)
const id = randomBytes(6).toString('hex')
const base = {
  PATH: process.env.PATH, HOME: process.env.HOME, DOTENV_CONFIG_PATH: '/dev/null',
  NODE_OPTIONS: '--dns-result-order=ipv4first --import=' + resolve('backend/scripts/study-chat/target.ts'),
  STUDY_LOCAL_ONLY: '1', AWS_EC2_METADATA_DISABLED: 'true', AWS_CONFIG_FILE: '/dev/null',
  AWS_SHARED_CREDENTIALS_FILE: '/dev/null', npm_config_offline: 'true'
}
const server = {
  ...base, ...credentials(), NODE_ENV: 'test', MAIL_PROVIDER: 'console', S3_BUCKET: 'study-dummy',
  STUDY_NOTIFICATIONS_ENABLED: 'false', BOT_SCHEDULER_ENABLED: 'false', MAIL_SENDING_ENABLED: 'false',
  STUDY_RUN_ID: id, BIND_HOST: host
}

export class Runner {
  private groups = new Set<number>()
  private resolveInterrupt!: () => void
  private interrupt = new Promise<null>(resolve => { this.resolveInterrupt = () => resolve(null) })
  interrupted = false

  cancel() {
    this.interrupted = true
    this.resolveInterrupt()
  }

  launch(cmd: string, args: string[], env: NodeJS.ProcessEnv, cwd = '.') {
    if (this.interrupted) throw new Error('Interrupted')
    const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    if (child.pid) this.groups.add(child.pid)
    for (const input of [child.stdout, child.stderr]) {
      createInterface({ input }).on('line', line => {
        const safe = line.trim().match(/^(?:Tests|Test Files)\s+\d+ (?:failed|passed|skipped)[\d\s()|a-z]*$|^\d+ (?:passed|failed)\b|^(?:✓|❯|FAIL) test\/[\w./-]+\.ts|^STUDY_STAGE [a-z-]+$/)
        if (safe) console.log(safe[0])
        const spec = line.match(/^\s*\d+\) \[(desktop|mobile)\] › (?:ux\/study-chat\/)?([a-z]+)\.spec\.ts:\d+:\d+/)
        if (spec) console.log('STUDY_FAILURE', spec[1], spec[2])
        const frame = line.match(/\/ux\/study-chat\/([a-z]+(?:\.spec)?\.ts:\d+:\d+)\)?$/)
        if (frame) console.log('STUDY_LOCATION', frame[1])
        const failed = line.match(/test\/[\w./-]+\.test\.ts:\d+:\d+|\bER_[A-Z_]+\b|\bERR_[A-Z_]+\b|\b(?:Type|Syntax|Reference|Assertion)Error\b/)
        if (failed) console.log(failed[0])
      })
    }
    const exited = new Promise<number | null>(resolve => {
      child.once('error', () => resolve(1))
      child.once('exit', code => {
        this.signalGroups(0)
        resolve(code)
      })
    })
    return { child, done: Promise.race([exited, this.interrupt]) }
  }

  private signalGroups(signal: NodeJS.Signals | 0) {
    for (const pid of this.groups) {
      try {
        process.kill(-pid, signal)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') this.groups.delete(pid)
      }
    }
  }

  async finish(cleanup: () => Promise<void>) {
    try {
      for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
        this.signalGroups(signal)
        for (let i = 0; this.groups.size && i < 60; i++) {
          await sleep(50)
          this.signalGroups(0)
        }
        if (!this.groups.size) return
      }
      throw new Error('Study process group still alive')
    } finally {
      await cleanup()
    }
  }
}

const runner = new Runner()

async function ready(service: ReturnType<Runner['launch']>, url: string) {
  const port = Number(new URL(url).port)
  const child = service.child
  for (let i = 0; i < 150 && !runner.interrupted && child.exitCode === null && !child.signalCode; i++) {
    if (ownsListener(child.pid, port)) {
      try {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(800) })
        await response.body?.cancel()
        if (response.ok && ownsListener(child.pid, port)) return
      } catch {}
    }
    await sleep(200)
  }
  throw new Error('Service failed to start')
}

async function browser(api: number, web: number, nextFixture: () => Promise<string>) {
  const origin = await localOrigin(host, web)
  await localOrigin('localhost', api)
  const backend = runner.launch(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    ...server, SANDBOX: '0', PORT: String(api), APP_BASE_URL: origin, SOCKET_CORS_ORIGIN: origin
  }, 'backend')
  await ready(backend, 'http://' + host + ':' + api + '/health')
  const vite = runner.launch('node_modules/.bin/vite', ['--host', host, '--strictPort'], {
    ...base, PORT: String(web), REACT_APP_LOCAL_BACKEND: 'true',
    REACT_APP_LOCAL_BACKEND_PORT: String(api), REACT_APP_API_URL: origin
  }, 'frontend/webapp')
  await ready(vite, origin)
  if (!ownsListener(backend.child.pid, api) || !ownsListener(vite.child.pid, web))
    throw new Error('Lost study listener')
  const specs = !filters.length || filters[0] === 'all'
    ? readdirSync('ux/study-chat').filter(file => file.endsWith('.spec.ts')).sort()
    : filters
  if (!specs.length) throw new Error('No browser scenarios')
  let failed = false
  for (const [index, spec] of specs.entries()) {
    const runId = index ? await nextFixture() : id
    if (!ownsListener(backend.child.pid, api) || !ownsListener(vite.child.pid, web))
      throw new Error('Lost study listener')
    if (/^[a-z]+\.spec\.ts$/.test(spec)) console.log('STUDY_SPEC', spec)
    const suite = runner.launch('ux/node_modules/.bin/playwright', ['test', '--config', 'ux/study-chat/playwright.config.ts', spec],
      { ...base, ...credentials(), STUDY_WEB_PORT: String(web), STUDY_RUN_ID: runId,
        STUDY_PASSWORDS: JSON.stringify(secrets(runId).passwords) }) // pragma: allowlist secret
    const result = await Promise.race([suite.done, backend.done.then(() => null), vite.done.then(() => null)])
    if (result === null || runner.interrupted) return 1
    if (result !== 0) failed = true
  }
  return failed ? 1 : 0
}

function suites() {
  const paths = readdirSync('backend/test', { recursive: true, encoding: 'utf8' })
    .filter(p => p.endsWith('.test.ts') && p.endsWith('.int.test.ts') === (mode === 'int'))
    .map(p => 'test/' + p)
  const selected = new Set<string>()
  for (const filter of filters.length ? filters : ['test/']) {
    const matches = paths.filter(p => p.includes(filter))
    if (!matches.length) throw new Error('No tests matched')
    for (const file of matches) selected.add(file)
  }
  const groups = new Map<string, string[]>()
  for (const path of selected) {
    const sandbox = mode === 'int' || path === 'test/messaging/community-graphql-auth.test.ts' ? '0' : '1'
    const group = groups.get(sandbox) ?? []
    group.push(path)
    groups.set(sandbox, group)
  }
  return groups
}

async function run() {
  assertStudyTarget(process.env, process.env.MYSQL_DB!)
  if (!['browser', 'unit', 'int'].includes(mode!) || filters.some(f => !/^[\w][\w./-]*$/.test(f) || f.includes('..')))
    throw new Error('Invalid arguments')
  for (const dir of ['backend', 'frontend/webapp']) {
    if (readdirSync(dir).some(name => /^\.env($|\.(local|development|test)($|\.local$))/.test(name)))
      throw new Error('Remove local dotenv files')
  }
  const groups = mode === 'browser' ? null : suites()
  await verified(async () => {})
  await seedRun(id)
  let active: string | undefined = id
  const nextFixture = async () => {
    if (active) await cleanRun(active)
    active = undefined
    const fresh = randomBytes(6).toString('hex')
    await seedRun(fresh)
    active = fresh
    return fresh
  }
  try {
    if (!groups) {
      const ports = await checkPorts([0, 0])
      if (await browser(ports[0]!, ports[1]!, nextFixture) !== 0) process.exitCode = 1
    } else {
      for (const [SANDBOX, paths] of groups) {
        console.log('SANDBOX=' + SANDBOX)
        const socket = mode === 'int' && paths.includes('test/messaging/presence.int.test.ts')
          ? process.env.STUDY_REDIS_SOCKET : undefined
        const result = await runner.launch('npm', ['--prefix', 'backend', 'run', 'test:' + mode, '--', ...paths],
          { ...server, SANDBOX, STUDY_REDIS_SOCKET: socket, MESSENGER_TEST_TOKEN: secrets(id).token }).done
        if (result !== 0) process.exitCode = 1
      }
    }
  } finally {
    await runner.finish(async () => {
      if (active) await cleanRun(active)
    })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => runner.cancel())
  run().catch(error => {
    console.error('Study run stopped', /^E[A-Z_]+$/.test(error.code) ? error.code : error.name)
    process.exitCode = 1
  })
}
