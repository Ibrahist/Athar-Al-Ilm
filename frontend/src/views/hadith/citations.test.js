import { describe, expect, it } from 'vitest'
import { citationsFor } from '../../../scripts/hadithBookIndex.mjs'
import { bookName, citationLabel } from './citations.js'

const translate = (key, named) => `${key.split('.')[1]}:${Object.values(named).join('/')}`
const index = { books: ['bukhari', 'muslim'], cites: { 9: [[0, 6, 192, '5027'], [1, 1, 545, '791']] } }

describe('citations', () => {
  it('reads volume, page and number from the source reference', () => {
    expect(citationsFor('صحيح البخاري (6/ 192) (5027).\nفتح الباري شرح صحيح البخاري (1/ 374).\n- صحيح مسلم (1/ 545) (791).'))
      .toEqual([[0, 6, 192, '5027'], [1, 1, 545, '791']])
  })

  it('reads the number-first order too', () => {
    expect(citationsFor('صحيح مسلم (2564) (4/ 1986).')).toEqual([[1, 4, 1986, '2564']])
  })

  it('names the books when the source cites no place', () => {
    expect(citationLabel(8, { books: ['bukhari', 'muslim'], cites: {}, masks: { 8: 3 } }, { language: 'en', translate }))
      .toBe('Sahih al-Bukhari · Sahih Muslim · encyclopediaNumber:8')
  })

  it('skips commentaries and other editions that mention the title', () => {
    expect(citationsFor('شرح سنن أبي داود للعباد (102/ 15)، صحيح سنن أبي داود (2/ 1) (3).')).toEqual([])
  })

  it('labels a narration with its book references, preferred book first', () => {
    expect(citationLabel(9, index, { language: 'en', translate, prefer: 'muslim' }))
      .toBe('bookNumber:Sahih Muslim/791 · volumePage:1/545  |  bookNumber:Sahih al-Bukhari/5027 · volumePage:6/192')
    expect(citationLabel(7, index, { language: 'en', translate })).toBe('encyclopediaNumber:7')
  })

  it('shows one book name, by language', () => {
    const book = { name: 'Sahih Muslim', arabic_name: 'صحيح مسلم' }
    expect(bookName(book, 'ar')).toBe('صحيح مسلم')
    expect(bookName(book, 'sw')).toBe('Sahih Muslim')
  })
})
