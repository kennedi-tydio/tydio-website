import { promises as dns } from 'dns'
import { emailDomain } from './emailValidation'

// Codes meaning the domain really has nowhere to deliver mail. Anything else
// (timeouts, DNS server trouble) lets the signup through rather than blocking a
// real person because of a network hiccup.
const NO_MAIL_CODES = new Set(['ENOTFOUND', 'ENODATA', 'NXDOMAIN'])

/**
 * Whether the email's domain can receive mail: it has MX records, or (as mail
 * servers fall back to) an A/AAAA record. Fails open after `timeoutMs`.
 */
export async function emailDomainHasMail(email: string, timeoutMs = 3000): Promise<boolean> {
  const domain = emailDomain(email)
  const lookup = async (): Promise<boolean> => {
    try {
      const mx = await dns.resolveMx(domain)
      // A single "." exchange is a null MX: the domain says it takes no mail.
      return mx.some((r) => r.exchange && r.exchange !== '.')
    } catch (err) {
      if (!NO_MAIL_CODES.has((err as NodeJS.ErrnoException).code ?? '')) return true
    }
    try {
      const addrs = await dns.resolve4(domain).catch(() => dns.resolve6(domain))
      return addrs.length > 0
    } catch (err) {
      return !NO_MAIL_CODES.has((err as NodeJS.ErrnoException).code ?? '')
    }
  }
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), timeoutMs))
  return Promise.race([lookup(), timeout])
}
