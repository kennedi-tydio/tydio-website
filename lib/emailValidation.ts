// Checks run on the signup email, in the browser as they type and again on the
// server. The server also looks up the domain's mail servers (emailDomainHasMail
// in lib/emailDomainCheck.ts), which the browser can't do.

export const INVALID_EMAIL_MESSAGE = 'Please enter a valid email address, like name@example.com.'
export const EMAIL_DOMAIN_MESSAGE = "That email domain doesn't accept email. Please check for typos or use a different email."

// local@domain.tld: no spaces, one @, a domain of dot-separated labels made of
// letters, digits and hyphens (not at either end), ending in a letters-only TLD.
const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/

// Real consumer email domains. Any of these is accepted as typed, even when it
// sits one letter away from another (mail.com / gmail.com, ymail.com / gmail.com).
const KNOWN_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'rocketmail.com', 'hotmail.com', 'outlook.com',
  'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'comcast.net', 'att.net', 'sbcglobal.net',
  'bellsouth.net', 'verizon.net', 'charter.net', 'cox.net', 'protonmail.com', 'proton.me', 'mail.com', 'gmx.com',
  'zoho.com', 'earthlink.net', 'juno.com', 'yahoo.co.uk', 'hotmail.co.uk', 'email.com', 'gmail.co.uk',
])

// The domains people mistype. Short ones (aol.com, msn.com, att.net…) are left
// out: too many real business domains sit one letter away from them.
const TYPO_TARGETS = [
  'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'comcast.net', 'sbcglobal.net',
  'bellsouth.net', 'verizon.net', 'charter.net', 'protonmail.com', 'earthlink.net', 'googlemail.com',
]

export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1).toLowerCase()
}

// Edits (insert, delete, change, or swap two neighbouring letters) to turn a into b.
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[a.length][b.length]
}

/** The well-known domain this one looks like a typo of (gmaol.com → gmail.com), if any. */
export function likelyDomainTypo(domain: string): string | null {
  domain = domain.toLowerCase()
  if (KNOWN_DOMAINS.has(domain)) return null
  return TYPO_TARGETS.find((target) => editDistance(domain, target) === 1) ?? null
}

/** The message to show for this email, or null when it passes. */
export function emailFormatError(raw: string): string | null {
  const email = raw.trim()
  if (!email) return null
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return INVALID_EMAIL_MESSAGE
  const local = email.slice(0, email.lastIndexOf('@'))
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return INVALID_EMAIL_MESSAGE
  }
  const suggestion = likelyDomainTypo(emailDomain(email))
  if (suggestion) return `Did you mean ${local}@${suggestion}? Please check your email for typos.`
  return null
}
