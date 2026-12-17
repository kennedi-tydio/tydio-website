import { test, expect } from '@playwright/test'
import { continueStep, wizardToTasks } from './booking'
import { db, resetCustomerDraft } from './db'
import { shot, signIn, testState } from './helpers'

// "Book Tidy Tasks instead" on a Standard Cleaning's Choose a Tidy Pro results,
// as the test customer: switches to Tidy Tasks and keeps the address and date.

test.beforeEach(async ({ page }) => {
  await signIn(page, 'customer')
  // The test account agrees to the current Terms / Privacy Policy if asked.
  if (new URL(page.url()).pathname === '/legal/accept' || (await page.waitForURL(/\/legal\/accept/, { timeout: 8000 }).then(() => true).catch(() => false))) {
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Accept', exact: true }).click()
    await page.waitForURL((u) => u.pathname !== '/legal/accept', { timeout: 60_000 })
  }
})

test.afterAll(async () => {
  await resetCustomerDraft()
})

test('tidy-task-instead: a cleaning quote offers a Tidy Task, keeping the address and date', async ({ page }) => {
  await resetCustomerDraft()
  await wizardToTasks(page)
  await continueStep(page)
  await expect(page.getByText('Step 5 of 5')).toBeVisible({ timeout: 90_000 })
  await continueStep(page)
  await page.waitForURL((u) => u.pathname === '/book', { timeout: 90_000 })
  await page.getByRole('button', { name: /^Continue$/ }).or(page.getByRole('link', { name: /^Continue$/ })).first().click()

  await page.waitForURL((u) => u.pathname === '/book/schedule', { timeout: 90_000 })
  const choose = page.getByRole('button', { name: 'Choose an address' })
  const chosen = page.getByRole('button', { name: 'Stripe Test Home', exact: true })
  await expect(choose.or(chosen).first()).toBeVisible({ timeout: 90_000 })
  if (await choose.isVisible()) {
    await choose.click()
    await page.getByRole('button', { name: /^Stripe Test Home/ }).click()
  }
  await page.getByRole('button', { name: /^Expand date$/ }).click()
  const d = new Date()
  d.setDate(d.getDate() + 4)
  if (d.getMonth() !== new Date().getMonth()) await page.getByRole('button', { name: 'Next month' }).click()
  await page.getByRole('button', { name: String(d.getDate()), exact: true }).click()
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Searching…' })).toHaveCount(0, { timeout: 90_000 })
  await expect(page.getByRole('link', { name: /^Stripe Test Pro / }).first()).toBeVisible({ timeout: 60_000 })

  const offer = page.getByRole('button', { name: 'Book Tidy Tasks instead →' })
  await expect(page.getByText('Save money: just get a few things cleaned')).toBeVisible()
  await offer.scrollIntoViewIfNeeded()
  await shot(page, 'tidy-task-instead-1-choose-a-tidy-pro')
  await page.screenshot({ path: 'e2e/.results/shots/tidy-task-instead-1-viewport.png' })

  await offer.click()
  await page.waitForURL((u) => u.pathname === '/dashboard' && u.searchParams.get('tidyTask') === '1', { timeout: 90_000 })
  await expect(page.getByText('Your address and date are saved.', { exact: false })).toBeVisible({ timeout: 90_000 })
  // The homescreen, not Add Task: they can pick saved tasks or add new ones.
  await expect(page.getByRole('heading', { name: 'Add One Task' })).toHaveCount(0)
  await page.waitForTimeout(2000)
  // The whole page in one tall viewport, so the bottom nav and Book button
  // (fixed to the screen) sit at the bottom as on a phone, not mid-page.
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: page.viewportSize()!.width, height })
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'e2e/.results/shots/tidy-task-instead-2-home.png' })

  const { data } = await db()
    .from('booking_drafts')
    .select('full_service, scheduled_date, scheduled_location')
    .eq('customer_user_id', testState().customerId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .single()
  expect(data?.full_service).toBeNull()
  expect(data?.scheduled_date).not.toBeNull()
  expect(data?.scheduled_location).not.toBeNull()
})
