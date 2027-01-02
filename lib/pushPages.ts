import type { PushAudience } from '@/lib/adminPush'

// Pages an admin push can open, listed on /admin/push-notifications. Left out: pages that
// need a particular booking, chat or quote, and steps in the middle of a flow.
// lib/pushPages.test.ts checks that every path is a real page.

export type PushPageGroup = 'customers' | 'pros' | 'anyone'
export type PushPage = { path: string; name: string; description: string }

export const PUSH_PAGE_GROUPS: { group: PushPageGroup; label: string; pages: PushPage[] }[] = [
  {
    group: 'customers',
    label: 'Customer pages',
    pages: [
      { path: '/dashboard', name: 'Home', description: 'Their Tidy Task list, where they start a booking.' },
      { path: '/dashboard/tidy-pros', name: 'Browse Tidy Pros', description: 'Tidy Pros near them. Customers who can’t book yet go to Home instead.' },
      { path: '/book', name: 'Book a Cleaning', description: 'The summary of the booking they’ve started. Goes to Home if they haven’t picked any tasks or a cleaning.' },
      { path: '/dashboard/bookings', name: 'Your Bookings', description: 'Their upcoming, past and recurring bookings.' },
      { path: '/dashboard/messages', name: 'Messages', description: 'Their chats with Tidy Pros.' },
      { path: '/dashboard/profile', name: 'Profile', description: 'Their account details and the settings menu.' },
      { path: '/dashboard/profile/addresses', name: 'Manage Addresses', description: 'Saved addresses and how to get in.' },
      { path: '/dashboard/profile/pets', name: 'Pets', description: 'The pets Tidy Pros should know about.' },
      { path: '/dashboard/profile/payment-methods', name: 'Payment Methods', description: 'Their saved cards.' },
      { path: '/dashboard/profile/notifications', name: 'Notifications', description: 'Turn texts, push and email on or off.' },
      { path: '/dashboard/profile/accessibility', name: 'Accessibility settings', description: 'Display settings, such as high contrast.' },
      { path: '/dashboard/profile/download-app', name: 'Download the app', description: 'How to add Tydio to their home screen.' },
    ],
  },
  {
    group: 'pros',
    label: 'Tidy Pro pages',
    pages: [
      { path: '/pro/dashboard', name: 'Dashboard', description: 'Their home page, with onboarding progress if they haven’t finished.' },
      { path: '/pro/bookings', name: 'Your Jobs', description: 'Booking requests, upcoming jobs and past jobs.' },
      { path: '/pro/messages', name: 'Messages', description: 'Their chats with customers, and their response time and rate.' },
      { path: '/pro/profile', name: 'Profile', description: 'Their account and the settings menu.' },
      { path: '/pro/profile/edit', name: 'Edit profile', description: 'Their photo, bio and cleaning photos.' },
      { path: '/pro/profile/preview', name: 'View as customer', description: 'How their profile looks to customers.' },
      { path: '/pro/profile/availability', name: 'Availability', description: 'The days and times they work.' },
      { path: '/pro/profile/services', name: 'Services Provided', description: 'The services they offer.' },
      { path: '/pro/profile/services/pricing', name: 'Standard & Deep Cleaning Prices', description: 'Their cleaning and add-on prices.' },
      { path: '/pro/profile/travel-distance', name: 'Travel Distance', description: 'How far they’ll travel to a job.' },
      { path: '/pro/profile/address', name: 'Manage Address', description: 'The address their travel distance is measured from.' },
      { path: '/pro/profile/payouts', name: 'Payout Methods', description: 'How they get paid, through Stripe.' },
      { path: '/pro/profile/insurance', name: 'Insurance', description: 'Add or update their liability insurance.' },
      { path: '/pro/onboarding/setup/background-check', name: 'Background Check', description: 'Start their background check. Goes to their dashboard once it’s submitted.' },
      { path: '/pro/profile/notifications', name: 'Notifications', description: 'Turn texts, push and email on or off.' },
      { path: '/pro/profile/accessibility', name: 'Accessibility settings', description: 'Display settings, such as high contrast.' },
      { path: '/pro/profile/download-app', name: 'Download the app', description: 'How to add Tydio to their home screen.' },
    ],
  },
  {
    group: 'anyone',
    label: 'Pages for everyone',
    pages: [
      { path: '/', name: 'Tydio website', description: 'The public homepage. This is used if you leave the box empty.' },
      { path: '/faq', name: 'FAQ', description: 'Help and common questions.' },
      { path: '/terms', name: 'Terms and Conditions', description: 'The current Terms.' },
      { path: '/privacy', name: 'Privacy Policy', description: 'The current Privacy Policy.' },
      { path: '/accessibility', name: 'Accessibility statement', description: 'Tydio’s accessibility statement.' },
    ],
  },
]

const sentTo = (url: string) => url.trim().split(/[?#]/)[0].replace(/(.)\/+$/, '$1') || '/'

export function findPushPage(url: string): { page: PushPage; group: PushPageGroup } | null {
  const path = sentTo(url)
  for (const { group, pages } of PUSH_PAGE_GROUPS) {
    const page = pages.find((p) => p.path === path)
    if (page) return { page, group }
  }
  return null
}

// Page groups that work for the people being sent to.
export function groupsForAudience(audience: PushAudience): PushPageGroup[] {
  if (audience === 'customers') return ['customers', 'anyone']
  if (audience === 'pros') return ['pros', 'anyone']
  return ['customers', 'pros', 'anyone']
}

// A problem with the chosen page worth pointing out before sending, or null. `roles` is
// who the push is going to.
export function pushPageWarning(url: string, roles: { customers: boolean; pros: boolean }): string | null {
  const found = findPushPage(url)
  if (!found) return 'This page isn’t in the list below. Check the spelling, or people may get a "not found" page.'
  if (found.group === 'customers' && roles.pros) return 'This is a customer page. Tidy Pros who tap it will go to their dashboard instead.'
  if (found.group === 'pros' && roles.customers) return 'This is a Tidy Pro page. Customers who tap it will go to their Home page instead.'
  return null
}
