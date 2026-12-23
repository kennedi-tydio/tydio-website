import { describe, expect, it } from 'vitest'
import { INVALID_EMAIL_MESSAGE, emailFormatError } from './emailValidation'

describe('emailFormatError', () => {
  it('accepts ordinary, iCloud and business addresses', () => {
    for (const email of ['jane@gmail.com', 'jane.doe+tydio@outlook.com', 'a_b@mail.co.uk', 'x@my-company.io',
      'jane@icloud.com', 'jane@me.com', 'jane@mail.com', 'jane@ymail.com', 'jane@aon.com', 'jane@acmecleaning.com']) {
      expect(emailFormatError(email), email).toBeNull()
    }
  })

  it('rejects addresses without a proper domain', () => {
    for (const email of ['jane', 'jane@', 'jane@gmail', 'jane@gmail.', 'jane@.com', 'jane@gmail.c', 'jane@gmail.c0m',
      'jane@-gmail.com', 'jane@gmail..com', 'ja ne@gmail.com', 'jane@@gmail.com', '.jane@gmail.com', 'ja..ne@gmail.com']) {
      expect(emailFormatError(email), email).toBe(INVALID_EMAIL_MESSAGE)
    }
  })

  it('catches one-letter typos of common providers and suggests the fix', () => {
    const cases: Record<string, string> = {
      'jane@gmaol.com': 'gmail.com', 'jane@gmial.com': 'gmail.com', 'jane@gmai.com': 'gmail.com',
      'jane@gmaill.com': 'gmail.com', 'Jane@GNAIL.COM': 'gmail.com', 'jane@gmail.co': 'gmail.com',
      'jane@gmail.cm': 'gmail.com', 'jane@yaho.com': 'yahoo.com', 'jane@hotmial.com': 'hotmail.com',
      'jane@outlok.com': 'outlook.com', 'jane@icoud.com': 'icloud.com', 'jane@comcast.ner': 'comcast.net',
    }
    for (const [email, domain] of Object.entries(cases)) {
      expect(emailFormatError(email), email).toContain(`@${domain}?`)
    }
  })
})
