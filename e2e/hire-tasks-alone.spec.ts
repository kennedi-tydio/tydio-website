import { test, expect } from '@playwright/test'
import { wizardToTasks } from './booking'
import { db, resetCustomerDraft } from './db'
import { dismissPopups, shot, signIn, testState } from './helpers'

// Hire Tidy Pro on Home with a Standard Cleaning in progress: the selected Tidy
// Tasks book on their own, and the cleaning stays on Home to finish later.

test.beforeEach(async ({ page }) => {
  await signIn(page, 'customer')
  if (new URL(page.url()).pathname === '/legal/accept' || (await page.waitForURL(/\/legal\/accept/, { timeout: 8000 }).then(() => true).catch(() => false))) {
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Accept', exact: true }).click()
    await page.waitForURL((u) => u.pathname !== '/legal/accept', { timeout: 60_000 })
  }
})

test.afterAll(async () => {
  await resetCustomerDraft()
})

test('hire-tasks-alone: Hire Tidy Pro books tasks without the cleaning in progress', async ({ page }) => {
  await resetCustomerDraft([{ name: 'Fold laundry', room: 'Bedroom' }, { name: 'Make the bed', room: 'Bedroom' }])
  await wizardToTasks(page)
  await page.goto('/dashboard')
  await dismissPopups(page)
  await expect(page.getByText('Your Standard Cleaning')).toBeVisible({ timeout: 90_000 })

  await page.getByRole('button', { name: /Fold laundry/ }).first().click()
  const hire = page.getByRole('button', { name: 'Hire Tidy Pro' })
  await expect(hire).toBeVisible()
  await expect(hire).not.toHaveAttribute('aria-disabled', 'true')
  await hire.click()

  // Only the task: no Standard Cleaning on the summary.
  await page.waitForURL((u) => u.pathname === '/book', { timeout: 90_000 })
  await expect(page.getByText('Fold laundry')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText('Standard Cleaning', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/Back to .*Home/)).toBeVisible()
  await shot(page, 'hire-tasks-alone-1-summary')

  // Back on Home the cleaning is still in progress, and continuing it brings it back.
  await page.goto('/dashboard')
  await dismissPopups(page)
  await expect(page.getByText('Your Standard Cleaning')).toBeVisible({ timeout: 90_000 })
  await page.getByRole('link', { name: 'Continue booking' }).or(page.getByRole('button', { name: 'Continue booking' })).first().click()
  await page.waitForURL((u) => u.pathname.startsWith('/book/full-service/'), { timeout: 90_000 })
  await expect(page.getByText(/Step \d of 5/)).toBeVisible({ timeout: 90_000 })

  const { data } = await db()
    .from('booking_drafts')
    .select('full_service')
    .eq('customer_user_id', testState().customerId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .single()
  const fs = data?.full_service as { type?: string; setAside?: unknown } | null
  expect(fs?.type).toBe('standard')
  expect(fs?.setAside).toBeUndefined()
})
