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

/** "Sahih al-Bukhari, no. 5027 · vol. 6, p. 192", the preferred book first. */
export function citationLabel(id, index, { language, translate, prefer = '' }) {
  const cites = index?.cites?.[id] || []
  const lang = language === 'ar' ? 'ar' : 'en'
  if (!cites.length) {
    // No place cited: name the books it is reported in, with the encyclopedia's number.
    const mask = index?.masks?.[id] || 0
    const books = (index?.books || [])
      .filter((key, bit) => mask & (1 << bit) && (!prefer || key === prefer))
      .map(key => BOOK_NAMES[key][lang])
    return [...books, translate('hadith.encyclopediaNumber', { n: id })].join(' · ')
  }
  const first = cite => (index.books[cite[0]] === prefer ? 0 : 1)
  return [...cites]
    .sort((a, b) => first(a) - first(b))
    .map(([bit, volume, page, number]) => {
      const book = BOOK_NAMES[index.books[bit]][lang]
      const where = translate('hadith.volumePage', { v: volume, p: page })
      const head = number ? translate('hadith.bookNumber', { book, n: number }) : book
      return `${head} · ${where}`
    })
    .join('  |  ')
}
