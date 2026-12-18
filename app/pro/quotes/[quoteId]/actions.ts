'use server'

import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { declineQuoteAsTidyPro, previewQuote, submitQuote } from '@/lib/quoteRequests'
import { pendingAmendment } from '@/lib/legal/agreementAmendments'

// Quote requests reach a Tidy Pro with an unsigned ICA amendment like booking requests do
// (app/pro/messages/[bookingId]/actions.ts), but they can't quote or decline until they've
// signed, even from a page opened before then.
const UNSIGNED_AMENDMENT_ERROR = 'Please sign the update to your contractor agreement before responding. Reload the page to sign it.'

// The price the customer would pay and the Tidy Pro's pay, for the prices entered so far.
export async function previewQuoteAction(
  quoteId: string,
  pricesByTaskId: Record<string, number>
): Promise<{ servicePrice: number; cleanerPay: number } | { error: string }> {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') return { error: 'Not authorized' }
  return previewQuote(createAdminClient(), { quoteId, tidyProId: session.profileId, pricesByTaskId })
}

export async function sendQuoteAction(
  quoteId: string,
  pricesByTaskId: Record<string, number>,
  note: string
): Promise<{ success: true } | { error: string }> {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') return { error: 'Not authorized' }
  const admin = createAdminClient()
  if (await pendingAmendment(admin, session.profileId)) return { error: UNSIGNED_AMENDMENT_ERROR }
  const result = await submitQuote(admin, { quoteId, tidyProId: session.profileId, pricesByTaskId, note })
  revalidatePath(`/pro/quotes/${quoteId}`)
  revalidatePath('/pro/messages')
  return result
}

export async function declineQuoteRequestAction(quoteId: string, reason: string): Promise<{ success: true } | { error: string }> {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') return { error: 'Not authorized' }
  const admin = createAdminClient()
  if (await pendingAmendment(admin, session.profileId)) return { error: UNSIGNED_AMENDMENT_ERROR }
  const result = await declineQuoteAsTidyPro(admin, { quoteId, tidyProId: session.profileId, reason })
  revalidatePath(`/pro/quotes/${quoteId}`)
  revalidatePath('/pro/messages')
  return result
}
