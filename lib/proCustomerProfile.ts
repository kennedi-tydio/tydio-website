import type { createAdminClient } from '@/lib/supabase/admin'
import { loadCustomerPetsWithPhotos, type CustomerPetWithPhoto } from '@/lib/customerPetsData'
import { listReviewsOfCustomer } from '@/lib/cleanerReviews'

type Admin = ReturnType<typeof createAdminClient>

function customerName(p: { first_name: string | null; last_name: string | null } | null): string {
  return [p?.first_name, p?.last_name].filter(Boolean).join(' ') || 'Customer'
}

// What a Tidy Pro sees on a customer's profile. Callers check first that the Tidy Pro may
// see it: a booking between them, or a direct chat the customer started (and no block).
export async function loadCustomerProfileForPro(admin: Admin, customerId: string): Promise<{
  name: string
  photoUrl: string | null
  bio: string | null
  preferences: string | null
  pets: CustomerPetWithPhoto[]
  hasNoPets: boolean
  memberSince: string | null
  rating: number
  reviewCount: number
}> {
  const [{ data: customer }, { data: reviews }, pets] = await Promise.all([
    admin.from('profiles').select('first_name, last_name, photo_url, has_no_pets, created_at, bio, cleaning_preferences').eq('id', customerId).maybeSingle(),
    admin.from('cleaner_reviews_of_customers').select('customer_rating').eq('customer_id', customerId).not('customer_rating', 'is', null),
    loadCustomerPetsWithPhotos(admin, customerId),
  ])

  const ratings = (reviews ?? []).flatMap((r) => (r.customer_rating != null ? [r.customer_rating] : []))
  const rating = ratings.length > 0 ? ratings.reduce((sum, r) => sum + r, 0) / ratings.length : 0

  return {
    name: customerName(customer),
    photoUrl: customer?.photo_url ?? null,
    bio: customer?.bio?.trim() || null,
    preferences: customer?.cleaning_preferences?.trim() || null,
    pets,
    hasNoPets: customer?.has_no_pets === true,
    memberSince: customer?.created_at ?? null,
    rating,
    reviewCount: ratings.length,
  }
}

// Reviews other Tidy Pros left of the customer. Same access rule as the profile.
export async function loadCustomerReviewsForPro(admin: Admin, customerId: string) {
  const [{ data: customer }, reviews] = await Promise.all([
    admin.from('profiles').select('first_name, last_name').eq('id', customerId).maybeSingle(),
    listReviewsOfCustomer(admin, customerId),
  ])
  const rating = reviews.length > 0 ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0
  return { name: customerName(customer), rating, reviewCount: reviews.length, reviews }
}
