// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { arabicSize, isSaved, savedList, stepArabicSize, toggleSaved } from './savedHadith.js'

let data
beforeEach(() => {
  data = new Map()
  vi.stubGlobal('localStorage', {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
  })
  savedList.value = []
})

describe('saved narrations and text size', () => {
  it('saves, unsaves and persists', () => {
    toggleSaved({ id: 12, title: 'Intentions' })
    expect(isSaved('12')).toBe(true)
    expect(data.get('athar-hadith-saved')).toContain('Intentions')
    toggleSaved({ id: '12' })
    expect(isSaved('12')).toBe(false)
  })

  it('keeps arabic size within its three steps', () => {
    arabicSize.value = 1
    stepArabicSize(1)
    stepArabicSize(1)
    expect(arabicSize.value).toBe(2)
    expect(data.get('athar-hadith-ar-size')).toBe('2')
  })
})
