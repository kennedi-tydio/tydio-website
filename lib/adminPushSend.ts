import type { createAdminClient } from '@/lib/supabase/admin'
import { sendPushWithResults, type DeviceResult } from '@/lib/push'
import { bookingStartInstant, DEFAULT_BOOKING_TIME_ZONE } from '@/lib/bookingTime'
import { listPushRecipients, mainMissReason, pickRecipients, type PushAudience, type PushMiss } from '@/lib/adminPush'

type Admin = ReturnType<typeof createAdminClient>

// How far ahead a push can be scheduled.
export const PUSH_SCHEDULE_MAX_DAYS = 365
// A send still marked 'sending' this long after it was claimed was cut off part way.
// Some pushes may have gone out, so it isn't retried.
const STUCK_SENDING_MINUTES = 15

export type AdminPushResult = { error: string; missed?: PushMiss[] } | { people: number; devices: number; missed: PushMiss[] }

// The admin picks a date and time in Eastern time (the business's time zone).
export function parsePushSendAt(date: string, time: string, now: Date = new Date()): { sendAt: Date } | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { error: 'Pick a date and time to send it.' }
  const sendAt = bookingStartInstant(date, time, DEFAULT_BOOKING_TIME_ZONE)
  if (Number.isNaN(sendAt.getTime())) return { error: 'Pick a valid date and time.' }
  if (sendAt.getTime() <= now.getTime()) return { error: 'That time has already passed. Pick a later time, or send it now.' }
  if (sendAt.getTime() > now.getTime() + PUSH_SCHEDULE_MAX_DAYS * 86_400_000) {
    return { error: `Schedule it within the next ${PUSH_SCHEDULE_MAX_DAYS} days.` }
  }
  return { sendAt }
}

// Sends an admin-written push to the audience as it stands right now. Used for "send now"
// and for scheduled sends, so a group audience includes whoever is subscribed when it goes out.
export async function sendAdminPush(
  admin: Admin,
  input: { audience: PushAudience; selectedIds: string[]; title: string; body: string; url: string }
): Promise<AdminPushResult> {
  const recipients = pickRecipients(await listPushRecipients(admin), input.audience, input.selectedIds).filter(
    (r) => r.role !== 'ADMIN'
  )
  if (recipients.length === 0) return { error: 'Nobody in that group has push notifications turned on.' }

  const missed: PushMiss[] = []
  // By device, so someone with both a customer and a Tidy Pro account on one phone gets it once.
  const sharedSends = new Map<string, Promise<DeviceResult>>()
  // Small batches so a big audience doesn't open hundreds of connections at once.
  for (let i = 0; i < recipients.length; i += 20) {
    await Promise.all(
      recipients.slice(i, i + 20).map(async (r) => {
        const results = await sendPushWithResults(r.id, input.title, input.body, input.url, undefined, sharedSends).catch(
          (err): DeviceResult[] => {
            console.error('[Tydio] Admin push failed:', (err as Error).message)
            return ['network']
          }
        )
        if (!results.includes(null)) missed.push({ profileId: r.id, reason: mainMissReason(results) })
      })
    )
  }
  const people = recipients.length - missed.length
  if (people === 0) return { error: 'No pushes could be delivered.', missed }
  const devices = (await Promise.all(sharedSends.values())).filter((r) => r === null).length
  return { people, devices, missed }
}

// Sends every scheduled push that is due. Each one is claimed (scheduled → sending)
// before it goes out, so overlapping cron runs never send it twice.
export async function runScheduledAdminPushes(admin: Admin, now: Date = new Date()) {
  const result = { sent: 0, failed: 0, stuck: 0 }

  const stuckBefore = new Date(now.getTime() - STUCK_SENDING_MINUTES * 60_000).toISOString()
  const { data: stuck } = await admin
    .from('admin_push_scheduled_sends')
    .update({ status: 'failed', error: 'Sending was interrupted. Some pushes may have gone out.' })
    .eq('status', 'sending')
    .lt('claimed_at', stuckBefore)
    .select('id')
  result.stuck = stuck?.length ?? 0

  const { data: due } = await admin
    .from('admin_push_scheduled_sends')
    .select('id')
    .eq('status', 'scheduled')
    .lte('send_at', now.toISOString())
    .order('send_at')
    .limit(20)

  for (const { id } of due ?? []) {
    const { data: claimed } = await admin
      .from('admin_push_scheduled_sends')
      .update({ status: 'sending', claimed_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'scheduled')
      .select('audience, profile_ids, title, body, url')
      .maybeSingle()
    if (!claimed) continue

    const outcome = await sendAdminPush(admin, {
      audience: claimed.audience,
      selectedIds: claimed.profile_ids,
      title: claimed.title,
      body: claimed.body,
      url: claimed.url,
    }).catch((err): AdminPushResult => ({ error: err instanceof Error ? err.message : 'Sending failed.' }))

    const finishedAt = new Date().toISOString()
    if ('error' in outcome) {
      result.failed++
      await admin.from('admin_push_scheduled_sends').update({
        status: 'failed',
        error: outcome.error,
        missed_count: outcome.missed?.length ?? 0,
        missed: outcome.missed ?? [],
        sent_at: finishedAt,
      }).eq('id', id)
    } else {
      result.sent++
      await admin
        .from('admin_push_scheduled_sends')
        .update({
          status: 'sent',
          sent_count: outcome.people,
          device_count: outcome.devices,
          missed_count: outcome.missed.length,
          missed: outcome.missed,
          sent_at: finishedAt,
        })
        .eq('id', id)
    }
  }

  return result
}
