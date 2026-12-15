'use server'

import { revalidatePath } from 'next/cache'
import { isAdminAuthed } from '@/lib/auth/admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { parsePromoCodeForm } from '@/lib/promoCodes'
import { loadSendablePromo, parsePromoSendAt, sendPromoToCustomers, validatePromoMessage } from '@/lib/promoCodeSend'

export type PromoFormState = { error?: string; message?: string; createdId?: string }

export async function createPromoCodeAction(_prev: PromoFormState, formData: FormData): Promise<PromoFormState> {
  if (!(await isAdminAuthed())) return { error: 'Unauthorized' }

  const input = parsePromoCodeForm(formData)
  if ('error' in input) return input

  const { data, error } = await createAdminClient().from('promo_codes').insert({ ...input, active: true }).select('id').single()
  if (error) {
    // The unique index on lower(code).
    if (error.code === '23505') return { error: `${input.code} already exists. Pick another code.` }
    return { error: error.message }
  }

  revalidatePath('/admin/promo-codes')
  return { message: `${input.code} created.`, createdId: data.id }
}

export async function setPromoCodeActiveAction(id: string, active: boolean): Promise<{ error?: string }> {
  if (!(await isAdminAuthed())) return { error: 'Unauthorized' }
  const { error } = await createAdminClient().from('promo_codes').update({ active }).eq('id', id).is('deleted_at', null)
  if (error) return { error: error.message }
  revalidatePath('/admin/promo-codes')
  return {}
}

// Customers can no longer apply it and its name is free for a new code. The row stays,
// so bookings that used it keep their discount history.
export async function deletePromoCodeAction(id: string): Promise<{ error?: string }> {
  if (!(await isAdminAuthed())) return { error: 'Unauthorized' }
  const { error } = await createAdminClient()
    .from('promo_codes')
    .update({ deleted_at: new Date().toISOString(), active: false })
    .eq('id', id)
    .is('deleted_at', null)
  if (error) return { error: error.message }
  revalidatePath('/admin/promo-codes')
  return {}
}

// Emails the code now, or, when a send date and time are given, schedules it for then
// (sent by /api/cron/promo-sends).
export async function sendPromoCodeAction(_prev: PromoFormState, formData: FormData): Promise<PromoFormState> {
  if (!(await isAdminAuthed())) return { error: 'Unauthorized' }

  const promoId = String(formData.get('promo_code_id') ?? '')
  const ids = [...new Set(formData.getAll('ids').map(String).filter(Boolean))]
  const message = String(formData.get('message') ?? '').trim()
  const scheduled = formData.get('when') === 'later'
  if (!promoId) return { error: 'Choose a promo code to send.' }
  if (ids.length === 0) return { error: 'Select at least one customer.' }
  const messageError = validatePromoMessage(message)
  if (messageError) return { error: messageError }

  const admin = createAdminClient()

  if (scheduled) {
    const loaded = await loadSendablePromo(admin, promoId)
    if ('error' in loaded) return loaded
    const when = parsePromoSendAt(String(formData.get('send_date') ?? ''), String(formData.get('send_time') ?? ''), loaded.promo)
    if ('error' in when) return when

    const { error } = await admin
      .from('promo_code_scheduled_sends')
      .insert({ promo_code_id: promoId, profile_ids: ids, message, send_at: when.sendAt.toISOString() })
    if (error) return { error: error.message }

    revalidatePath('/admin/promo-codes')
    const label = when.sendAt.toLocaleString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York',
    })
    return {
      message: `${loaded.promo.code} will be emailed to ${ids.length} ${ids.length === 1 ? 'customer' : 'customers'} on ${label} ET.`,
    }
  }

  const result = await sendPromoToCustomers(admin, promoId, ids, message)
  revalidatePath('/admin/promo-codes')
  if ('error' in result) return result
  return {
    message:
      `Emailed ${result.code} to ${result.sent} ${result.sent === 1 ? 'customer' : 'customers'}.` +
      (result.failed > 0 ? ` ${result.failed} failed to send.` : ''),
  }
}

// Only a send that hasn't started yet can be canceled.
export async function cancelScheduledPromoSendAction(id: string): Promise<{ error?: string }> {
  if (!(await isAdminAuthed())) return { error: 'Unauthorized' }
  const { data, error } = await createAdminClient()
    .from('promo_code_scheduled_sends')
    .update({ status: 'canceled' })
    .eq('id', id)
    .eq('status', 'scheduled')
    .select('id')
  if (error) return { error: error.message }
  revalidatePath('/admin/promo-codes')
  if (!data?.length) return { error: 'That send has already gone out or was canceled.' }
  return {}
}

export async function setPromoFailureResolvedAction(id: string, resolved: boolean): Promise<{ error?: string }> {
  if (!(await isAdminAuthed())) return { error: 'Unauthorized' }
  const { error } = await createAdminClient()
    .from('promo_code_failures')
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq('id', id)
  if (error) return { error: error.message }
  revalidatePath('/admin/promo-codes')
  return {}
}
