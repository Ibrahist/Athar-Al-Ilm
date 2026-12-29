import { describe, expect, it } from 'vitest'
import { citationsFor } from '../../../scripts/hadithBookIndex.mjs'
import { bookName, citationParts } from './citations.js'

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

  it('leads with the book the card was opened from, never another one', () => {
    expect(citationParts(9, index, { language: 'en', translate, prefer: 'muslim' })).toEqual({
      reference: 'bookNumber:Sahih Muslim/791', place: 'volumePage:1/545', also: 'bookNumber:Sahih al-Bukhari/5027',
    })
    const muslimOnlyCite = { books: ['bukhari', 'muslim'], masks: { 8: 3 }, cites: { 8: [[1, 1, 2, '3']] } }
    expect(citationParts(8, muslimOnlyCite, { language: 'en', translate, prefer: 'bukhari' })).toEqual({
      reference: 'Sahih al-Bukhari', place: 'encyclopediaNumber:8', also: 'bookNumber:Sahih Muslim/3',
    })
  })

  it('falls back to the encyclopedia number when no book can lead', () => {
    expect(citationParts(7, index, { language: 'en', translate })).toEqual({ reference: 'encyclopediaNumber:7', place: '', also: '' })
  })

  it('shows one book name, by language', () => {
    const book = { name: 'Sahih Muslim', arabic_name: 'صحيح مسلم' }
    expect(bookName(book, 'ar')).toBe('صحيح مسلم')
    expect(bookName(book, 'sw')).toBe('Sahih Muslim')
  })
})
