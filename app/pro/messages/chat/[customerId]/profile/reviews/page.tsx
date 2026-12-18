import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { findDirectThread } from '@/lib/directMessages'
import { isBlockedBetween } from '@/lib/userBlocks'
import { loadCustomerReviewsForPro } from '@/lib/proCustomerProfile'
import CleanerReviewsView from '@/app/book/schedule/[cleanerId]/reviews/CleanerReviewsView'

export const metadata: Metadata = { title: 'Customer Reviews — Tydio' }

// Reviews other Tidy Pros left of a customer who messaged this Tidy Pro directly. Same
// access rule as the profile beside it.
export default async function ProDirectChatCustomerReviewsPage({ params }: { params: Promise<{ customerId: string }> }) {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') redirect('/login')

  const { customerId } = await params
  const admin = createAdminClient()

  const [thread, blocked] = await Promise.all([
    findDirectThread(admin, customerId, session.profileId),
    isBlockedBetween(admin, customerId, session.profileId),
  ])
  if (!thread) redirect('/pro/messages')
  if (blocked) redirect(`/pro/messages/chat/${customerId}`)

  const data = await loadCustomerReviewsForPro(admin, customerId)

  return <CleanerReviewsView {...data} backHref={`/pro/messages/chat/${customerId}/profile`} />
}
