// Sends an event to PostHog from the server (cron jobs, API routes), where posthog-js
// can't run. The browser identifies signed-in people by their profile ID
// (app/components/PostHogIdentify), so `distinctId` is the profile ID and the events
// land on the same person. Never send names, emails or phone numbers.
//
// Like the browser client (app/providers.tsx), only a production deploy reports, so
// local runs and Vercel previews stay out of the numbers. Never throws.

const POSTHOG_HOST = 'https://us.i.posthog.com'

function enabled(): boolean {
  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return false
  if (process.env.NODE_ENV !== 'production') return false
  // Vercel sets this; a deploy elsewhere (no VERCEL_ENV) counts as production.
  return !process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production'
}

export async function captureServerEvent(
  distinctId: string,
  event: string,
  properties: Record<string, string | number | boolean | null> = {},
  timestamp: Date = new Date()
): Promise<void> {
  if (!enabled()) return
  try {
    const res = await fetch(`${process.env.POSTHOG_HOST ?? POSTHOG_HOST}/i/v0/e/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: process.env.NEXT_PUBLIC_POSTHOG_KEY,
        event,
        distinct_id: distinctId,
        properties: { ...properties, $lib: 'tydio-server' },
        timestamp: timestamp.toISOString(),
      }),
    })
    if (!res.ok) console.error('[Tydio] PostHog capture failed:', event, res.status)
  } catch (err) {
    console.error('[Tydio] PostHog capture failed:', event, err)
  }
}
