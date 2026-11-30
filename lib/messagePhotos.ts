import type { createAdminClient } from '@/lib/supabase/admin'
import { stripImageMetadata } from '@/lib/tidyProPortfolio'
import { extensionForType } from '@/lib/uploadExtension'

type Admin = ReturnType<typeof createAdminClient>

// Private (migration 102): a photo sent in a booking's messages can show the
// inside of a home, so it is only served through /api/message-photos/<id>,
// which checks the viewer is on the booking. Files live under
// "<booking id>/<uuid>.<ext>" and go with the customer's account.
export const MESSAGE_PHOTOS_BUCKET = 'message-photos'

export const MESSAGE_PHOTO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
export const MESSAGE_PHOTO_MAX_BYTES = 10 * 1024 * 1024

// Where the two people on a booking (and the admin) load a message's photo.
// The same for the life of the message, so the thread's 4-second refresh
// doesn't reload the image the way a freshly signed URL would.
export function messagePhotoUrl(messageId: string): string {
  return `/api/message-photos/${messageId}`
}

// Checks the photo from the form, strips its metadata (a phone photo's GPS
// tags would give away where it was taken), and saves it. Returns the path.
export async function storeMessagePhoto(admin: Admin, bookingId: string, file: unknown): Promise<{ path: string } | { error: string }> {
  if (!(file instanceof File) || file.size === 0) return { error: 'Please choose a photo.' }
  if (!MESSAGE_PHOTO_TYPES.includes(file.type)) return { error: 'Please choose a JPG, PNG, or WEBP photo.' }
  if (file.size > MESSAGE_PHOTO_MAX_BYTES) return { error: 'That photo is too large. Please choose one under 10MB.' }

  const contentType = file.type === 'image/jpg' ? 'image/jpeg' : file.type
  let body: Buffer
  try {
    body = await stripImageMetadata(Buffer.from(await file.arrayBuffer()), contentType)
  } catch {
    return { error: 'That photo couldn’t be read. Please choose a different one.' }
  }

  const path = `${bookingId}/${crypto.randomUUID()}.${extensionForType(contentType)}`
  const { error } = await admin.storage.from(MESSAGE_PHOTOS_BUCKET).upload(path, body, { contentType })
  if (error) {
    console.error('[Tydio] Message photo upload failed:', error)
    return { error: 'The photo didn’t upload. Check your connection and try again.' }
  }
  return { path }
}

export async function removeMessagePhoto(admin: Admin, path: string): Promise<void> {
  const { error } = await admin.storage.from(MESSAGE_PHOTOS_BUCKET).remove([path])
  if (error) console.error('[Tydio] Removing message photo failed:', path, error)
}

// What a message reads as in a Messages list preview: a photo sent without a
// caption has no text of its own.
export function messagePreviewText(m: { body: string; photo_path?: string | null }): string {
  return m.body || (m.photo_path ? 'Sent a photo' : '')
}
