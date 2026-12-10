import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { askAnotherState, getAskAnotherOptions, loadAskAnotherBooking } from '@/lib/askAnotherTidyPro'
import { readSnapshot } from '@/lib/fullServiceBooking'
import AskAnotherPickerView from './AskAnotherPickerView'

export const metadata: Metadata = { title: 'Ask another Tidy Pro — Tydio' }

export default async function AskAnotherPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const session = await getSession()
  if (!session || session.role !== 'USER') redirect('/login')

  const { bookingId } = await params
  const admin = createAdminClient()

  const booking = await loadAskAnotherBooking(admin, bookingId, session.profileId)
  if (!booking) redirect('/dashboard/messages')
  if (!(await askAnotherState(admin, booking))) redirect(`/dashboard/messages/${bookingId}`)

  const { options, paidTotal } = await getAskAnotherOptions(admin, booking)

  return (
    <AskAnotherPickerView
      bookingId={booking.id}
      waitingOn={(booking.tidy_pro_name ?? 'Your Tidy Pro').split(' ')[0]}
      scheduledDate={booking.scheduled_date}
      scheduledTime={booking.scheduled_time}
      paidTotal={paidTotal}
      pricedPerTidyPro={readSnapshot(booking.full_service) != null}
      options={options}
    />
  )
}
