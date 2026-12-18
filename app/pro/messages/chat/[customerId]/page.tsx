import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { findDirectThread, loadCustomerSummary, loadDirectMessages, markDirectThreadRead } from '@/lib/directMessages'
import { isBlockedBetween } from '@/lib/userBlocks'
import DirectChatView from '@/app/components/DirectChatView'

export const metadata: Metadata = { title: 'Messages — Tydio' }

// A Tidy Pro's direct chat with a customer who messaged them from their profile, with no
// booking (lib/directMessages.ts). Only the customer can start one, so there's nothing
// here until they have.
export default async function ProDirectChatPage({ params }: { params: Promise<{ customerId: string }> }) {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') redirect('/login')

  const { customerId } = await params
  const admin = createAdminClient()

  const thread = await findDirectThread(admin, customerId, session.profileId)
  if (!thread) redirect('/pro/messages')

  const [customer, blocked, messages] = await Promise.all([
    loadCustomerSummary(admin, customerId),
    isBlockedBetween(admin, customerId, session.profileId),
    loadDirectMessages(admin, thread.id),
    markDirectThreadRead(admin, thread, 'TIDYPRO'),
  ])

  return (
    <DirectChatView
      viewer="TIDYPRO"
      otherId={customerId}
      otherName={customer?.name ?? 'Customer'}
      otherPhotoUrl={customer?.photoUrl ?? null}
      messages={messages}
      backHref="/pro/messages"
      profileHref={blocked ? null : `/pro/messages/chat/${customerId}/profile`}
      blocked={blocked}
    />
  )
}
