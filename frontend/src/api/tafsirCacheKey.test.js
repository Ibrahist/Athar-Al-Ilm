import { describe, expect, it } from 'vitest'
import { tafsirCacheKey } from './quran.js'

describe('tafsirCacheKey', () => {
  it('keeps the same verse number in different surahs apart', () => {
    expect(tafsirCacheKey(1, 1)).not.toBe(tafsirCacheKey(2, 1))
    expect(tafsirCacheKey(2, 255)).toBe('2:255')
  })

  it('normalises numeric strings from route query', () => {
    expect(tafsirCacheKey('2', '255')).toBe(tafsirCacheKey(2, 255))
  })
})
