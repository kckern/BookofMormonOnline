import type { Page } from '@playwright/test'
import { test, expect, loseNextMessageAck } from './readers'
import { fixture, rootIds } from '../../backend/scripts/study-chat/fixtures'

const f = fixture()
const stage = (step: string) => console.log('STUDY_STAGE ' + step)
const row = (page: Page, text: string) => page.locator('.StudyGroupChat .messageContainer').filter({ hasText: text })
const enter = async (page: Page, selector: string, text: string) => {
  const input = page.locator(selector)
  await input.fill(text, { timeout: 8000 })
  await input.press('Enter')
  await expect(input).toHaveValue('')
}

async function visit(page: Page, path: string) {
  await page.evaluate(path => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

test('both readers share a verse, mention, reaction and threaded reply', async ({ readers }, info) => {
  const { operator, member, outsider } = readers
  const pages = [operator, member]
  const group = info.project.name === 'desktop' ? f.open : f.public
  const root = 'Discuss ' + info.project.name
  const reply = 'Reading together ' + info.project.name
  const verse = 'Passage note ' + info.project.name
  let reloading = false
  const errors: Error[] = []
  for (const page of [...pages, outsider]) {
    page.on('pageerror', error => {
      if (reloading && error.stack?.includes('/@vite/client') && error.message === 'WebSocket closed without opened.') return
      stage(error.stack?.includes('/@vite/client') ? 'vite-outside-reload' : 'app-error')
      errors.push(error)
    })
    await expect.poll(() => page.evaluate(() => (window as any).__messengerSocket?.connected)).toBe(true)
  }
  const open = async (page: Page, url: string) => {
    await visit(page, '/group/' + url)
    await expect(page.locator('.StudyGroupHeader .GroupName:visible, .MobileChatHeaderTitle:visible')).toHaveText(url, { timeout: 12000 })
    await expect(page.locator('#inputGroupChat')).toBeVisible()
  }
  stage(info.project.name)
  const marker = 'Second group ' + info.project.name
  const seeded = await operator.evaluate(async ({ channelUrl, message }) => {
    const result = await (window as any).__messengerSocket.timeout(4000).emitWithAck('send_message', { channelUrl, message, customType: 'comment' })
    return result.success
  }, { channelUrl: f.private, message: marker })
  expect(seeded).toBe(true)
  const visibleToOutsider = await outsider.evaluate(async url => {
    const response = await fetch('/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('token') },
      body: JSON.stringify({ query: `query { messengerMessages(channelUrl:"${url}") { message } }` })
    })
    const result = await response.json()
    if (!response.ok || result.errors) throw Error('Private history query failed')
    return result.data
  }, f.private)
  expect(visibleToOutsider).toEqual({})
  await Promise.all(pages.map(page => open(page, group)))
  const before = await rootIds(group)
  stage('passage')
  await visit(operator, '/lehites/1')
  const header = operator.locator('.scripture .refheader').first()
  await expect(header).toBeVisible({ timeout: 10000 })
  if (await header.getAttribute('aria-expanded') !== 'true') await header.click({ timeout: 5000 })
  stage('verse')
  await enter(operator, '.scripture textarea.commentInput:visible >> nth=0', verse)
  await expect(row(member, verse)).toHaveCount(1)
  await open(operator, group)
  const checkVerse = async (page: Page) => {
    await expect(row(page, verse)).toHaveCount(1)
    await expect(row(page, verse).locator('a:has(.textInFeed)')).toHaveAttribute('href', '/lehites/1')
  }
  stage('link')
  for (const page of pages) await checkVerse(page)
  stage('follow')
  await row(member, verse).locator('a:has(.textInFeed)').click({ timeout: 5000 })
  await expect(member).toHaveURL(/\/lehites\/1$/)
  const passage = member.locator('.scripture[textid="lehites/1"]')
  await expect(passage.locator('.refheader')).toBeVisible()
  stage('note')
  await expect(passage.locator('.commentcontent').filter({ hasText: verse })).toHaveCount(1)
  await open(member, group)
  stage('root')
  await enter(operator, '#inputGroupChat', root)
  for (const page of pages) {
    await expect(row(page, root)).toHaveCount(1)
    await expect(row(page, root).locator('.replyBubble')).toBeVisible()
  }
  stage('like')
  await row(member, root).locator('.likeCount').click({ timeout: 5000 })
  for (const page of pages) await expect(row(page, root).locator('.likeCount')).toHaveText('👍 1')
  stage('thread')
  for (const page of pages) await row(page, root).locator('.timeStamp a').click({ timeout: 5000 })
  await loseNextMessageAck(member)
  const draft = reply + ' @' + f.users[0]
  const box = member.locator('.threadCommentInput textarea')
  await box.fill(draft, { timeout: 8000 })
  await box.press('Enter')
  const retry = member.locator('.threadCommentInput').getByRole('button', { name: /retry/i })
  await expect(retry).toBeVisible()
  await expect(box).toHaveValue(draft)
  await expect(row(member, root).locator('.messageResponses')).toHaveAttribute('data-reply-count', '1')
  await retry.click()
  await expect(box).toHaveValue('')
  const checkThread = async (page: Page) => {
    const thread = page.locator('.thread .messageContainer')
    await expect(thread.filter({ hasText: root })).toHaveCount(1, { timeout: 12000 })
    await expect(thread.filter({ hasText: root }).locator('.likeCount')).toHaveText('👍 1')
    const response = thread.filter({ hasText: reply })
    await expect(response).toHaveCount(1)
    await expect(response.locator('a.tagUser')).toHaveText(f.users[0])
    await expect(row(page, reply)).toHaveCount(0)
    await expect(row(page, root).locator('.messageResponses')).toHaveAttribute('data-reply-count', '1')
  }
  stage('reply')
  for (const page of pages) await checkThread(page)
  expect(errors).toHaveLength(0)
  stage('reload')
  reloading = true
  for (const page of pages) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await checkThread(page)
    await checkVerse(page)
    await expect(row(page, root)).toHaveCount(1)
  }
  reloading = false
  expect(await rootIds(group)).toHaveLength(before.length + 2)
  stage('switch')
  for (const page of pages) {
    stage('opening')
    await open(page, f.private)
    stage('marker')
    await expect(row(page, marker)).toHaveCount(1)
    stage('closed')
    await expect(page.locator('.thread')).toHaveCount(0)
    for (const text of [root, reply, verse]) await expect(row(page, text)).toHaveCount(0)
  }
  stage('complete')
  expect(errors).toHaveLength(0)
})
