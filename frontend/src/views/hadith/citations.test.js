import { describe, expect, it } from 'vitest'
import { citationsFor } from '../../../scripts/hadithBookIndex.mjs'
import { bookName, citationParts, gradeTone } from './citations.js'

const translate = (key, named) => `${key.split('.')[1]}:${Object.values(named).join('/')}`
const index = { books: ['bukhari', 'muslim'], masks: { 9: 3 }, cites: { 9: [[0, 6, 192, '5027'], [1, 1, 545, '791']] } }

describe('citations', () => {
  it('reads volume, page and number from the source reference', () => {
    expect(citationsFor('صحيح البخاري (6/ 192) (5027).\nفتح الباري شرح صحيح البخاري (1/ 374).\n- صحيح مسلم (1/ 545) (791).'))
      .toEqual([[0, 6, 192, '5027'], [1, 1, 545, '791']])
  })

  it('reads the number-first order too', () => {
    expect(citationsFor('صحيح مسلم (2564) (4/ 1986).')).toEqual([[1, 4, 1986, '2564']])
  })

  it('skips commentaries and other editions that mention the title', () => {
    expect(citationsFor('شرح سنن أبي داود للعباد (102/ 15)، صحيح سنن أبي داود (2/ 1) (3).')).toEqual([])
  })

  it('puts the encyclopedia number in the header and book, number and page under Also in', () => {
    expect(citationParts(9, index, { language: 'en', translate, prefer: 'muslim' })).toEqual({
      reference: 'encyclopediaNumber:9',
      alsoBooks: ['bookNumber:Sahih al-Bukhari/5027 · volumePage:6/192', 'bookNumber:Sahih Muslim/791 · volumePage:1/545'],
    })
  })

  it('names a book without a page citation without repeating the encyclopedia number', () => {
    const partial = { books: ['bukhari', 'muslim'], masks: { 8: 3 }, cites: { 8: [[1, 1, 2, '3']] } }
    expect(citationParts(8, partial, { language: 'en', translate }).alsoBooks).toEqual([
      'Sahih al-Bukhari', 'bookNumber:Sahih Muslim/3 · volumePage:1/2',
    ])
  })

  it('tags only unambiguous grades', () => {
    expect(gradeTone('صحيح')).toBe('sahih')
    expect(gradeTone('Authentic')).toBe('sahih')
    expect(gradeTone('Hasan')).toBe('hasan')
    expect(gradeTone('ضعيف')).toBe('')
  })

  it('shows one book name, by language', () => {
    const book = { name: 'Sahih Muslim', arabic_name: 'صحيح مسلم' }
    expect(bookName(book, 'ar')).toBe('صحيح مسلم')
    expect(bookName(book, 'sw')).toBe('Sahih Muslim')
  })
})
