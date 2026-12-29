import { describe, expect, it, vi } from 'vitest'
import { createTitleIndex, excerpt, matches, normalizeForSearch, parseReference, queryVariants } from './hadithSearch.js'

describe('hadith search', () => {
  it('ignores Arabic vowel marks, hamza forms and Latin diacritics', () => {
    expect(matches(normalizeForSearch('إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ'), 'انما الاعمال')).toBe(true)
    expect(matches(normalizeForSearch('‘Abdullāh ibn ‘Amr'), 'abdullah amr')).toBe(true)
  })

  it('needs every word', () => {
    expect(matches(normalizeForSearch('The virtue of prayer'), 'prayer virtue')).toBe(true)
    expect(matches(normalizeForSearch('The virtue of prayer'), 'prayer fasting')).toBe(false)
  })

  it('reads a book reference', () => {
    expect(parseReference('bukhari 52')).toEqual({ name: 'bukhari', number: '52' })
    expect(parseReference('Sahih Muslim #2787.2')).toEqual({ name: 'Sahih Muslim', number: '2787.2' })
    expect(parseReference('bukhari')).toBeNull()
    expect(parseReference('52')).toBeNull()
  })

  it('adds the marked spelling for names and cuts an excerpt around the hit', () => {
    expect(queryVariants('Aisha')).toEqual(['Aisha', '‘Ā’ishah'])
    expect(queryVariants('prayer')).toEqual(['prayer'])
    expect(excerpt(`${'word '.repeat(30)}<mark>fasting</mark> is a shield`)).toEqual([
      { text: expect.stringMatching(/^…word/), hit: false },
      { text: 'fasting', hit: true },
      { text: ' is a shield', hit: false },
    ])
  })

  it('fetches each topic once, lists a narration once, and retries after a failure', async () => {
    const fetchList = vi.fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockImplementation(async (_lang, cat) => [{ id: 1, title: 'Shared' }, { id: cat, title: `T${cat}` }])
    const index = createTitleIndex({ fetchList })
    await expect(index.titlesFor('en', 2)).rejects.toThrow('down')
    expect((await index.all('en', [2, 3])).map(r => r.id)).toEqual([1, 2, 3])
    await index.all('en', [2, 3])
    expect(fetchList).toHaveBeenCalledTimes(3)
  })
})
