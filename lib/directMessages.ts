import type { createAdminClient } from '@/lib/supabase/admin'
import { userFacingError } from '@/lib/userFacingError'
import { CONTACT_INFO_BLOCKED_MESSAGE, detectContactInfo } from '@/lib/contactInfoFilter'
import { emailAdminContactInfoAttempt } from '@/lib/contactInfoAttemptEmail'
import { BLOCKED_MESSAGE, isBlockedBetween } from '@/lib/userBlocks'
import { isHiddenFromCustomer } from '@/lib/privateTidyPros'

type Admin = ReturnType<typeof createAdminClient>

// Direct messages: a customer messaging a Tidy Pro from the Message button on the Tidy
// Pro's profile, with no booking needed (migration 117). One thread per customer + Tidy
// Pro pair. Only the customer can start one; the Tidy Pro replies in it. Booking chats
// are separate (booking_messages, lib/bookings.ts sendBookingMessage) and keep working
// as before.
//
// Same rules as booking chats: nothing goes through once either side has blocked the
// other, phone numbers and email addresses are held back and the admin is emailed, and
// a private Tidy Pro (lib/privateTidyPros) can only be messaged by the customers allowed
// to see them.

export type DirectRole = 'USER' | 'TIDYPRO'

export type DirectMessage = {
  id: string
  senderRole: DirectRole
  body: string
  createdAt: string
}

export type DirectThreadRow = {
  id: string
  customer_id: string
  tidy_pro_id: string
  customer_unread: boolean
  tidy_pro_unread: boolean
  customer_archived_at: string | null
  last_message_at: string
}

const MAX_LENGTH = 2000

export const TIDY_PRO_UNAVAILABLE_MESSAGE = 'This Tidy Pro can’t be messaged right now.'

function fullName(p: { first_name: string | null; last_name: string | null } | null | undefined, fallback: string): string {
  return [p?.first_name, p?.last_name].filter(Boolean).join(' ') || fallback
}

// The Tidy Pro this customer wants to message, if they can be: a real Tidy Pro, not
// private to other customers. Blocks are checked separately, so a blocked chat can still
// be opened and show why it can't be used.
export async function loadMessageableTidyPro(
  admin: Admin,
  customerId: string,
  tidyProId: string
): Promise<{ id: string; name: string; photoUrl: string | null } | null> {
  if (isHiddenFromCustomer(tidyProId, customerId)) return null
  const [{ data: tidyPro }, { data: profile }] = await Promise.all([
    admin.from('tidypro_profiles').select('id, profile_photo_url').eq('id', tidyProId).maybeSingle(),
    admin.from('profiles').select('first_name, last_name').eq('id', tidyProId).maybeSingle(),
  ])
  if (!tidyPro) return null
  return { id: tidyPro.id, name: fullName(profile, 'Tidy Pro'), photoUrl: tidyPro.profile_photo_url }
}

export async function loadCustomerSummary(admin: Admin, customerId: string): Promise<{ name: string; photoUrl: string | null } | null> {
  const { data } = await admin.from('profiles').select('first_name, last_name, photo_url').eq('id', customerId).maybeSingle()
  if (!data) return null
  return { name: fullName(data, 'Customer'), photoUrl: data.photo_url ?? null }
}

export async function findDirectThread(admin: Admin, customerId: string, tidyProId: string): Promise<DirectThreadRow | null> {
  const { data } = await admin
    .from('direct_threads')
    .select('id, customer_id, tidy_pro_id, customer_unread, tidy_pro_unread, customer_archived_at, last_message_at')
    .eq('customer_id', customerId)
    .eq('tidy_pro_id', tidyProId)
    .maybeSingle()
  return data
}

export async function loadDirectMessages(admin: Admin, threadId: string): Promise<DirectMessage[]> {
  const { data, error } = await admin
    .from('direct_messages')
    .select('id, sender_role, body, created_at')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`Failed to load messages: ${error.message}`)
  return (data ?? []).map((m) => ({ id: m.id, senderRole: m.sender_role as DirectRole, body: m.body, createdAt: m.created_at }))
}

// Clears the viewer's unread dot once they've opened the thread.
export async function markDirectThreadRead(admin: Admin, thread: DirectThreadRow, viewer: DirectRole): Promise<void> {
  if (viewer === 'USER' && thread.customer_unread) {
    await admin.from('direct_threads').update({ customer_unread: false }).eq('id', thread.id)
  } else if (viewer === 'TIDYPRO' && thread.tidy_pro_unread) {
    await admin.from('direct_threads').update({ tidy_pro_unread: false }).eq('id', thread.id)
  }
}

// Sends one message. The customer's first message makes the thread; a Tidy Pro can only
// reply in one that exists. Doesn't notify anyone: the calling action does that.
// Callers must have checked who is signed in: `senderRole` must match the session.
export async function sendDirectMessage(
  admin: Admin,
  input: { customerId: string; tidyProId: string; senderRole: DirectRole; body: string }
): Promise<{ success: true; threadId: string } | { error: string }> {
  const { customerId, tidyProId, senderRole } = input
  const body = input.body.trim()
  if (!body) return { error: 'Message cannot be empty.' }
  if (body.length > MAX_LENGTH) return { error: 'Message is too long.' }
  if (customerId === tidyProId) return { error: 'You can’t message yourself.' }

  if (isHiddenFromCustomer(tidyProId, customerId)) return { error: TIDY_PRO_UNAVAILABLE_MESSAGE }
  if (await isBlockedBetween(admin, customerId, tidyProId)) return { error: BLOCKED_MESSAGE }

  const contactInfo = detectContactInfo(body)
  if (contactInfo) {
    await emailAdminContactInfoAttempt(admin, { direct: { customerId, tidyProId }, senderRole, body, kind: contactInfo })
    return { error: CONTACT_INFO_BLOCKED_MESSAGE }
  }

  let thread = await findDirectThread(admin, customerId, tidyProId)
  if (!thread) {
    if (senderRole !== 'USER') return { error: 'Conversation not found.' }
    const { data: tidyPro } = await admin.from('tidypro_profiles').select('id').eq('id', tidyProId).maybeSingle()
    if (!tidyPro) return { error: TIDY_PRO_UNAVAILABLE_MESSAGE }
    // Two first messages sent at once both land in the same thread.
    const { error } = await admin
      .from('direct_threads')
      .upsert({ customer_id: customerId, tidy_pro_id: tidyProId }, { onConflict: 'customer_id,tidy_pro_id', ignoreDuplicates: true })
    if (error) return { error: userFacingError(error) }
    thread = await findDirectThread(admin, customerId, tidyProId)
    if (!thread) return { error: 'Couldn’t start this conversation. Please try again.' }
  }

  const { data: inserted, error } = await admin
    .from('direct_messages')
    .insert({ thread_id: thread.id, sender_role: senderRole, body })
    .select('created_at')
    .single()
  if (error) return { error: userFacingError(error) }

  // The other side gets the unread dot. A new message brings an archived thread back.
  await admin
    .from('direct_threads')
    .update({
      last_message_at: inserted.created_at,
      customer_archived_at: null,
      ...(senderRole === 'USER' ? { tidy_pro_unread: true } : { customer_unread: true }),
    })
    .eq('id', thread.id)

  return { success: true, threadId: thread.id }
}

export type DirectThreadSummary = {
  threadId: string
  // The other person: the Tidy Pro for a customer, the customer for a Tidy Pro.
  otherId: string
  name: string
  photoUrl: string | null
  href: string
  unread: boolean
  archived: boolean
  lastMessage: { senderRole: DirectRole; body: string; at: string } | null
  lastMessageAt: string
}

// Every direct thread for the Messages list, most recent first.
export async function listDirectThreads(admin: Admin, viewer: DirectRole, profileId: string): Promise<DirectThreadSummary[]> {
  const { data: threads, error } = await admin
    .from('direct_threads')
    .select('id, customer_id, tidy_pro_id, customer_unread, tidy_pro_unread, customer_archived_at, last_message_at')
    .eq(viewer === 'USER' ? 'customer_id' : 'tidy_pro_id', profileId)
    .order('last_message_at', { ascending: false })
  if (error) throw new Error(`Failed to load messages: ${error.message}`)
  if (!threads || threads.length === 0) return []

  const otherIds = [...new Set(threads.map((t) => (viewer === 'USER' ? t.tidy_pro_id : t.customer_id)))]
  const threadIds = threads.map((t) => t.id)
  const [{ data: people }, { data: proPhotos }, { data: messages }] = await Promise.all([
    admin.from('profiles').select('id, first_name, last_name, photo_url').in('id', otherIds),
    viewer === 'USER' ? admin.from('tidypro_profiles').select('id, profile_photo_url').in('id', otherIds) : Promise.resolve({ data: [] }),
    admin.from('direct_messages').select('thread_id, sender_role, body, created_at').in('thread_id', threadIds).order('created_at', { ascending: true }),
  ])
  const personById = new Map((people ?? []).map((p) => [p.id, p]))
  const proPhotoById = new Map((proPhotos ?? []).map((p) => [p.id, p.profile_photo_url as string | null]))
  const lastByThread = new Map<string, { senderRole: DirectRole; body: string; at: string }>()
  for (const m of messages ?? []) lastByThread.set(m.thread_id, { senderRole: m.sender_role as DirectRole, body: m.body, at: m.created_at })

  return threads
    .filter((t) => viewer === 'TIDYPRO' || !isHiddenFromCustomer(t.tidy_pro_id, profileId))
    .map((t) => {
      const otherId = viewer === 'USER' ? t.tidy_pro_id : t.customer_id
      const person = personById.get(otherId)
      return {
        threadId: t.id,
        otherId,
        name: fullName(person, viewer === 'USER' ? 'Tidy Pro' : 'Customer'),
        photoUrl: viewer === 'USER' ? (proPhotoById.get(otherId) ?? null) : (person?.photo_url ?? null),
        href: viewer === 'USER' ? `/dashboard/messages/chat/${otherId}` : `/pro/messages/chat/${otherId}`,
        unread: viewer === 'USER' ? t.customer_unread : t.tidy_pro_unread,
        archived: viewer === 'USER' && t.customer_archived_at != null,
        lastMessage: lastByThread.get(t.id) ?? null,
        lastMessageAt: t.last_message_at,
      }
    })
}

// Direct threads with a message the viewer hasn't opened, for the Messages nav badge.
export async function countUnreadDirectThreads(admin: Admin, viewer: DirectRole, profileId: string): Promise<number> {
  const { count } = await admin
    .from('direct_threads')
    .select('id', { count: 'exact', head: true })
    .eq(viewer === 'USER' ? 'customer_id' : 'tidy_pro_id', profileId)
    .eq(viewer === 'USER' ? 'customer_unread' : 'tidy_pro_unread', true)
  return count ?? 0
}
