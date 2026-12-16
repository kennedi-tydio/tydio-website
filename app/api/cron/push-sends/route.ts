import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { runScheduledAdminPushes } from '@/lib/adminPushSend'

// Sends push notifications the admin scheduled on /admin/push-notifications once they're due.
// Safe to run as often as you like: each send is claimed before it goes out. Runs every
// minute from the database (see 115_scheduled_admin_pushes).
export async function GET(req: NextRequest) {
  const secret = req.headers.get('x-cron-secret')
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const result = await runScheduledAdminPushes(createAdminClient())
  return NextResponse.json({ ok: true, ...result })
}
