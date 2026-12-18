-- ─────────────────────────────────────────────────────────
-- 117_direct_messages
--
-- A customer can message a Tidy Pro from the Message button on
-- the Tidy Pro's profile, before (or without) any booking
-- (lib/directMessages.ts). Booking chats stay in booking_messages.
--
-- direct_threads: one conversation per customer + Tidy Pro pair,
-- made when the customer sends the first message. Only the
-- customer can start one; the Tidy Pro can then reply.
--   customer_unread / tidy_pro_unread: that side has a message
--     they haven't opened yet (the teal dot and nav badge).
--   customer_archived_at: the customer archived it from Messages;
--     a newer message brings it back to the inbox.
--   last_message_at: for sorting the Messages lists.
--
-- direct_messages: the messages, text only.
--
-- Both go with either person's account (ON DELETE CASCADE).
-- Read and written by the server only: RLS is on with no policies.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS direct_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tidy_pro_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  customer_unread boolean NOT NULL DEFAULT false,
  tidy_pro_unread boolean NOT NULL DEFAULT false,
  customer_archived_at timestamptz,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, tidy_pro_id),
  CHECK (customer_id <> tidy_pro_id)
);

CREATE INDEX IF NOT EXISTS direct_threads_tidy_pro_idx ON direct_threads (tidy_pro_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES direct_threads(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('USER', 'TIDYPRO')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS direct_messages_thread_created_idx ON direct_messages (thread_id, created_at);

ALTER TABLE direct_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE direct_messages ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
