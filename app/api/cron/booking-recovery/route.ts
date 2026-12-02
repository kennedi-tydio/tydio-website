import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { backfillRecoverySequences, runBookingRecovery } from '@/lib/bookingRecovery'

// Starts abandoned booking reminders and sends whichever are due. Safe to run as often
// as you like: each reminder is claimed before it goes out. Runs every 5 minutes from
// the database (see 106_booking_recovery).
//
// ?backfill=1 first starts reminders for every customer with an older unbooked cart
// (lib/bookingRecovery backfillRecoverySequences); add &dry=1 to only list who'd be
// included. Same secret either way.
export async function GET(req: NextRequest) {
  const secret = req.headers.get('x-cron-secret')
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = createAdminClient()
  if (req.nextUrl.searchParams.get('backfill') === '1') {
    const dryRun = req.nextUrl.searchParams.get('dry') === '1'
    const backfill = await backfillRecoverySequences(admin, { dryRun })
    if (dryRun) return NextResponse.json({ ok: true, dryRun: true, ...backfill })
    const result = await runBookingRecovery(admin)
    return NextResponse.json({ ok: true, backfill, ...result })
  }

  const result = await runBookingRecovery(admin)
  return NextResponse.json({ ok: true, ...result })
}
