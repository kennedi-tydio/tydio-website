import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PUSH_PAGE_GROUPS, findPushPage, groupsForAudience, pushPageWarning } from './pushPages'

const pages = PUSH_PAGE_GROUPS.flatMap((g) => g.pages)

describe('push pages', () => {
  it.each(pages.map((p) => p.path))('%s is a real page', (p) => {
    expect(fs.existsSync(path.join(process.cwd(), 'app', p, 'page.tsx'))).toBe(true)
  })

  it('lists each page once', () => {
    expect(new Set(pages.map((p) => p.path)).size).toBe(pages.length)
  })

  it('finds a page despite a query, anchor or trailing slash', () => {
    for (const url of ['/faq', '/faq/', '/faq?x=1', '/faq#notifications']) expect(findPushPage(url)?.page.name).toBe('FAQ')
    expect(findPushPage('')?.page.path).toBe('/')
    expect(findPushPage('/pro')).toBeNull()
  })

  it('offers only pages the audience can open', () => {
    expect(groupsForAudience('customers')).not.toContain('pros')
    expect(groupsForAudience('pros')).not.toContain('customers')
  })

  it('warns about unknown pages and pages for the other role', () => {
    const everyone = { customers: true, pros: true }
    expect(pushPageWarning('/pro', everyone)).toMatch(/isn’t in the list/)
    expect(pushPageWarning('/dashboard', everyone)).toMatch(/customer page/)
    expect(pushPageWarning('/pro/bookings', { customers: true, pros: false })).toMatch(/Tidy Pro page/)
    expect(pushPageWarning('/dashboard', { customers: true, pros: false })).toBeNull()
    expect(pushPageWarning('', everyone)).toBeNull()
  })
})
