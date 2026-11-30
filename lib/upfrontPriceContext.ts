// What a customer's up-front prices are worked out from: their default address
// (where Tidy Pros are found, and the home size Standard / Deep Cleaning is
// priced at) and their state's Tidy Task rate. Used by Browse Tidy Pros and a
// Tidy Pro's profile.

import type { createAdminClient } from '@/lib/supabase/admin'
import { resolveStatePricing } from '@/app/dashboard/taskPricing'
import { findUsState } from './usStates'
import { priceSquareFootage, taskRateNote, type TaskRateNote } from './upfrontPrices'
import type { SquareFootage } from './squareFootage'

type Admin = ReturnType<typeof createAdminClient>

export type UpfrontPriceContext = {
  bookingAccessStatus: string | null
  // The default address, or the first one saved, when it has coordinates.
  location: { latitude: number; longitude: number } | null
  squareFootage: SquareFootage
  // True when no home size is saved: prices are for the smallest home, shown as "From".
  isStartingPrice: boolean
  // Null when the customer's state has no active price.
  taskRate: TaskRateNote | null
}

export async function loadUpfrontPriceContext(admin: Admin, profileId: string): Promise<UpfrontPriceContext> {
  const [{ data: profile, error }, { data: addresses }] = await Promise.all([
    admin.from('profiles').select('booking_access_status, service_area_id, city, state').eq('id', profileId).maybeSingle(),
    admin
      .from('user_addresses')
      .select('latitude, longitude, square_footage, is_default')
      .eq('user_id', profileId)
      .order('is_default', { ascending: false }),
  ])
  if (error) throw new Error(`Failed to load profile: ${error.message}`)

  const address = (addresses ?? []).find((a) => a.latitude != null && a.longitude != null) ?? addresses?.[0] ?? null
  const size = priceSquareFootage(address?.square_footage)

  const pricing = await resolveStatePricing(admin, profile?.service_area_id ?? null, {
    city: profile?.city ?? null,
    state: profile?.state ?? null,
  })
  const taskRate = pricing.configured
    ? taskRateNote(Number(pricing.medianFourHourPrice), findUsState(pricing.state)?.name ?? pricing.state)
    : null

  return {
    bookingAccessStatus: profile?.booking_access_status ?? null,
    location:
      address?.latitude != null && address?.longitude != null
        ? { latitude: Number(address.latitude), longitude: Number(address.longitude) }
        : null,
    squareFootage: size.squareFootage,
    isStartingPrice: size.isStartingPrice,
    taskRate,
  }
}
