import webpush from 'web-push'
import { createAdminClient } from '@/lib/supabase/admin'
import type { NotificationPayload } from '@/lib/notifications'

function configureWebPush() {
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) throw new Error('VAPID env vars are not set')
  webpush.setVapidDetails('mailto:kennedicoats@tydioapp.com', publicKey, privateKey)
}

// Fans out to every device the profile has subscribed from. No consent
// check needed here — a profile with zero subscription rows (never
// opted in, or revoked) naturally results in zero sends.
// Resolves to how many devices the push service accepted. `trackUrl`, when given, is
// pinged by the service worker (public/sw.js) when the notification is tapped, so taps
// can be counted however the page it opens handles a signed-out visitor.
// `sharedSends`, when given, is reused across the recipients of one announcement: a device
// saved for two of them (someone's customer and Tidy Pro accounts) gets it once, and counts
// as delivered for both.
export async function sendPush(
  profileId: string,
  title: string,
  body: string,
  url: string,
  trackUrl?: string,
  sharedSends?: Map<string, Promise<boolean>>
): Promise<number> {
  const admin = createAdminClient()
  const { data: subscriptions } = await admin
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('profile_id', profileId)

  if (!subscriptions || subscriptions.length === 0) return 0

  configureWebPush()

  const sendTo = async (sub: (typeof subscriptions)[number]): Promise<boolean> => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(trackUrl ? { title, body, url, trackUrl } : { title, body, url })
      )
      return true
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode
      if (statusCode === 404 || statusCode === 410) {
        // Subscription expired/revoked — clean it up (for every account on
        // the device) so future sends don't keep failing against a dead endpoint.
        await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
      }
      return false
    }
  }

  const results = await Promise.all(
    subscriptions.map((sub) => {
      const send = sharedSends?.get(sub.endpoint) ?? sendTo(sub)
      sharedSends?.set(sub.endpoint, send)
      return send
    })
  )
  return results.filter(Boolean).length
}

export async function sendPushForPayload(profileId: string, payload: NotificationPayload): Promise<void> {
  await sendPush(profileId, payload.title, payload.body, payload.url)
}
