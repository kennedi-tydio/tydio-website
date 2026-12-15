-- Promo code emails the admin schedules for a later date and time (/admin/promo-codes).
-- /api/cron/promo-sends sends each one once it's due (lib/promoCodeSend).
create table if not exists promo_code_scheduled_sends (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references promo_codes(id) on delete cascade,
  -- The customers picked when it was scheduled. Checked again at send time, so anyone
  -- banned or no longer a customer by then is skipped.
  profile_ids uuid[] not null check (cardinality(profile_ids) > 0),
  message text not null default '',
  send_at timestamptz not null,
  -- scheduled → sending (claimed by the cron) → sent / failed; or canceled by the admin.
  status text not null default 'scheduled' check (status in ('scheduled', 'sending', 'sent', 'failed', 'canceled')),
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  error text,
  -- When the cron claimed it, to spot a send that was cut off part way.
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists promo_code_scheduled_sends_due_idx on promo_code_scheduled_sends (send_at) where status = 'scheduled';

alter table promo_code_scheduled_sends enable row level security;

SELECT cron.unschedule('tydio-promo-sends')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'tydio-promo-sends');
SELECT cron.schedule('tydio-promo-sends', '* * * * *', $$SELECT public.run_scheduled_job('/api/cron/promo-sends')$$);

NOTIFY pgrst, 'reload schema';
