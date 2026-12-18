import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { findDirectThread, loadDirectMessages, loadMessageableTidyPro, markDirectThreadRead } from '@/lib/directMessages'
import { isBlockedBetween } from '@/lib/userBlocks'
import DirectChatView from '@/app/components/DirectChatView'

export const metadata: Metadata = { title: 'Messages — Tydio' }

// Only back to Tidy Pro search or a Tidy Pro's profile, so the link can't send the
// customer off the site.
function safeBackHref(back: string | undefined): string | null {
  return back && /^\/book\/schedule(\/|\?|$)/.test(back) ? back : null
}

// The customer's direct chat with a Tidy Pro, opened from the Message button on the Tidy
// Pro's profile. No booking needed. The thread is only made when the first message is
// sent (lib/directMessages.ts), so opening this and leaving makes nothing.
export default async function CustomerDirectChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ tidyProId: string }>
  // back: the profile page the customer came from, with its query string.
  searchParams: Promise<{ back?: string }>
}) {
  const session = await getSession()
  if (!session || session.role !== 'USER') redirect('/login')

  const [{ tidyProId }, { back }] = await Promise.all([params, searchParams])
  const admin = createAdminClient()

  const tidyPro = await loadMessageableTidyPro(admin, session.profileId, tidyProId)
  if (!tidyPro) redirect('/dashboard/messages')

  const [thread, blocked] = await Promise.all([
    findDirectThread(admin, session.profileId, tidyProId),
    isBlockedBetween(admin, session.profileId, tidyProId),
  ])
  const [messages] = await Promise.all([
    thread ? loadDirectMessages(admin, thread.id) : Promise.resolve([]),
    thread ? markDirectThreadRead(admin, thread, 'USER') : null,
  ])

  const profileHref = `/book/schedule/${tidyProId}?from=browse`

  return (
    <DirectChatView
      viewer="USER"
      otherId={tidyProId}
      otherName={tidyPro.name}
      otherPhotoUrl={tidyPro.photoUrl}
      messages={messages}
      backHref={safeBackHref(back) ?? '/dashboard/messages'}
      profileHref={blocked ? null : profileHref}
      blocked={blocked}
    />
  )
}
