import Link from 'next/link'
import { VerifiedCheck } from '@/app/components/VerifiedCheck'
import { TaskRateNote } from '@/app/components/TaskRateNote'
import type { CleanerMatch } from '@/lib/cleanerMatching'
import { FULL_SERVICE_LABEL, FULL_SERVICE_TYPES } from '@/lib/fullService'
import { formatPrice, type EntireHomePrices, type TaskRateNote as TaskRate } from '@/lib/upfrontPrices'

export type BrowseTidyPro = CleanerMatch & { prices: EntireHomePrices }

function IconStar() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="#f5a623" stroke="#f5a623" strokeWidth="1" aria-hidden="true">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  )
}

function IconPin() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.5 7 12 7 12z" /><circle cx="12" cy="9" r="2.5" />
    </svg>
  )
}

export default function BrowseTidyProsView({
  pros,
  hasLocation,
  showFullServicePrices,
  isStartingPrice,
  homeSizeLabel,
  taskRate,
}: {
  pros: BrowseTidyPro[]
  hasLocation: boolean
  showFullServicePrices: boolean
  // No home size saved: prices are for the smallest home, shown as "From".
  isStartingPrice: boolean
  homeSizeLabel: string | null
  taskRate: TaskRate | null
}) {
  return (
    <main id="main-content" className="min-h-svh bg-white flex flex-col">
      <div className="flex-1 px-5 pt-6 pb-16 max-w-sm mx-auto w-full">
        <Link
          href="/dashboard"
          aria-label="Back"
          className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center mb-4"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 12L6 8l4-4" stroke="#1a2332" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Browse Tidy Pros</h1>
        <p className="text-sm text-slate-500 mb-5">
          {showFullServicePrices
            ? isStartingPrice
              ? 'Standard and Deep Cleaning prices for the whole home. Add your home size to your address to see your exact price.'
              : `Standard and Deep Cleaning prices for your whole home (${homeSizeLabel}).`
            : 'Tidy Pros near you.'}
        </p>

        {taskRate && <TaskRateNote rate={taskRate} className="mb-5" />}

        {!hasLocation ? (
          <div className="rounded-2xl border border-slate-100 p-6 text-center">
            <p className="text-sm text-slate-600">Add your address to see Tidy Pros near you.</p>
            <Link href="/dashboard/profile/addresses" className="inline-block mt-3 text-sm font-semibold text-brand">
              Add an address
            </Link>
          </div>
        ) : pros.length === 0 ? (
          <div className="rounded-2xl border border-slate-100 p-6 text-center">
            <p className="text-sm text-slate-600">No Tidy Pros near you yet.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {pros.map((pro) => {
              const priced = FULL_SERVICE_TYPES.filter((t) => pro.prices[t] != null)
              const initials = pro.name.split(' ').map((p) => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
              return (
                <li key={pro.id}>
                  <Link href={`/book/schedule/${pro.id}?from=browse`} className="block rounded-2xl bg-slate-50 p-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-brand flex-shrink-0 flex items-center justify-center">
                        {pro.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={pro.photoUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-white text-sm font-bold">{initials || '?'}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-semibold text-slate-900 truncate">{pro.name}</p>
                          {pro.isVerified && <VerifiedCheck size={16} />}
                          {pro.isTopTidyPro && (
                            <span
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                              style={{ color: 'var(--color-brand)', backgroundColor: 'color-mix(in srgb, var(--color-brand) 10%, transparent)' }}
                            >
                              Top Tidy Pro
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5">
                          {pro.reviewCount > 0 ? (
                            <>
                              <IconStar />
                              <span className="text-xs text-slate-600">{pro.rating.toFixed(1)}</span>
                              <span className="text-xs text-slate-400">
                                {pro.reviewCount} review{pro.reviewCount === 1 ? '' : 's'}
                              </span>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">No reviews yet</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5">
                          <IconPin />
                          <span className="text-xs text-slate-400">{pro.distanceMiles} miles</span>
                        </div>
                      </div>
                    </div>

                    {showFullServicePrices && (
                      <div className="mt-3 pt-3 border-t border-slate-200/70">
                        {priced.length > 0 ? (
                          <dl className="flex flex-col gap-1">
                            {priced.map((type) => (
                              <div key={type} className="flex items-center justify-between text-sm">
                                <dt className="text-slate-600">{FULL_SERVICE_LABEL[type]}</dt>
                                <dd className="font-semibold text-slate-900">
                                  {isStartingPrice && <span className="font-normal text-slate-500">From </span>}
                                  {formatPrice(pro.prices[type]!)}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        ) : (
                          <p className="text-sm text-slate-500">Tidy Tasks only</p>
                        )}
                      </div>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}

        {showFullServicePrices && pros.length > 0 && (
          <p className="text-xs text-slate-400 leading-relaxed mt-4">
            Prices include travel and Top Tidy Pro charges. Booking fees are added at checkout.
          </p>
        )}
      </div>
    </main>
  )
}
