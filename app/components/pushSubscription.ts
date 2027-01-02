import { useEffect, useState, useSyncExternalStore } from 'react'
import { getPushDeviceStatusAction, setPushConsentAction, subscribeToPushAction } from '@/app/actions/notificationConsent'
import { userFacingError } from '@/lib/userFacingError'
import { createDeviceFlag } from './deviceFlag'

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

function getStandaloneSnapshot(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

function getStandaloneServerSnapshot(): boolean {
  return false
}

function subscribeToStandaloneChange(callback: () => void): () => void {
  const mql = window.matchMedia('(display-mode: standalone)')
  mql.addEventListener('change', callback)
  return () => mql.removeEventListener('change', callback)
}

// SSR-safe read of whether the app is running installed/standalone (added
// to the home screen) rather than in a regular browser tab — the only
// reliable signal available for "did they install the PWA."
export function useIsStandalone(): boolean {
  return useSyncExternalStore(subscribeToStandaloneChange, getStandaloneSnapshot, getStandaloneServerSnapshot)
}

function getPermissionSnapshot(): NotificationPermission | null {
  return typeof Notification === 'undefined' ? null : Notification.permission
}

function getPermissionServerSnapshot(): NotificationPermission | null {
  return null
}

// The page changes permission only through requestPermission, after which the
// callers refresh, so there's nothing to listen to.
function subscribeToPermissionChange(): () => void {
  return () => {}
}

// The browser's notification permission, or null on the server and where
// notifications aren't available.
export function useNotificationPermission(): NotificationPermission | null {
  return useSyncExternalStore(subscribeToPermissionChange, getPermissionSnapshot, getPermissionServerSnapshot)
}

// This device's push subscription, made or renewed if needed. An existing one is
// reused when the server knows it, which is how a second account on the phone
// connects: iOS can refuse a fresh subscribe() that no tap led to. One the server
// doesn't know was turned off or dropped as dead (lib/push.ts), so it's replaced.
async function currentSubscription(publicKey: string): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.ready
  const existing = await registration.pushManager.getSubscription()
  if (existing) {
    const status = await getPushDeviceStatusAction(existing.endpoint)
    if ('error' in status) throw new Error(status.error)
    if (status.thisAccount || status.otherAccount) return existing
    await existing.unsubscribe()
  }
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  })
}

// Requests browser permission, subscribes via the service worker, and
// records both the subscription and the consent flag. Used by both the
// first-login consent modal and the Profile notifications settings page
// so the subscribe flow only lives in one place.
// On a second device for an account that's already opted in, a refused
// permission prompt shouldn't turn push off for the account's other devices,
// so callers pass declineOnRefusal: false there.
export async function enablePushNotifications({ declineOnRefusal = true } = {}): Promise<{ success: true } | { error: string }> {
  if (typeof window === 'undefined') return { error: 'Push notifications are not supported on this device.' }
  // Push is only offered in the installed app: iOS has no push in a browser
  // tab at all, and keeping every platform the same avoids subscribing a
  // tab the person later closes for good.
  if (!getStandaloneSnapshot()) return { error: 'Add Tydio to your home screen first, then open it from there.' }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { error: 'Push notifications are not supported on this device.' }
  }

  // Already allowed: don't ask again, since iOS can refuse a request no tap led to.
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (permission !== 'granted') {
    if (declineOnRefusal) await setPushConsentAction('declined')
    return { error: 'Permission was not granted.' }
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!publicKey) return { error: 'Push is not configured.' }

  try {
    const subscription = await currentSubscription(publicKey)
    const result = await subscribeToPushAction({
      endpoint: subscription.endpoint,
      keys: {
        p256dh: btoa(String.fromCharCode(...new Uint8Array(subscription.getKey('p256dh')!))),
        auth: btoa(String.fromCharCode(...new Uint8Array(subscription.getKey('auth')!))),
      },
    })
    if ('error' in result) return result

    await setPushConsentAction('opted_in')
    return { success: true }
  } catch (err) {
    return { error: userFacingError(err, 'Could not enable push notifications.') }
  }
}

// "Not on this device" answer to the new-device push prompt, so it isn't
// asked again here while the account stays opted in elsewhere.
const pushPromptFlag = createDeviceFlag('tydio:push-prompt-dismissed')
export const dismissDevicePushPrompt = pushPromptFlag.set
export const useDevicePushPromptDismissed = pushPromptFlag.useFlag

// "Not now" on the reconnect prompt: asks again on their next visit.
const pushReconnectFlag = createDeviceFlag('tydio:push-reconnect-snoozed', 'session')
export const snoozePushReconnect = pushReconnectFlag.set
export const usePushReconnectSnoozed = pushReconnectFlag.useFlag

// The server action removes every stored subscription for this account, which is
// what stops its pushes. The browser's own subscription is then dropped too,
// unless the person's other account (customer / Tidy Pro) still uses it.
export async function disablePushNotifications(): Promise<{ success: true } | { error: string }> {
  const result = await setPushConsentAction('declined')
  if ('error' in result) return result
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    const subscription = await registration?.pushManager?.getSubscription()
    if (subscription) {
      const status = await getPushDeviceStatusAction(subscription.endpoint)
      if (!('error' in status) && !status.otherAccount) await subscription.unsubscribe()
    }
  } catch {
    // Sends have already stopped; a leftover browser subscription is harmless.
  }
  return result
}

// Whether this device is subscribed for the signed-in account. A subscription
// held by the browser isn't enough: it may only be saved for the person's other
// account. Null while checking, if the check fails, or when push isn't available
// here (e.g. not installed on iOS).
export function useDevicePushSubscribed(enabled: boolean): boolean | null {
  const [subscribed, setSubscribed] = useState<boolean | null>(null)
  useEffect(() => {
    if (!enabled || !('serviceWorker' in navigator) || !('PushManager' in window)) return
    let cancelled = false
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then(async (subscription) => {
        if (!subscription) return false
        const status = await getPushDeviceStatusAction(subscription.endpoint)
        return 'error' in status ? null : status.thisAccount
      })
      .then((result) => {
        if (!cancelled) setSubscribed(result)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [enabled])
  return subscribed
}
