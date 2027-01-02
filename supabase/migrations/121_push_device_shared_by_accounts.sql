-- ─────────────────────────────────────────────────────────
-- 121_push_device_shared_by_accounts
--
-- Someone with both a customer and a Tidy Pro account uses one
-- installed app, so both accounts get the same push endpoint.
-- endpoint was unique on its own, so turning push on for one
-- account took the device away from the other. Now a device can
-- be saved once per account (subscribeToPushAction upserts on
-- endpoint + profile_id, so deploy the code together with this).
-- ─────────────────────────────────────────────────────────

BEGIN;

ALTER TABLE push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_endpoint_key;
ALTER TABLE push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_endpoint_profile_key;
ALTER TABLE push_subscriptions ADD CONSTRAINT push_subscriptions_endpoint_profile_key UNIQUE (endpoint, profile_id);

COMMIT;

NOTIFY pgrst, 'reload schema';
