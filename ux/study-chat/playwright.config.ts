import { defineConfig } from '@playwright/test'

if (process.env.STUDY_CHAT_TEST !== '1' || !process.env.STUDY_RUN_ID || !process.env.STUDY_PASSWORDS)
  throw new Error('Use SC browser')

export default defineConfig({
  testDir: '.', workers: 1, retries: 0, timeout: 120000,
  outputDir: './test-results', reporter: 'list', preserveOutput: 'never',
  use: {
    browserName: 'chromium', serviceWorkers: 'block', trace: 'off', video: 'off', screenshot: 'off',
    launchOptions: {
      env: { PATH: process.env.PATH!, HOME: process.env.HOME! },
      args: ['--host-resolver-rules=MAP staging.study.test 127.0.0.1, MAP apex.study.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-background-networking']
    }
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
  ]
})
