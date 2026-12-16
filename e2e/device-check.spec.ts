import fs from 'node:fs'
import path from 'node:path'
import { test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { ACCOUNTS, testState } from './helpers'

// Read-only sweep of the main pages on a small phone, a tablet and a desktop:
// sideways scrolling, content running off the screen, console errors and load
// time. Signs in as the Stripe test-mode accounts (scripts/stripe-test-mode) and
// only opens pages: nothing is booked, sent or saved. Results go to
// e2e/.device-check/results.json, phone screenshots to e2e/.device-check/devices/.
//   npx playwright test e2e/device-check.spec.ts
// Set BOOKING_ID to also check one booking's detail and message pages for both sides.

const VIEWPORTS = [
  { name: 'phone', width: 375, height: 667, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: 'tablet', width: 768, height: 1024, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: 'desktop', width: 1366, height: 900, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
] as const

const PUBLIC = ['/', '/faq', '/login', '/signup', '/forgot-password', '/terms', '/privacy', '/accessibility', '/waitlist']
const CUSTOMER = [
  '/dashboard',
  '/dashboard/bookings',
  '/dashboard/messages',
  '/dashboard/tidy-pros',
  '/dashboard/profile',
  '/dashboard/profile/addresses',
  '/dashboard/profile/payment-methods',
  '/dashboard/profile/pets',
  '/dashboard/profile/notifications',
  '/dashboard/profile/accessibility',
  '/book',
  '/book/schedule',
]
const PRO = [
  '/pro/dashboard',
  '/pro/bookings',
  '/pro/messages',
  '/pro/profile',
  '/pro/profile/edit',
  '/pro/profile/availability',
  '/pro/profile/services',
  '/pro/profile/services/pricing',
  '/pro/profile/travel-distance',
  '/pro/profile/payouts',
  '/pro/profile/portfolio',
  '/pro/profile/preview',
  '/pro/profile/notifications',
  '/pro/onboarding',
]

type Result = {
  role: string
  viewport: string
  path: string
  finalPath: string
  status: number | null
  loadMs: number
  overflowPx: number
  offenders: string[]
  errors: string[]
}

const outDir = path.resolve(__dirname, '.device-check')
const shotsDir = path.join(outDir, 'devices')
const results: Result[] = []

// Playwright's trace recording trips over this test's many short-lived pages.
test.use({ trace: 'off' })

async function signedInState(browser: Browser, who: 'customer' | 'pro'): Promise<string> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(who === 'customer' ? '/login' : '/login?role=pro')
  await page.getByLabel('Email').fill(ACCOUNTS[who])
  await page.getByLabel('Password', { exact: true }).fill(testState().uiPassword)
  await page.getByRole('button', { name: /sign in|log in/i }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 90_000 })
  const file = path.join(outDir, `state-${who}.json`)
  await context.storageState({ path: file })
  await context.close()
  return file
}

// How far the page scrolls sideways, and the outermost elements reaching past the
// right edge that aren't inside something meant to scroll sideways.
async function measure(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - vw)
    const clipped = (el: Element) => {
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        const s = getComputedStyle(n)
        if (['auto', 'scroll', 'hidden', 'clip'].includes(s.overflowX)) return true
      }
      return false
    }
    const describe = (el: Element) => {
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 6).join('.') : ''
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
      return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} [right=${Math.round(el.getBoundingClientRect().right)}] "${text}"`
    }
    const offenders: string[] = []
    const all = Array.from(document.body.querySelectorAll('*'))
    for (const el of all) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue
      const s = getComputedStyle(el)
      if (s.visibility === 'hidden' || s.position === 'fixed') continue
      if (clipped(el)) continue
      const parent = el.parentElement
      if (parent && parent !== document.body && parent.getBoundingClientRect().right > vw + 1 && !clipped(parent)) continue
      offenders.push(describe(el))
      if (offenders.length >= 4) break
    }
    return { overflowPx, offenders }
  })
}

async function visit(context: BrowserContext, role: string, viewport: string, target: string) {
  const page = await context.newPage()
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`))
  const started = Date.now()
  let status: number | null = null
  try {
    const res = await page.goto(target, { waitUntil: 'load', timeout: 90_000 })
    status = res?.status() ?? null
  } catch (e) {
    errors.push(`navigation: ${(e as Error).message.slice(0, 200)}`)
  }
  const loadMs = Date.now() - started
  await page.waitForTimeout(1500)
  const { overflowPx, offenders } = await measure(page).catch(() => ({ overflowPx: -1, offenders: [] as string[] }))
  const finalPath = new URL(page.url()).pathname
  if (viewport === 'phone') {
    const name = `${role}${target.replace(/[^a-z0-9]+/gi, '_')}`.replace(/_+$/, '')
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage: true }).catch(() => {})
  }
  results.push({ role, viewport, path: target, finalPath, status, loadMs, overflowPx, offenders, errors })
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2))
  return page
}

// The first booking and message thread links on a list page, so their detail pages are checked too.
async function detailLinks(page: Page, prefix: string): Promise<string[]> {
  const hrefs = await page.locator(`a[href^="${prefix}"]`).evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))
  return [...new Set(hrefs.filter((h) => h.split('/').length > prefix.split('/').length && !h.includes('?')))].slice(0, 2)
}

test('main pages on phone, tablet and desktop', async ({ browser }) => {
  test.setTimeout(60 * 60 * 1000)
  fs.mkdirSync(shotsDir, { recursive: true })
  const states = { customer: await signedInState(browser, 'customer'), pro: await signedInState(browser, 'pro') }

  for (const vp of VIEWPORTS) {
    const viewportOptions = {
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      deviceScaleFactor: vp.deviceScaleFactor,
    }
    const roles = [
      { role: 'public', pages: PUBLIC, storageState: undefined },
      { role: 'customer', pages: CUSTOMER, storageState: states.customer },
      { role: 'pro', pages: PRO, storageState: states.pro },
    ]
    for (const { role, pages, storageState } of roles) {
      const context = await browser.newContext({ ...viewportOptions, storageState })
      const extra: string[] = []
      for (const target of pages) {
        const page = await visit(context, role, vp.name, target)
        if (target === '/dashboard/bookings' || target === '/dashboard/messages' || target === '/pro/bookings' || target === '/pro/messages') {
          extra.push(...(await detailLinks(page, target)))
        }
        await page.close()
      }
      // BOOKING_ID: a test booking's own pages, for when the lists don't link to one.
      const booking = process.env.BOOKING_ID
      if (booking && role === 'customer') extra.push(`/dashboard/bookings/${booking}`, `/dashboard/messages/${booking}`)
      if (booking && role === 'pro') extra.push(`/pro/bookings/${booking}`, `/pro/messages/${booking}`)
      for (const target of new Set(extra)) await (await visit(context, role, vp.name, target)).close()
      await context.close()
    }
  }

  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2))
})
