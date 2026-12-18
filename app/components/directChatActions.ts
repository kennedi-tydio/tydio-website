'use server'

import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendDirectMessage } from '@/lib/directMessages'
import { blockUser } from '@/lib/userBlocks'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { sendPushForPayload } from '@/lib/push'
import { notifyCustomer } from '@/lib/customerNotifications'
import { notifyNewDirectMessage } from '@/lib/notifications'
import { userFacingError } from '@/lib/userFacingError'

// Actions for direct messages (lib/directMessages.ts), shared by the customer's and the
// Tidy Pro's chat screens. `otherId` is the other person: the Tidy Pro's id when a
// customer is signed in, the customer's when a Tidy Pro is.

function revalidateChat(customerId: string, tidyProId: string) {
  revalidatePath(`/dashboard/messages/chat/${tidyProId}`)
  revalidatePath(`/pro/messages/chat/${customerId}`)
  revalidatePath('/dashboard/messages')
  revalidatePath('/pro/messages')
}

export async function sendDirectMessageAction(otherId: string, body: string): Promise<{ success: true } | { error: string }> {
  const session = await getSession()
  if (!session || (session.role !== 'USER' && session.role !== 'TIDYPRO')) return { error: 'Please log in again.' }

  const admin = createAdminClient()
  const fromCustomer = session.role === 'USER'
  const customerId = fromCustomer ? session.profileId : otherId
  const tidyProId = fromCustomer ? otherId : session.profileId

  const result = await sendDirectMessage(admin, { customerId, tidyProId, senderRole: session.role, body }).catch((err) => ({
    error: userFacingError(err),
  }))
  if ('error' in result) return result

  const { data: sender } = await admin.from('profiles').select('first_name').eq('id', session.profileId).maybeSingle()
  const senderName = sender?.first_name || (fromCustomer ? 'A customer' : 'Your Tidy Pro')

  try {
    if (fromCustomer) {
      // Texted and pushed, like a message on a booking.
      const payload = notifyNewDirectMessage('TIDYPRO', customerId, senderName)
      const { data: tidyPro } = await admin.from('tidypro_profiles').select('phone, sms_consent').eq('id', tidyProId).maybeSingle()
      if (canSendSms(tidyPro?.sms_consent ?? null, tidyPro?.phone ?? null)) {
        await sendSmsForPayload(tidyPro!.phone!, payload).catch(() => {})
      }
      await sendPushForPayload(tidyProId, payload).catch(() => {})
    } else {
      await notifyCustomer(admin, customerId, notifyNewDirectMessage('USER', tidyProId, senderName), { email: false })
    }
  } catch (err) {
    // The message was sent; a failed notification shouldn't tell the sender otherwise.
    console.error('Direct message notification failed', err)
  }

  revalidateChat(customerId, tidyProId)
  return { success: true }
}

// Blocks the other person (lib/userBlocks), from either side. Works both ways: neither
// can message the other again, and the customer can't book that Tidy Pro.
export async function blockFromDirectChatAction(otherId: string): Promise<{ success: true } | { error: string }> {
  const session = await getSession()
  if (!session || (session.role !== 'USER' && session.role !== 'TIDYPRO')) return { error: 'Please log in again.' }

  const result = await blockUser(createAdminClient(), session.profileId, otherId, null)
  if ('error' in result) return result

  const fromCustomer = session.role === 'USER'
  revalidateChat(fromCustomer ? session.profileId : otherId, fromCustomer ? otherId : session.profileId)
  return { success: true }
}

// The customer archiving (or unarchiving) a direct thread from Messages.
export async function setDirectThreadArchivedAction(threadId: string, archived: boolean): Promise<{ success: true } | { error: string }> {
  const session = await getSession()
  if (!session || session.role !== 'USER') return { error: 'Please log in again.' }

  const { error } = await createAdminClient()
    .from('direct_threads')
    .update({ customer_archived_at: archived ? new Date().toISOString() : null })
    .eq('id', threadId)
    .eq('customer_id', session.profileId)
  if (error) return { error: userFacingError(error) }

  revalidatePath('/dashboard/messages')
  return { success: true }
}
