-- ─────────────────────────────────────────────────────────
-- 118_home_access_instructions
--
-- Home Access Instructions (lib/homeAccess.ts): the booking review
-- step asks how the Tidy Pro gets in (one or more methods, with
-- instructions for lockbox / keypad / spare key / concierge / other)
-- and whether someone will be home. The free-text
-- entry_instructions stays as optional extra notes.
--
--   entry_methods         text[]  method keys
--   entry_method_details  jsonb   { method: instructions } (codes, key spots)
--   occupancy             text    yes | no | partial | unsure
--
-- Saved addresses keep methods + details for next time (no occupancy:
-- that's per booking). All nullable: bookings made before this have
-- nulls and show their free text exactly as before.
--
-- The details are shown to a Tidy Pro only by the app's own check
-- (canSeeAccessDetails); every read goes through the service role.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

ALTER TABLE public.booking_drafts
  ADD COLUMN IF NOT EXISTS entry_methods text[],
  ADD COLUMN IF NOT EXISTS entry_method_details jsonb,
  ADD COLUMN IF NOT EXISTS occupancy text;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS entry_methods text[],
  ADD COLUMN IF NOT EXISTS entry_method_details jsonb,
  ADD COLUMN IF NOT EXISTS occupancy text;

ALTER TABLE public.recurring_bookings
  ADD COLUMN IF NOT EXISTS entry_methods text[],
  ADD COLUMN IF NOT EXISTS entry_method_details jsonb,
  ADD COLUMN IF NOT EXISTS occupancy text;

ALTER TABLE public.booking_quote_requests
  ADD COLUMN IF NOT EXISTS entry_methods text[],
  ADD COLUMN IF NOT EXISTS entry_method_details jsonb,
  ADD COLUMN IF NOT EXISTS occupancy text;

ALTER TABLE public.user_addresses
  ADD COLUMN IF NOT EXISTS entry_methods text[],
  ADD COLUMN IF NOT EXISTS entry_method_details jsonb;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['booking_drafts', 'bookings', 'recurring_bookings', 'booking_quote_requests'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = t || '_occupancy_check'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (occupancy IS NULL OR occupancy IN (''yes'', ''no'', ''partial'', ''unsure''))',
        t, t || '_occupancy_check'
      );
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
