import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addMarketingContact, listIdFor, removeMarketingContact } from './marketingContacts'

beforeEach(() => {
  vi.stubEnv('BREVO_API_KEY', 'test-key')
  vi.stubEnv('BREVO_CUSTOMERS_LIST_ID', '9')
  vi.stubEnv('BREVO_TIDYPROS_LIST_ID', '8')
  vi.stubEnv('BREVO_OUT_OF_STATE_CUSTOMERS_LIST_ID', '10')
  vi.stubEnv('BREVO_OUT_OF_STATE_TIDYPROS_LIST_ID', '11')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('listIdFor', () => {
  it('puts Georgia zips on the main lists', () => {
    expect(listIdFor('USER', '30305')).toBe(9)
    expect(listIdFor('TIDYPRO', '30005')).toBe(8)
  })

  it('puts zips outside Georgia on the out-of-state lists', () => {
    expect(listIdFor('USER', '90015')).toBe(10)
    expect(listIdFor('TIDYPRO', '33993')).toBe(11)
  })

  it('treats a missing zip as in-state', () => {
    expect(listIdFor('USER', null)).toBe(9)
  })

  it('has no list for admins', () => {
    expect(listIdFor('ADMIN', '30305')).toBeNull()
  })
})

describe('addMarketingContact', () => {
  it('sends the zip as ZIP_CODE on the list for that zip', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }))
    vi.stubGlobal('fetch', fetchMock)

    await addMarketingContact({ email: 'a@example.com', firstName: 'A', lastName: 'B', zipCode: '33149', role: 'USER' })

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.listIds).toEqual([10])
    expect(body.attributes.ZIP_CODE).toBe('33149')
  })
})

describe('removeMarketingContact', () => {
  it('removes the email from both lists for the role', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await removeMarketingContact('a@example.com', 'TIDYPRO')

    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      'https://api.brevo.com/v3/contacts/lists/8/contacts/remove',
      'https://api.brevo.com/v3/contacts/lists/11/contacts/remove',
    ])
  })
})
