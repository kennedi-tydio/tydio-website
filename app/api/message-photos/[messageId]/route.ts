import { NextResponse } from 'next/server'
import { getSession } from '@/lib/auth/session'
import { isAdminAuthed } from '@/lib/auth/admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { MESSAGE_PHOTOS_BUCKET } from '@/lib/messagePhotos'

// The photo attached to a booking message, for the customer and Tidy Pro on that
// booking, or the admin. Streamed from the private bucket rather than redirected to a
// signed link, so the URL stays the same and the browser can keep its copy while the
// thread refreshes every few seconds.
export async function GET(_req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const { messageId } = await params
  const [session, adminAuthed] = await Promise.all([getSession(), isAdminAuthed()])
  if (!session && !adminAuthed) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()
  const { data: message } = await admin.from('booking_messages').select('booking_id, photo_path').eq('id', messageId).maybeSingle()
  if (!message?.photo_path) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (!adminAuthed) {
    const { data: booking } = await admin.from('bookings').select('user_id, tidy_pro_id').eq('id', message.booking_id).maybeSingle()
    const onBooking =
      (session?.role === 'USER' && booking?.user_id === session.profileId) ||
      (session?.role === 'TIDYPRO' && booking?.tidy_pro_id === session.profileId)
    // Same answer as a missing photo, so message ids can't be probed.
    if (!onBooking) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const { data: blob, error } = await admin.storage.from(MESSAGE_PHOTOS_BUCKET).download(message.photo_path)
  if (error || !blob) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return new NextResponse(blob, {
    headers: {
      'Content-Type': blob.type || 'image/jpeg',
      // Private: only this person's browser keeps it. A message's photo never changes.
      'Cache-Control': 'private, max-age=86400, immutable',
    },
  })
}
