const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email'

type EmailOptions = {
  to: { email: string; name?: string }[]
  subject: string
  htmlContent: string
  bcc?: { email: string; name?: string }[]
  // Base64 file contents; Brevo takes them as-is.
  attachment?: { name: string; content: string }[]
  // Brevo tags, for filtering its logs and statistics.
  tags?: string[]
}

export const TYDIO_ADMIN_EMAIL = 'kennedicoats@tydioapp.com'

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Returns Brevo's message id (e.g. "<…@smtp-relay.mailin.fr>"), or null if it didn't give one.
export async function sendEmail(opts: EmailOptions): Promise<string | null> {
  const apiKey = process.env.BREVO_API_KEY
  if (!apiKey) throw new Error('BREVO_API_KEY is not set')

  const res = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: {
        name: process.env.BREVO_SENDER_NAME ?? 'Tydio',
        email: process.env.BREVO_SENDER_EMAIL ?? 'kennedicoats@tydioapp.com',
      },
      ...opts,
    }),
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(`Email send failed: ${JSON.stringify(err)}`)
  }
  const data = (await res.json().catch(() => null)) as { messageId?: unknown } | null
  return typeof data?.messageId === 'string' ? data.messageId : null
}

// ── Shared HTML shell ─────────────────────────────────────────────────────────

export function emailShell(body: string): string {
  // Email clients need an absolute image URL; alt text is styled to match the old text header when images are blocked.
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '')
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width"/></head>
<body style="margin:0;padding:0;background:#f5f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:white;border-radius:16px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.06);">
        <!-- Header -->
        <tr><td style="background:#EDFFFF;padding:20px 32px;">
          <img src="${siteUrl}/email-logo.png" alt="Tydio" width="140" height="48" style="display:block;border:0;outline:none;text-decoration:none;font-size:24px;font-weight:800;letter-spacing:-0.5px;color:#38C7CA;" />
        </td></tr>
        <!-- Body -->
        <tr><td style="padding:32px;">
          ${body}
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:16px 32px 24px;border-top:1px solid #e2e8f0;">
          <p style="margin:0;color:#94a3b8;font-size:12px;">Cleaning made simple.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}
