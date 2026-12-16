-- Push notifications the admin schedules for a later date and time (/admin/push-notifications).
-- /api/cron/push-sends sends each one once it's due (lib/adminPushSend).
create table if not exists admin_push_scheduled_sends (
  id uuid primary key default gen_random_uuid(),
  -- 'all' / 'customers' / 'pros' are worked out when it goes out, so anyone who turns on
  -- push notifications in the meantime gets it. 'selected' sends to profile_ids.
  audience text not null check (audience in ('all', 'customers', 'pros', 'selected')),
  profile_ids uuid[] not null default '{}',
  title text not null,
  body text not null,
  url text not null default '/',
  send_at timestamptz not null,
  -- scheduled → sending (claimed by the cron) → sent / failed; or canceled by the admin.
  status text not null default 'scheduled' check (status in ('scheduled', 'sending', 'sent', 'failed', 'canceled')),
  -- People reached, devices reached, and people who couldn't be reached.
  sent_count integer not null default 0,
  device_count integer not null default 0,
  missed_count integer not null default 0,
  error text,
  -- When the cron claimed it, to spot a send that was cut off part way.
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check (audience <> 'selected' or cardinality(profile_ids) > 0)
);

create index if not exists admin_push_scheduled_sends_due_idx on admin_push_scheduled_sends (send_at) where status = 'scheduled';

alter table admin_push_scheduled_sends enable row level security;

SELECT cron.unschedule('tydio-push-sends')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'tydio-push-sends');
SELECT cron.schedule('tydio-push-sends', '* * * * *', $$SELECT public.run_scheduled_job('/api/cron/push-sends')$$);

NOTIFY pgrst, 'reload schema';
