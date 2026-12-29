import { describe, it, expect } from 'vitest'
import { coverColor, coverHue } from './coverColor'

function whiteContrast(h, s = 0.48, l = 0.26) {
  const a = s * Math.min(l, 1 - l)
  const channel = (n) => {
    const k = (n + h / 30) % 12
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 1.05 / (0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4) + 0.05)
}

describe('cover colours', () => {
  it('is stable and separates siblings', () => {
    expect(coverColor('swala')).toBe(coverColor('swala'))
    expect(new Set([0, 1, 2, 3, 4].map(i => coverHue('swala', i))).size).toBe(5)
  })

  it('never picks blue and keeps white text readable', () => {
    for (let i = 0; i < 360; i++) {
      const hue = coverHue('seed', i)
      expect(hue >= 200 && hue < 250).toBe(false)
      expect(whiteContrast(hue)).toBeGreaterThan(4.5)
    }
  })
})
