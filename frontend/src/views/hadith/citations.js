/** How a narration is referred to on its card, in the reading language. */
export const BOOK_NAMES = {
  bukhari: { en: 'Sahih al-Bukhari', ar: 'صحيح البخاري' },
  muslim: { en: 'Sahih Muslim', ar: 'صحيح مسلم' },
  abudawud: { en: 'Sunan Abu Dawud', ar: 'سنن أبي داود' },
  tirmidhi: { en: 'Jami at-Tirmidhi', ar: 'جامع الترمذي' },
  ibnmajah: { en: 'Sunan Ibn Majah', ar: 'سنن ابن ماجه' },
  nasai: { en: "Sunan an-Nasa'i", ar: 'سنن النسائي' },
  malik: { en: 'Muwatta Malik', ar: 'موطأ مالك' },
}

/** One name only: Arabic when reading Arabic, otherwise the English one. */
export const bookName = (book, language) =>
  (language === 'ar' && book.arabic_name) || book.name

/**
 * Where a narration is found: the encyclopedia's number for the header, and for
 * each book its name, hadith number and volume/page as cited. Chapters are not in
 * the source, so none are shown.
 * → { reference: "HadeethEnc no. 5907", alsoBooks: ["Sahih al-Bukhari, no. 6864 · vol. 9, p. 2", …] }
 */
export function citationParts(id, index, { language, translate }) {
  const lang = language === 'ar' ? 'ar' : 'en'
  const mask = index?.masks?.[id] || 0
  const cites = new Map((index?.cites?.[id] || []).map(cite => [index.books[cite[0]], cite]))
  const alsoBooks = (index?.books || [])
    .filter((key, bit) => mask & (1 << bit))
    .map((key) => {
      const cite = cites.get(key)
      const book = BOOK_NAMES[key][lang]
      if (!cite || !cite[3]) return book
      const numbered = translate('hadith.bookNumber', { book, n: cite[3] }, { locale: language })
      const place = translate('hadith.volumePage', { v: cite[1], p: cite[2] }, { locale: language })
      return `${numbered} · ${place}`
    })

  return {
    reference: translate('hadith.encyclopediaNumber', { n: id }, { locale: language }),
    alsoBooks,
  }
}

/** Unambiguous grade pill: only clearly sahih or clearly hasan wording. */
export function gradeTone(grade) {
  const text = String(grade || '').trim().toLowerCase()
  if (/^(صحيح|authentic|sahih)(?=$|[\s،,.])/u.test(text) && !text.includes('غير')) return 'sahih'
  if (/^(حسن|hasan)(?=$|[\s،,.])/u.test(text)) return 'hasan'
  return ''
}
