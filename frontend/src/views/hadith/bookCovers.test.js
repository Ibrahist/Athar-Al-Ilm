import { describe, expect, it } from 'vitest'
import ar from '@/i18n/ar.json'
import en from '@/i18n/en.json'
import sw from '@/i18n/sw.json'
import { UMMAH_STRONG_COLLECTIONS } from '@/api/ummahHadith'
import { BOOK_COVER_CREDITS, bookCoverSrc } from './bookCovers.js'

describe('book covers', () => {
  it('has one cover entry for each collection the books view offers', () => {
    expect(Object.keys(BOOK_COVER_CREDITS).sort()).toEqual([...UMMAH_STRONG_COLLECTIONS].sort())
  })

  it('has a credit line in every locale for every cover', () => {
    for (const locale of [en, ar, sw]) {
      for (const key of Object.keys(BOOK_COVER_CREDITS)) {
        expect(locale.hadith.coverCredits[key], `${key}`).toBeTruthy()
      }
      expect(locale.hadith.coverCreditsTitle).toBeTruthy()
    }
  })

  it('links the Wikimedia Commons files and nothing else', () => {
    expect(BOOK_COVER_CREDITS.malik.url).toBe('https://commons.wikimedia.org/wiki/File:Mowata.jpg')
    expect(BOOK_COVER_CREDITS.tirmidhi.url).toContain('https://commons.wikimedia.org/wiki/File:')
    expect(BOOK_COVER_CREDITS.abudawud.url).toBeUndefined()
  })

  it('builds the public cover path from the collection key', () => {
    expect(bookCoverSrc('nawawi')).toBe('/covers/hadith/nawawi.jpg')
  })
})
