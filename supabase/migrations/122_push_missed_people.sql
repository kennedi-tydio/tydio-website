-- Who a scheduled admin push didn't reach, and why (/admin/push-notifications):
-- [{ "profileId": uuid, "reason": "gone" | "refused" | "busy" | "network" | "removed" }].
-- Names are looked up when shown, so nothing personal is kept after an account is deleted.
-- Null for pushes sent before this, which only have missed_count.
alter table admin_push_scheduled_sends add column if not exists missed jsonb;

NOTIFY pgrst, 'reload schema';
