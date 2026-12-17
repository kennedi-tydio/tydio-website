import { test, expect } from '@playwright/test'
import { resetCustomerDraft } from './db'
import { dismissPopups, shot, signIn } from './helpers'

// Add One Task, as the test customer: a too-broad line is still turned back,
// and a line with several specific jobs is split into separate tasks on Save,
// shown in red as Needs review under "We found 3 tasks".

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

test('split-tasks: several specific jobs on one line become separate tasks to review', async ({ page }) => {
  await resetCustomerDraft()
  await page.goto('/dashboard')
  await dismissPopups(page)
  await page.getByRole('button', { name: '+ Add One Task' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Add One Task' })).toBeVisible()

  // Too broad: still an error.
  await dialog.locator('#task-name').fill('Clean bathroom')
  await dialog.getByText('Full bathroom', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('alert')).toContainText('too broad')
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-1-too-broad.png' })

  // Several specific jobs: split into separate tasks when they tap Save.
  await dialog.locator('#task-name').fill('Clean the shower, sink, and toilet')
  await dialog.getByText('Full bathroom', { exact: true }).click()
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-2-before-save.png' })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(page.getByText('We found 3 tasks. Check that we got them right.')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText('Needs review', { exact: true })).toHaveCount(3)
  await page.getByText('We found 3 tasks.', { exact: false }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-3-needs-review.png' })
  await shot(page, 'split-tasks-3-full')

  // Each one is finished with its own mess level and anything unusual.
  await page.getByRole('button', { name: 'Edit Clean shower' }).click()
  await expect(dialog.getByRole('heading', { name: 'Finish Task' })).toBeVisible()
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-4-edit.png' })
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByText('Light touch-up', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Needs review', { exact: true })).toHaveCount(2, { timeout: 90_000 })
  await expect(page.getByText('We found 2 tasks. Check that we got them right.')).toBeVisible()
  await page.getByText('We found 2 tasks.', { exact: false }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-5-one-done.png' })

  await page.getByRole('button', { name: 'Edit Clean sink' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByText('Heavy cleaning', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByText('Hard water stains', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Needs review', { exact: true })).toHaveCount(1, { timeout: 90_000 })
  await page.getByRole('button', { name: 'Edit Clean toilet' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByText('Standard cleaning', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Needs review', { exact: true })).toHaveCount(0, { timeout: 90_000 })
  await page.getByText('Clean sink', { exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-6-all-done.png' })
})

// Tasks used to go missing from a split: the one after ", and", a fixture
// after a job, a job starting with another verb. Every one must show up.
test('split-tasks: every task typed in the box is kept', async ({ page }) => {
  await resetCustomerDraft()
  await page.goto('/dashboard')
  await dismissPopups(page)
  await page.getByRole('button', { name: '+ Add One Task' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('#task-name').fill('Wipe the counters, scrub the sink and the toilet, & clean the microwave, and mop the floor')
  await dialog.getByText('Kitchen', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(page.getByText('We found 5 tasks. Check that we got them right.')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText('Needs review', { exact: true })).toHaveCount(5)
  for (const task of ['Wipe counters', 'Scrub sink', 'Scrub toilet', 'Clean microwave', 'Mop floor'])
    await expect(page.getByText(task, { exact: true })).toBeVisible()
  await page.getByText('We found 5 tasks.', { exact: false }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-7-all-kept.png' })

  // One part that can't be a task as written: the customer is told which,
  // rather than it being dropped.
  await page.getByRole('button', { name: '+ Add One Task' }).click()
  await dialog.locator('#task-name').fill('Scrub the toilet, clean the kitchen, and mop the floor')
  await dialog.getByText('Full bathroom', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('alert')).toContainText('We found 3 tasks here, but “Clean kitchen” needs a change.')
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-8-needs-change.png' })
})

// No commas between the jobs: each task verb starts a new task.
test('split-tasks: jobs typed without commas are split too', async ({ page }) => {
  await resetCustomerDraft()
  await page.goto('/dashboard')
  await dismissPopups(page)
  await page.getByRole('button', { name: '+ Add One Task' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('#task-name').fill('Scrub toilet wipe mirror sweep mop floor')
  await dialog.getByText('Full bathroom', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(page.getByText('We found 4 tasks. Check that we got them right.')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText('Needs review', { exact: true })).toHaveCount(4)
  for (const task of ['Scrub toilet', 'Wipe mirror', 'Sweep floor', 'Mop floor'])
    await expect(page.getByText(task, { exact: true })).toBeVisible()
  await page.getByText('We found 4 tasks.', { exact: false }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'e2e/.results/shots/split-tasks-9-no-commas.png' })
})
