import type { SupabaseClient } from '@supabase/supabase-js'

// Recurring admin reviews (migration 111). Each key is due again REVIEW_EVERY_DAYS after it
// was last marked reviewed.

export const REVIEW_EVERY_DAYS = 30
export const RECOVERY_MESSAGES_REVIEW = 'recovery_messages'

const DAY_MS = 24 * 60 * 60 * 1000

export type ReviewReminder = {
  reviewedAt: string
  dueAt: string
  due: boolean
  daysOverdue: number
}

export function reviewReminder(reviewedAt: string, now = Date.now()): ReviewReminder {
  const dueMs = new Date(reviewedAt).getTime() + REVIEW_EVERY_DAYS * DAY_MS
  return {
    reviewedAt,
    dueAt: new Date(dueMs).toISOString(),
    due: now >= dueMs,
    daysOverdue: Math.max(0, Math.floor((now - dueMs) / DAY_MS)),
  }
}

// Null when the table or row is missing (migration not applied), so the page still loads.
export async function loadReviewReminder(admin: SupabaseClient, key: string): Promise<ReviewReminder | null> {
  const { data, error } = await admin.from('admin_review_reminders').select('reviewed_at').eq('key', key).maybeSingle()
  if (error) {
    console.error(`[Tydio] Loading review reminder ${key} failed:`, error.message)
    return null
  }
  return data ? reviewReminder(data.reviewed_at) : null
}
