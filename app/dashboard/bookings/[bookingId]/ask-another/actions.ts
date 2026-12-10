'use server'

import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { bookingBlockedBySuspension } from '@/lib/accountSuspension'
import { askAnotherTidyPro } from '@/lib/askAnotherTidyPro'

// Sends a booking still waiting for an answer to one more Tidy Pro (lib/askAnotherTidyPro).
// expectedDifferenceCents is the price difference the customer was shown, so they're
// never charged an amount they didn't see.
export async function askAnotherTidyProAction(
  bookingId: string,
  tidyProId: string,
  expectedDifferenceCents: number
): Promise<{ success: true } | { error: string; paymentFailed?: true }> {
  const session = await getSession()
  if (!session || session.role !== 'USER') return { error: 'Not authorized' }

  const admin = createAdminClient()
  const suspended = await bookingBlockedBySuspension(admin, session.profileId)
  if (suspended) return { error: suspended }

  const result = await askAnotherTidyPro(admin, { customerId: session.profileId, bookingId, tidyProId, expectedDifferenceCents })
  if ('error' in result) return result

  revalidatePath('/dashboard/messages')
  revalidatePath(`/dashboard/messages/${bookingId}`)
  revalidatePath('/dashboard/bookings')
  revalidatePath('/dashboard')
  return { success: true }
}
