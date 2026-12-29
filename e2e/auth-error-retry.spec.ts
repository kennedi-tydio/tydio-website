import { test, expect } from '@playwright/test'

// Sign in and Create account: after the server sends back an error, the button
// turns off so the same details aren't resent, and turns back on as soon as the
// person types in any field. What they typed stays in the form.
// Neither test creates an account: sign-in uses an email with no account, and
// sign-up is turned back by the email domain check before anything is saved.

const NO_MAIL_DOMAIN = 'tydio-e2e-no-such-domain-7f3k.com'

test('Sign in: button comes back on after editing a field', async ({ page }) => {
  await page.goto('/login')
  const email = page.locator('#email')
  const password = page.locator('#password')
  const button = page.getByRole('button', { name: /^Sign in$/ })

  await email.fill(`nobody-${Date.now()}@gmail.com`)
  await password.fill('wrong-password-123')
  await expect(button).toBeEnabled()
  await button.click()

  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button).toBeDisabled()
  // The details they typed are still there.
  await expect(email).toHaveValue(/^nobody-\d+@gmail\.com$/)
  await expect(password).toHaveValue('wrong-password-123')

  await password.pressSequentially('4')
  await expect(button).toBeEnabled()
})

test('Create account: button comes back on after editing a field', async ({ page }) => {
  await page.goto('/signup')
  const email = page.locator('#email')
  const button = page.getByRole('button', { name: /^Create account$/ })

  await page.locator('#first_name').fill('Test')
  await page.locator('#last_name').fill('Retry')
  await email.fill(`retry@${NO_MAIL_DOMAIN}`)
  await page.locator('#zip_code').fill('30303')
  await page.locator('#password').fill('password-12345')
  await page.getByRole('checkbox').first().click() // Terms & Privacy
  await expect(button).toBeEnabled()
  await button.click()

  await expect(page.getByRole('alert').filter({ hasText: "doesn't accept email" })).toBeVisible()
  await expect(button).toBeDisabled()
  await expect(email).toHaveValue(`retry@${NO_MAIL_DOMAIN}`)
  await expect(page.locator('#first_name')).toHaveValue('Test')

  // Editing a different field also turns it back on.
  await page.locator('#last_name').pressSequentially('s')
  await expect(button).toBeEnabled()
})
