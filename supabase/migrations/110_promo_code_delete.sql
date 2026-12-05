-- ─────────────────────────────────────────────────────────
-- 110: Deleting promo codes from /admin/promo-codes.
--
-- A deleted code is kept (bookings that used it still point at it, for the
-- discount history) but can no longer be applied, is hidden from the admin, and
-- its name is free: the unique index on lower(code) now only covers codes that
-- aren't deleted, so a new code can reuse the name.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

alter table promo_codes add column if not exists deleted_at timestamptz;

drop index if exists promo_codes_code_lower_unique;
create unique index if not exists promo_codes_code_lower_unique on promo_codes (lower(code)) where deleted_at is null;
