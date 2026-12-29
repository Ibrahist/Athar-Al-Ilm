import { describe, expect, it } from 'vitest'
import { bookContent, isLong, topicContent } from './hadithContent.js'

const ROW = {
  id: '66535',
  hadeeth_ar: 'نص عربي',
  hadeeth: 'Translated text',
  explanation: 'Explanation text',
  grade: 'Sahih',
  attribution: 'Source line',
  translations: ['ar', 'en', 'sw'],
}

describe('topicContent', () => {
  it('returns Arabic, translation, explanation, grade and source for an offered language', () => {
    expect(topicContent(ROW, 'en')).toEqual({
      arabic: 'نص عربي',
      translation: 'Translated text',
      translationMissing: false,
      explanation: 'Explanation text',
      explanationMissing: false,
      grade: 'Sahih',
      source: 'Source line',
    })
  })

  it('marks a language the hadith is not translated into, without substituting another language', () => {
    const row = { ...ROW, translations: ['ar', 'en'], hadeeth: 'English text' }
    const c = topicContent(row, 'sw')
    expect(c.translation).toBe('')
    expect(c.translationMissing).toBe(true)
    expect(c.arabic).toBe('نص عربي')
  })

  it('marks a missing explanation instead of inventing one', () => {
    const c = topicContent({ ...ROW, explanation: '  ' }, 'sw')
    expect(c.explanation).toBe('')
    expect(c.explanationMissing).toBe(true)
  })

  it('shows no separate translation when the language is Arabic', () => {
    const c = topicContent({ ...ROW, hadeeth: 'نص عربي' }, 'ar')
    expect(c.translation).toBe('')
    expect(c.translationMissing).toBe(false)
  })

  it('falls back to the hadeeth field for Arabic text when hadeeth_ar is absent in Arabic mode', () => {
    const c = topicContent({ hadeeth: 'نص', translations: ['ar'] }, 'ar')
    expect(c.arabic).toBe('نص')
  })

  it('returns null for no row', () => {
    expect(topicContent(null, 'en')).toBeNull()
  })
})

describe('bookContent', () => {
  it('keeps Arabic and the source translation, moves the narrator out, and hides the placeholder grade', () => {
    const c = bookContent({
      arabic: 'حديث',
      english: "Narrated 'Umar bin Al-Khattab: I heard",
      grade: 'None',
    })
    expect(c.arabic).toBe('حديث')
    expect(c.narrator).toBe("'Umar bin Al-Khattab")
    expect(c.translation).toBe('I heard')
    expect(c.grade).toBe('')
  })

  it('keeps a real collection grade', () => {
    expect(bookContent({ arabic: 'x', english: 'y', grade: 'Sahih' }).grade).toBe('Sahih')
  })
})

describe('isLong', () => {
  it('collapses only long text', () => {
    expect(isLong('a'.repeat(320))).toBe(false)
    expect(isLong('a'.repeat(321))).toBe(true)
  })
})
