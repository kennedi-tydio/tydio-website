-- ─────────────────────────────────────────────────────────
-- 117_backfill_accept_times
--
-- Before migration 116 nothing recorded when a Tidy Pro accepted
-- a request, so the three accepts made before then had no
-- bookings.responded_at and were left out of their average
-- response time (lib/responseStats). Their times were recovered
-- on 2026-12-17 from the customer's "Booking confirmed" /
-- "<name> accepted your booking request!" email and text, sent
-- the moment the request was accepted (Brevo and Twilio logs):
--
--   07b88f01  Charonda   sent 16:34:44, accepted 16:38:59 (Nov 17)
--   569aebeb  Kennedi (Test)  sent 04:41:20, accepted 04:44:12 (Nov 23)
--   05962060  LaShauna   sent 00:01:40, accepted 00:11:22 (Nov 24)
--
-- Only sets a time that's still missing. Safe to re-run.
-- ─────────────────────────────────────────────────────────

UPDATE bookings b
SET responded_at = v.at::timestamptz
FROM (VALUES
  ('07b88f01-5083-4490-b0f3-7c216d1961b3'::uuid, '2026-11-17 16:38:59.678+00'),
  ('569aebeb-4fa1-4464-80e7-4838eeb080b3'::uuid, '2026-11-23 04:44:12+00'),
  ('05962060-54e6-4416-81e3-64ed220a8122'::uuid, '2026-11-24 00:11:22+00')
) AS v(id, at)
WHERE b.id = v.id
  AND b.responded_at IS NULL
  AND b.decision_status = 'accepted';
