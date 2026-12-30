import { expect, it } from 'vitest'
import { assertStudyTarget, checkPorts, ownsListener } from '../../scripts/study-chat/target.js'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'

const localEnv = {
  STUDY_CHAT_TEST: '1', MYSQL_HOST: '127.0.0.1', MYSQL_PORT: '3306',
  MYSQL_DB: 'bom_study_test', MYSQL_USER: 'fixture', MYSQL_PASSWORD: 'dummy'
}

it('accepts isolated settings', () => {
  assertStudyTarget(localEnv, localEnv.MYSQL_DB)
})

it('rejects a production connection despite a safe env', () => {
  expect(() => assertStudyTarget(localEnv, 'bom_prd')).toThrow()
})

it.each(['other', ''])('rejects a mismatched database %s', db => {
  expect(() => assertStudyTarget(localEnv, db)).toThrow()
})

it.each([
  ['STUDY_CHAT_TEST', ''], ['MYSQL_DB', 'bom_prd'], ['MYSQL_HOST', 'remote'],
  ['MYSQL_USER', 'root'], ['MYSQL_PASSWORD', ''], ['MYSQL_PORT', '0'],
  ['DATABASE_URL', 'override'], ['AWS_ACCESS_KEY_ID', 'key'], ['NODE_ENV', 'production'],
  ['SANDBOX', '0'], ['REACT_APP_API_URL', 'https://remote'], ['BASE_URL', 'http://localhost:3000'],
  ['MESSENGER_TEST_TOKEN', 'inherited'], ['MYSQL_WRITE_PASSWORD', 'secret']
])('rejects unsafe %s', (key, value) => {
  expect(() => assertStudyTarget({ ...localEnv, [key]: value }, localEnv.MYSQL_DB)).toThrow()
})

it('rejects duplicated or occupied ports', async () => {
  await expect(checkPorts([30123, 30123])).rejects.toThrow()
  const server = createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    await expect(checkPorts([(server.address() as AddressInfo).port])).rejects.toThrow()
  } finally {
    server.close()
  }
})

it('requires the launched PID to own the chosen loopback listener', async () => {
  const [port] = await checkPorts([0])
  const server = createServer()
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve))
  try {
    expect(ownsListener(process.pid, port!)).toBe(true)
    expect(ownsListener(process.ppid, port!)).toBe(false)
  } finally {
    server.close()
  }
})
