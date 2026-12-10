import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { flushCustomerTextQueue } from '@/lib/customerTextQueue'
import { runRequestResponseWindows } from '@/lib/requestResponseJobs'

// Reminds Tidy Pros to answer booking requests and ends the ones they let run out, so the
// customer can choose a replacement (lib/requestResponseJobs). Also sends customer texts
// held back during quiet hours, if they still apply (lib/customerTextQueue). Safe to run
// as often as you like. Runs every minute from the database (see 112_request_response_windows).
export async function GET(req: NextRequest) {
  const secret = req.headers.get('x-cron-secret')
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = createAdminClient()
  const requests = await runRequestResponseWindows(admin)
  const texts = await flushCustomerTextQueue(admin).catch((err) => {
    console.error('[Tydio] Sending held customer texts failed:', err)
    return { sent: 0, skipped: 0, failed: 1 }
  })
  return NextResponse.json({ ok: true, requests, texts })
}
