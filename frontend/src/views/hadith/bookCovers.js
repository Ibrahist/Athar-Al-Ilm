// Book covers live in public/covers/hadith/<key>.jpg. Links and credit keys follow CREDITS.md.
const commons = file => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`

export const BOOK_COVER_CREDITS = {
  bukhari: { url: commons('SaheehAlBukhari.png') },
  muslim: { url: commons('SahihMuslimCover.jpg') },
  abudawud: {},
  tirmidhi: { url: commons('سنن_الترمذي.jpg') },
  ibnmajah: {},
  nasai: {},
  malik: { url: commons('Mowata.jpg') },
  nawawi: {},
  qudsi: {},
}

export const bookCoverSrc = key => `/covers/hadith/${key}.jpg`
