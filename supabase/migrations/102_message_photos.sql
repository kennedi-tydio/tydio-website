-- ─────────────────────────────────────────────────────────
-- 102_message_photos
--
-- Customers and Tidy Pros can attach a photo to a message in a
-- booking's thread. The photo can show the inside of a home, so
-- the bucket is private: files are only read by the server and
-- served to the two people on the booking (and the admin) through
-- /api/message-photos/<message id>, which checks who is asking.
--
-- Files live under "<booking id>/<uuid>.<ext>" and go with the
-- customer's account (lib/accountDeletion.ts). A message with a
-- photo may have an empty body (no caption).
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

ALTER TABLE booking_messages ADD COLUMN IF NOT EXISTS photo_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'message-photos',
  'message-photos',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
