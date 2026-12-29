import { describe, expect, it } from 'vitest'
import { booksFor } from '../../../scripts/hadithBookIndex.mjs'
import { splitByBook } from './topicBooks.js'

describe('books named by HadeethEnc attribution', () => {
  it('reads agreed-upon and listed collectors', () => {
    expect(booksFor('متفق عليه')).toEqual(['bukhari', 'muslim'])
    expect(booksFor('رواه أبو داود والترمذي وابن ماجه وأحمد')).toEqual(['abudawud', 'tirmidhi', 'ibnmajah'])
    expect(booksFor('رواه مالك')).toEqual(['malik'])
  })

  it('does not credit remarks or an author\'s other works', () => {
    expect(booksFor('رواه أحمد، وأصله في صحيح مسلم')).toEqual([])
    expect(booksFor('رواه البخاري في الأدب المفرد وأحمد')).toEqual([])
    expect(booksFor('رواه أبو داود والنسائي في الكبرى')).toEqual(['abudawud'])
    expect(booksFor('رواه أبو داود الطيالسي')).toEqual([])
    expect(booksFor('رويناه في كتاب الحجة')).toEqual([])
  })

  it('splits a topic into the narrations each book carries', () => {
    const split = splitByBook([{ id: '1' }, { id: '2' }, { id: '3' }], { books: ['bukhari', 'muslim'], masks: { 1: 3, 2: 2 } })
    expect([...split.bukhari]).toEqual(['1'])
    expect([...split.muslim]).toEqual(['1', '2'])
  })
})
