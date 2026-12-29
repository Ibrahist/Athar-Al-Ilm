import { describe, expect, it } from 'vitest'
import { isStandalonePwa, pwaStartTarget } from './pwaLaunch.js'

describe('PWA launch', () => {
  it('sends signed-in users to the learning dashboard and guests to login', () => {
    expect(pwaStartTarget('/', true)).toBe('/dashboard')
    expect(pwaStartTarget('/', false)).toEqual({ name: 'login', query: { redirect: '/dashboard' } })
  })

  it('keeps deep links intact', () => {
    expect(pwaStartTarget('/quran', true)).toBeNull()
  })

  it('detects standalone display modes and the source flag', () => {
    expect(isStandalonePwa(null)).toBe(false)
    expect(isStandalonePwa({ navigator: { standalone: true } })).toBe(true)
    expect(isStandalonePwa({ location: { href: 'https://x.test/' }, matchMedia: () => ({ matches: true }) })).toBe(true)
    expect(isStandalonePwa({ location: { href: 'https://x.test/?source=pwa' }, matchMedia: () => ({ matches: false }) })).toBe(true)
    expect(isStandalonePwa({ location: { href: 'https://x.test/' }, matchMedia: () => ({ matches: false }) })).toBe(false)
  })
})
