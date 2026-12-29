/**
 * Builds src/views/hadith/topicBooks.json from HadeethEnc's Arabic data:
 * `masks`: which of our books it names as collector of each narration (`attribution`);
 * `cites`: where it cites it there, as [book, volume, page, number] (`reference`).
 *
 *   node scripts/hadithBookIndex.mjs [gatewayUrl]
 */
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const INDEXED_BOOKS = ['bukhari', 'muslim', 'abudawud', 'tirmidhi', 'ibnmajah', 'nasai', 'malik']

// Where the list of collectors ends and commentary about them starts.
const REMARK = /[\n.:«"(\[]|\s-|وأصل|لكن|واللفظ|ولفظ|وذكره|وهذا|بلفظ| أما |وفي /

const COLLECTORS = {
  // Other works by the same author are not the book: al-Adab al-Mufrad, al-Kubra, at-Tayalisi.
  bukhari: /(^|\s|و)البخاري(?!\s*(في (?!صحيح)|معلق|تعليق))/,
  muslim: /(^|\s|و)مسلم(?!\s*في مقدم)/,
  abudawud: /(^|\s|و)أبو داود(?!\s*(الطيالسي|في (?!سنن)))/,
  tirmidhi: /(^|\s|و)الترمذي(?!\s*في (?!سنن|جامع))/,
  ibnmajah: /(^|\s|و)ابن ماجه/,
  nasai: /(^|\s|و)النسائي(?!\s*(في )?(السنن )?الكبرى|\s*في عمل)/,
  malik: /(رواه |رواه الإمام |\sو|\sوالإمام )مالك/,
}

export function booksFor(attribution) {
  const text = String(attribution || '').trim()
  if (/^متفق (عليه|عليها)/.test(text)) return ['bukhari', 'muslim']
  if (!/^(رواه|رواها)\s/.test(text)) return []
  const collectors = text.split(REMARK)[0]
  return INDEXED_BOOKS.filter(key => COLLECTORS[key].test(collectors))
}

const TITLES = {
  bukhari: 'صحيح البخاري',
  muslim: 'صحيح مسلم',
  abudawud: 'سنن أبي داود',
  tirmidhi: '(?:سنن|جامع) الترمذي',
  ibnmajah: 'سنن ابن ماجه',
  nasai: 'سنن النسائي',
  malik: '(?:الموطأ|موطأ مالك)',
}

/**
 * "صحيح البخاري (6/ 192) (5027)." → volume 6, page 192, number 5027. The title must
 * start a line or follow a comma, so commentaries and other editions are skipped.
 */
export function citationsFor(reference) {
  const found = []
  INDEXED_BOOKS.forEach((key, bit) => {
    // Either "(volume/ page) (number)" or "(number) (volume/ page)".
    const pattern = new RegExp(
      `(?:^[\\s\\d\\-–/.]*|[،,]\\s*)${TITLES[key]}\\s*(?:\\(\\s*(\\d+)\\s*\\)\\s*)?\\(\\s*(\\d+)\\s*/\\s*(\\d+)\\s*\\)(?:\\s*\\(\\s*(\\d+(?:-\\d+)?)\\s*\\))?`,
      'm',
    )
    const m = String(reference || '').match(pattern)
    if (m) found.push([bit, Number(m[2]), Number(m[3]), m[4] || m[1] || ''])
  })
  return found
}

async function main(gateway = 'http://127.0.0.1:9091') {
  const get = async (path) => {
    const res = await fetch(`${gateway}/v1/hadeeth/${path}`)
    if (!res.ok) throw new Error(`${res.status} ${path}`)
    return (await res.json()).data
  }
  const roots = (await get('categories/list/?language=ar')).filter(c => !c.parent_id)
  const ids = new Set()
  for (const { id } of roots) {
    const list = await get(`hadeeths/list/?language=ar&category_id=${id}&per_page=5000`)
    for (const row of list.data) ids.add(row.id)
  }
  const all = [...ids]
  const masks = {}
  const cites = {}
  for (let i = 0; i < all.length; i += 100) {
    for (const row of await get(`hadeeths/multiple/?language=ar&ids=${all.slice(i, i + 100).join(',')}`)) {
      const mask = booksFor(row.attribution).reduce((m, key) => m | (1 << INDEXED_BOOKS.indexOf(key)), 0)
      if (!mask) continue
      masks[row.id] = mask
      // Only books the attribution also names, so the two never disagree.
      const cited = citationsFor(row.reference).filter(([bit]) => mask & (1 << bit))
      if (cited.length) cites[row.id] = cited
    }
  }
  const out = new URL('../src/views/hadith/topicBooks.json', import.meta.url)
  writeFileSync(out, `${JSON.stringify({ books: INDEXED_BOOKS, masks, cites })}\n`)
  const counts = INDEXED_BOOKS.map((key, bit) => `${key} ${Object.values(masks).filter(m => m & (1 << bit)).length}`)
  console.log(`${Object.keys(masks).length} of ${all.length} narrations; ${counts.join(', ')}; ${Object.keys(cites).length} with a citation`)
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main(process.argv[2])
