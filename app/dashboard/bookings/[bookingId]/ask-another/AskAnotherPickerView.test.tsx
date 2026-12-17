import { describe, expect, it, vi } from 'vitest'
import { renderToString } from 'react-dom/server'

vi.mock('@/app/components/NavigationSpinner', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('./actions', () => ({ askAnotherTidyProAction: vi.fn() }))

import AskAnotherPickerView from './AskAnotherPickerView'

const option = (id: string, name: string, price: { chargedPrice: number; difference: number; extraCharge: number; refund: number; newTotal: number }) => ({
  id,
  name,
  photoUrl: null,
  rating: 5,
  reviewCount: 3,
  isVerified: true,
  isTopTidyPro: false,
  distanceMiles: 2,
  price,
})

describe('AskAnotherPickerView', () => {
  it('shows what each Tidy Pro would cost, and that a higher price is charged now and a lower one refunded on accepting', () => {
    const html = renderToString(
      <AskAnotherPickerView
        bookingId="b1"
        waitingOn="Charonda"
        scheduledDate="2026-12-18"
        scheduledTime="10:00"
        paidTotal={180.45}
        pricedPerTidyPro
        options={[
          option('p1', 'Ana Higher', { chargedPrice: 190, difference: 20, extraCharge: 20.92, refund: 0, newTotal: 201.37 }),
          option('p2', 'Bea Lower', { chargedPrice: 150, difference: -20, extraCharge: 0, refund: 20, newTotal: 160.45 }),
          option('p3', 'Cy Same', { chargedPrice: 170, difference: 0, extraCharge: 0, refund: 0, newTotal: 180.45 }),
        ]}
      />
    )
    expect(html).toContain('Ask another Tidy Pro')
    expect(html).toContain('Charonda<!-- --> hasn&#x27;t accepted yet')
    expect(html).toContain('Whoever accepts first gets it')
    expect(html).toContain('You&#x27;ve paid <!-- -->$180.45<!-- --> so far')
    expect(html).toContain('+<!-- -->$20.92')
    expect(html).toContain('Charged when you send. Refunded, minus the card fee, if they don’t take it')
    expect(html).toContain('−<!-- -->$20.00')
    expect(html).toContain('Refunded if they accept')
    expect(html).toContain('Same price')
    // Nothing is picked yet, so nothing can be sent.
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Choose a Tidy Pro<\/button>/)
    expect(html).toContain('Keep waiting for <!-- -->Charonda')
  })

  it('says the first request is still open when nobody else is free', () => {
    const html = renderToString(
      <AskAnotherPickerView bookingId="b1" waitingOn="Charonda" scheduledDate="2026-12-18" scheduledTime="10:00" paidTotal={50} pricedPerTidyPro={false} options={[]} />
    )
    expect(html).toContain('No other Tidy Pros are available at that time')
    expect(html).not.toContain('Choose a Tidy Pro</button>')
  })
})
