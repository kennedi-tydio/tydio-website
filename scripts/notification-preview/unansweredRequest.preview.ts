import { it } from 'vitest'
import { TYDIO_ADMIN_EMAIL, sendEmail } from '@/lib/email'
import { sendSmsForPayload } from '@/lib/sms'
import { sendPush } from '@/lib/push'
import { unansweredAdminEmail, unansweredWarningEmail, unansweredWarningPayload } from '@/lib/unansweredRequestPolicy'

// Mock copies of the unanswered booking request policy's messages (lib/unansweredRequestPolicy),
// built by the real code and sent to the admin, marked [MOCK]: the Tidy Pro's warning email,
// text and push, and the admin's two emails (warning sent; ban threshold reached). At the
// threshold the Tidy Pro gets nothing new: the admin decides on a ban.
//   PREVIEW_PHONE=+1... PREVIEW_PUSH_PROFILE=<profile id> npx vitest run --config scripts/notification-preview/vitest.config.ts scripts/notification-preview/unansweredRequest.preview.ts

const phone = process.env.PREVIEW_PHONE
const pushProfile = process.env.PREVIEW_PUSH_PROFILE
const SAMPLE_ID = '00000000-0000-0000-0000-000000000000'
const SAMPLE_PRO = { id: SAMPLE_ID, email: null, first_name: 'Sample', last_name: 'Tidy Pro' }
const mock = (s: string) => `[MOCK] ${s}`

it('sends the mock unanswered request messages', async () => {
  const warning = unansweredWarningEmail('Kennedi')
  await sendEmail({ to: [{ email: TYDIO_ADMIN_EMAIL }], subject: mock(warning.subject), htmlContent: warning.html })
  for (const [action, streak] of [['warning', 1], ['ban_threshold', 2]] as const) {
    const adminEmail = unansweredAdminEmail(action, SAMPLE_PRO, streak)
    await sendEmail({ to: [{ email: TYDIO_ADMIN_EMAIL }], subject: mock(adminEmail.subject), htmlContent: adminEmail.html })
  }
  const payload = unansweredWarningPayload(SAMPLE_ID)
  if (phone) await sendSmsForPayload(phone, { ...payload, title: mock(payload.title) })
  if (pushProfile) console.log('push delivered to', await sendPush(pushProfile, mock(payload.title), payload.body, payload.url), 'device(s)')
})
