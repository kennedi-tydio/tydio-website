import { FULL_SERVICE_CUSTOMER_ENABLED } from '@/lib/fullService';

// "From" prices: the lowest entire-home price any bookable Tidy Pro charges for
// a home under 1,000 sq ft, before booking fees. Each Tidy Pro sets their own
// rates (tidypro_full_service_rates), so these go stale when they change them.
// Recompute: for each Tidy Pro passing isAvailableForBooking (lib/cleanerMatching)
// and not isFounderTestAccount, take customerPriceForTakeHome(base take-home)
// for each service they offer, and use the lowest. Checked 2026-12-17.
export const STANDARD_FROM_PRICE = 187.5;
export const DEEP_FROM_PRICE = 312.5;

// Whole dollars, cents dropped: $187.50 shows as $187.
const money = (n: number) => `$${Math.floor(n)}`;

const services = [
  {
    title: 'Standard Cleaning',
    description: 'A routine clean of your entire home, or just the rooms you choose.',
    includes: [
      'Dusting and wiping surfaces',
      'Sinks, toilets, tubs and showers',
      'Appliance exteriors and mirrors',
      'Sweeping, mopping and vacuuming',
      'General tidying',
    ],
    price: `From ${money(STANDARD_FROM_PRICE)}`,
  },
  {
    title: 'Deep Cleaning',
    description: 'Everything in a Standard Cleaning, plus the detail work.',
    includes: [
      'Baseboards, blinds and ceiling fans',
      'Doors, doorframes and wall spots',
      'Buildup in corners and on fixtures',
    ],
    price: `From ${money(DEEP_FROM_PRICE)}`,
  },
  {
    title: 'Tidy Tasks',
    description: 'Just the jobs you need done, like the kitchen counters or one bathroom.',
    includes: [
      'You write the task list',
      'Priced by time and how messy it is',
      'Add them to a cleaning, or book them alone',
    ],
    price: 'See an example below',
    priceHref: '#pricing',
  },
];

export default function Services() {
  if (!FULL_SERVICE_CUSTOMER_ENABLED) return null;

  return (
    <section id="services" className="py-16 md:py-24 bg-slate-50">
      <div className="max-w-6xl mx-auto px-6">
        <div className="text-center mb-16">
          <p className="text-sky-500 text-sm font-semibold uppercase tracking-widest mb-3">
            What You Can Book
          </p>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold text-slate-900 tracking-tight">
            A full clean or just a few tasks
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {services.map((s) => (
            <div
              key={s.title}
              className="flex flex-col gap-4 p-7 rounded-2xl bg-white border border-slate-100 shadow-sm"
            >
              <div>
                <h3 className="text-xl font-bold text-slate-900">{s.title}</h3>
                <p className="mt-2 text-slate-500 text-sm leading-relaxed">{s.description}</p>
              </div>
              <ul className="flex flex-col gap-2 flex-1">
                {s.includes.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-600">
                    <span className="flex-shrink-0 mt-0.5 w-4 h-4 rounded-full bg-sky-100 text-sky-500 flex items-center justify-center">
                      <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
              <div className="border-t border-slate-100 pt-4">
                {s.priceHref ? (
                  <a href={s.priceHref} className="text-sm font-semibold text-sky-500 hover:text-sky-600">
                    {s.price} →
                  </a>
                ) : (
                  <p className="text-lg font-bold text-sky-500">{s.price}</p>
                )}
              </div>
            </div>
          ))}
        </div>

        <p className="text-center text-slate-400 text-sm mt-8 max-w-2xl mx-auto">
          Inside the fridge, oven, cabinets and drawers are add-ons. Combine a cleaning with Tidy Tasks,
          laundry and pet enclosure cleaning in one booking. &ldquo;From&rdquo; prices are for an entire home
          under 1,000 sq ft, before booking fees.
        </p>
      </div>
    </section>
  );
}
