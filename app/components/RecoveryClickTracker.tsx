'use client'

import { useEffect } from 'react'

// Abandoned booking reminder emails link to the home page with ?rc=<token> and
// utm_content=<button> (lib/bookingRecovery recoveryEmailLink). This counts the click,
// then takes the token out of the address bar so a refresh or a shared link doesn't
// count it again. The UTM tags are left for PostHog's pageview.
export default function RecoveryClickTracker() {
  useEffect(() => {
    const url = new URL(window.location.href)
    const token = url.searchParams.get('rc')
    if (!token) return
    const cta = url.searchParams.get('utm_content')
    const body = JSON.stringify({ t: token, cta })
    const sent = navigator.sendBeacon?.('/api/recovery/click', new Blob([body], { type: 'application/json' }))
    if (!sent) {
      fetch('/api/recovery/click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
    }
    url.searchParams.delete('rc')
    window.history.replaceState(window.history.state, '', url.toString())
  }, [])

  return null
}
