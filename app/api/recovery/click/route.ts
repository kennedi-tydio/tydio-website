import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isRecoveryCta, recordRecoveryClick } from '@/lib/bookingRecovery'

// Counts a tap on an abandoned booking reminder. The service worker posts here with
// ?t=<token> when a reminder push is tapped (public/sw.js); the home page posts
// { t, cta } when someone arrives from a reminder email's button
// (app/components/RecoveryClickTracker). The token alone identifies the reminder, so
// no sign-in is needed, and an unknown one is ignored.
export async function POST(req: NextRequest) {
  let token = req.nextUrl.searchParams.get('t')
  let cta: unknown = token ? 'push' : null
  if (!token) {
    const body = await req.json().catch(() => null)
    token = typeof body?.t === 'string' ? body.t : null
    cta = body?.cta
  }
  if (!token || !isRecoveryCta(cta)) return new NextResponse(null, { status: 204 })

  await recordRecoveryClick(createAdminClient(), token, cta).catch((err) => console.error('[Tydio] Recovery click failed:', err))
  return new NextResponse(null, { status: 204 })
}
