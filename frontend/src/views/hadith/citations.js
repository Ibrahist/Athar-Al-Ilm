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
 * What a narration card says about where it is found. Opened from a book, that
 * book leads and the others are listed under "also"; another book is never shown
 * as this one's reference.
 * → { reference: "Sahih al-Bukhari, no. 5027", place: "vol. 6, p. 192", also: "Sahih Muslim" }
 */
export function citationParts(id, index, { language, translate, prefer = '' }) {
  const lang = language === 'ar' ? 'ar' : 'en'
  const mask = index?.masks?.[id] || 0
  const keys = (index?.books || []).filter((key, bit) => mask & (1 << bit))
  const cites = new Map((index?.cites?.[id] || []).map(cite => [index.books[cite[0]], cite]))
  const lead = prefer || keys.find(key => cites.has(key)) || ''
  const encyclopedia = translate('hadith.encyclopediaNumber', { n: id })

  const numbered = key => {
    const number = cites.get(key)?.[3]
    const book = BOOK_NAMES[key][lang]
    return number ? translate('hadith.bookNumber', { book, n: number }) : book
  }
  const also = keys.filter(key => key !== lead).map(numbered).join(lang === 'ar' ? '، ' : ', ')

  if (!lead) return { reference: encyclopedia, place: '', also }
  const cite = cites.get(lead)
  return {
    reference: numbered(lead),
    place: cite ? translate('hadith.volumePage', { v: cite[1], p: cite[2] }) : encyclopedia,
    also,
  }
}
