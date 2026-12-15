import type { createAdminClient } from '@/lib/supabase/admin'
import { sendEmail } from '@/lib/email'
import { bookingStartInstant, DEFAULT_BOOKING_TIME_ZONE } from '@/lib/bookingTime'
import { PROMO_MESSAGE_MAX, type PromoCode } from '@/lib/promoCodes'
import { PROMO_CODE_COLUMNS } from '@/lib/promoCodesData'
import { promoEmailHtml, promoEmailSubject } from '@/lib/promoCodeEmail'

type Admin = ReturnType<typeof createAdminClient>

// How far ahead a send can be scheduled.
export const PROMO_SCHEDULE_MAX_DAYS = 365
// A send still marked 'sending' this long after it was claimed was cut off part way
// (the function timed out or crashed). Some emails may have gone out, so it isn't retried.
const STUCK_SENDING_MINUTES = 15

export type PromoSendResult = { error: string } | { code: string; sent: number; failed: number }

// Why a code can't be emailed right now, or null if it can.
export function promoSendBlocker(promo: PromoCode | null, now: Date = new Date()): string | null {
  if (!promo) return 'That promo code no longer exists.'
  if (!promo.active) return `${promo.code} is turned off. Turn it on before sending it.`
  if (promo.expires_at && new Date(promo.expires_at).getTime() <= now.getTime()) return `${promo.code} has expired.`
  return null
}

// The admin picks a date and time in Eastern time (the business's time zone).
export function parsePromoSendAt(
  date: string,
  time: string,
  promo: Pick<PromoCode, 'code' | 'expires_at'>,
  now: Date = new Date()
): { sendAt: Date } | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { error: 'Pick a date and time to send it.' }
  const sendAt = bookingStartInstant(date, time, DEFAULT_BOOKING_TIME_ZONE)
  if (Number.isNaN(sendAt.getTime())) return { error: 'Pick a valid date and time.' }
  if (sendAt.getTime() <= now.getTime()) return { error: 'That time has already passed. Pick a later time, or send it now.' }
  if (sendAt.getTime() > now.getTime() + PROMO_SCHEDULE_MAX_DAYS * 86_400_000) {
    return { error: `Schedule it within the next ${PROMO_SCHEDULE_MAX_DAYS} days.` }
  }
  if (promo.expires_at && sendAt.getTime() >= new Date(promo.expires_at).getTime()) {
    return { error: `${promo.code} expires before then. Pick an earlier time or extend the code.` }
  }
  return { sendAt }
}

export function validatePromoMessage(message: string): string | null {
  return message.length > PROMO_MESSAGE_MAX ? `Keep the message under ${PROMO_MESSAGE_MAX} characters.` : null
}

export async function loadSendablePromo(admin: Admin, promoId: string): Promise<{ promo: PromoCode } | { error: string }> {
  const { data } = await admin.from('promo_codes').select(PROMO_CODE_COLUMNS).eq('id', promoId).is('deleted_at', null).maybeSingle()
  const promo = data as PromoCode | null
  const blocker = promoSendBlocker(promo)
  return blocker || !promo ? { error: blocker ?? 'That promo code no longer exists.' } : { promo }
}

// Emails the code to the given customers and records who got it. Used for "send now"
// and for scheduled sends, so the promo is re-checked at the moment it goes out.
export async function sendPromoToCustomers(admin: Admin, promoId: string, ids: string[], message: string): Promise<PromoSendResult> {
  const loaded = await loadSendablePromo(admin, promoId)
  if ('error' in loaded) return loaded
  const { promo } = loaded

  // Only customers, whatever ids were posted or stored.
  const { data: people, error } = await admin
    .from('profiles')
    .select('id, email, first_name')
    .in('id', ids)
    .eq('role', 'USER')
    .is('banned_at', null)
  if (error) return { error: error.message }
  if (!people?.length) return { error: 'None of those customers can be emailed.' }

  const subject = promoEmailSubject(promo)
  const sent: string[] = []
  // Small batches, so a big send doesn't open hundreds of connections to Brevo at once.
  for (let i = 0; i < people.length; i += 10) {
    await Promise.all(
      people.slice(i, i + 10).map(async (p) => {
        try {
          await sendEmail({
            to: [{ email: p.email, name: p.first_name ?? undefined }],
            subject,
            htmlContent: promoEmailHtml({
              code: promo.code,
              discount_type: promo.discount_type,
              discount_value: Number(promo.discount_value),
              firstName: p.first_name,
              expiresAt: promo.expires_at,
              maxUsesPerCustomer: promo.max_uses_per_customer,
              message,
            }),
          })
          sent.push(p.id)
        } catch (err) {
          console.error(`[Tydio] Promo email to ${p.id} failed:`, err)
        }
      })
    )
  }

  // Recorded only for emails that went out: a recipients-only code works for exactly these people.
  if (sent.length > 0) {
    const now = new Date().toISOString()
    await admin
      .from('promo_code_recipients')
      .upsert(sent.map((profile_id) => ({ promo_code_id: promo.id, profile_id, emailed_at: now })), { onConflict: 'promo_code_id,profile_id' })
  }

  if (sent.length === 0) return { error: 'No emails could be sent. Check the Brevo settings and try again.' }
  return { code: promo.code, sent: sent.length, failed: people.length - sent.length }
}

// Sends every scheduled promo email that is due. Each one is claimed (scheduled → sending)
// before it goes out, so overlapping cron runs never send it twice.
export async function runScheduledPromoSends(admin: Admin, now: Date = new Date()) {
  const result = { sent: 0, failed: 0, stuck: 0 }

  const stuckBefore = new Date(now.getTime() - STUCK_SENDING_MINUTES * 60_000).toISOString()
  const { data: stuck } = await admin
    .from('promo_code_scheduled_sends')
    .update({ status: 'failed', error: 'Sending was interrupted. Some emails may have gone out; check the Emailed list before sending again.' })
    .eq('status', 'sending')
    .lt('claimed_at', stuckBefore)
    .select('id')
  result.stuck = stuck?.length ?? 0

  const { data: due } = await admin
    .from('promo_code_scheduled_sends')
    .select('id')
    .eq('status', 'scheduled')
    .lte('send_at', now.toISOString())
    .order('send_at')
    .limit(20)

  for (const { id } of due ?? []) {
    const { data: claimed } = await admin
      .from('promo_code_scheduled_sends')
      .update({ status: 'sending', claimed_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'scheduled')
      .select('promo_code_id, profile_ids, message')
      .maybeSingle()
    if (!claimed) continue

    const outcome = await sendPromoToCustomers(admin, claimed.promo_code_id, claimed.profile_ids, claimed.message).catch(
      (err): PromoSendResult => ({ error: err instanceof Error ? err.message : 'Sending failed.' })
    )
    const finishedAt = new Date().toISOString()
    if ('error' in outcome) {
      result.failed++
      await admin.from('promo_code_scheduled_sends').update({ status: 'failed', error: outcome.error, sent_at: finishedAt }).eq('id', id)
    } else {
      result.sent++
      await admin
        .from('promo_code_scheduled_sends')
        .update({ status: 'sent', sent_count: outcome.sent, failed_count: outcome.failed, sent_at: finishedAt })
        .eq('id', id)
    }
  }

  return result
}
