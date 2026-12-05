'use server'

import { revalidatePath } from 'next/cache'
import { isAdminAuthed } from '@/lib/auth/admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { RECOVERY_MESSAGES_REVIEW } from '@/lib/adminReviewReminders'

// Starts the 30 days over until the Message versions card asks for another review.
export async function markRecoveryMessagesReviewedAction(): Promise<{ error?: string }> {
  if (!(await isAdminAuthed())) return { error: 'Unauthorized' }
  const { error } = await createAdminClient()
    .from('admin_review_reminders')
    .upsert({ key: RECOVERY_MESSAGES_REVIEW, reviewed_at: new Date().toISOString() })
  if (error) return { error: error.message }
  revalidatePath('/admin/abandoned-carts')
  return {}
}
