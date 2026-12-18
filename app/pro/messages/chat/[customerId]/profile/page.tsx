import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { findDirectThread } from '@/lib/directMessages'
import { isBlockedBetween } from '@/lib/userBlocks'
import { loadCustomerProfileForPro } from '@/lib/proCustomerProfile'
import CustomerProfileView from '@/app/pro/bookings/[bookingId]/customer/CustomerProfileView'

export const metadata: Metadata = { title: 'Customer Profile — Tydio' }

// A customer's profile, opened from a direct chat they started with this Tidy Pro (no
// booking). Only open while that chat exists and neither has blocked the other.
export default async function ProDirectChatCustomerProfilePage({ params }: { params: Promise<{ customerId: string }> }) {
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

  const profile = await loadCustomerProfileForPro(admin, customerId)

  return <CustomerProfileView {...profile} reviewsHref={`/pro/messages/chat/${customerId}/profile/reviews`} />
}
