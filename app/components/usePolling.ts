'use client'

import { useEffect, useState } from 'react'
import { useRouter } from './NavigationSpinner'

// Reloads the page's server data every `intervalMs` while someone is looking at
// it, standing in for a realtime subscription. Stops while the tab is hidden or
// the phone is locked (no battery, data or database load for a page nobody is
// watching) and while offline, then catches up straight away on coming back.
export function usePollingRefresh(intervalMs: number, enabled = true): void {
  const router = useRouter()

  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setInterval> | undefined

    function stop() {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
    }
    function start() {
      stop()
      timer = setInterval(() => {
        if (navigator.onLine) router.refresh()
      }, intervalMs)
    }
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        router.refresh()
        start()
      } else {
        stop()
      }
    }
    function onOnline() {
      if (document.visibilityState === 'visible') router.refresh()
    }

    if (document.visibilityState === 'visible') start()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('online', onOnline)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('online', onOnline)
    }
  }, [enabled, intervalMs, router])
}

// Storage signs a new, different URL for the same photo on every request, so a
// polled page would download each photo again every few seconds. This keeps the
// first URL for each path while the set of photos is unchanged, swapping to fresh
// ones well before the old signatures (an hour, lib/customerTaskPhotos) run out.
const KEEP_SIGNED_URLS_MS = 45 * 60 * 1000

function sameKeys(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a)
  return aKeys.length === Object.keys(b).length && aKeys.every((k) => k in b)
}

export function useStableSignedUrls(fresh: Record<string, string>): Record<string, string> {
  const [kept, setKept] = useState(fresh)
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), KEEP_SIGNED_URLS_MS)
    return () => clearTimeout(timer)
  }, [kept])

  if (expired || !sameKeys(kept, fresh)) {
    setKept(fresh)
    setExpired(false)
    return fresh
  }
  return kept
}
