// Server-side: each Tidy Pro's add-on prices, for pricing add-on Tidy Tasks
// (lib/taskAddOns) with them. A Tidy Pro who never saved rates offers every
// add-on at Tydio's default price, as with Standard / Deep Cleaning.

import type { createAdminClient } from '@/lib/supabase/admin'
import { loadRates, loadRatesFor } from '@/lib/fullServiceRates'
import { addOnPricesFromRates, type AddOnPrices } from '@/lib/taskAddOns'

type Admin = ReturnType<typeof createAdminClient>

export async function addOnPricesForTidyPro(admin: Admin, tidyProId: string): Promise<AddOnPrices> {
  return addOnPricesFromRates((await loadRates(admin, tidyProId)).addOns)
}

export async function addOnPricesForTidyPros(admin: Admin, tidyProIds: string[]): Promise<Map<string, AddOnPrices>> {
  const rates = await loadRatesFor(admin, tidyProIds)
  return new Map([...rates].map(([id, r]) => [id, addOnPricesFromRates(r.addOns)]))
}
