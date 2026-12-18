import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadCustomerProfileForPro } from '@/lib/proCustomerProfile'
import CustomerProfileView from './CustomerProfileView'

export const metadata: Metadata = { title: 'Customer Profile — Tydio' }

// Reached through a booking rather than a customer id, so a Tidy Pro can only
// open the profile of someone who has actually booked them. Customers who messaged
// them without a booking have their own route (/pro/messages/chat/[customerId]/profile).
export default async function ProCustomerProfilePage({
  params,
}: {
  params: Promise<{ bookingId: string }>
}) {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') redirect('/login')

  const { bookingId } = await params

  const admin = createAdminClient()

  const { data: booking, error } = await admin
    .from('bookings')
    .select('user_id')
    .eq('id', bookingId)
    .eq('tidy_pro_id', session.profileId)
    .maybeSingle()

  if (error) throw new Error(`Failed to load booking: ${error.message}`)
  if (!booking) redirect('/pro/bookings')

  const profile = await loadCustomerProfileForPro(admin, booking.user_id)

  return <CustomerProfileView {...profile} reviewsHref={`/pro/bookings/${bookingId}/customer/reviews`} />
}
