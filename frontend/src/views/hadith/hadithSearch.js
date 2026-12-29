/**
 * Search over what the sources already return: HadeethEnc titles and book names.
 * Text is only compared, never changed on screen. C-SRC.
 */
export function normalizeForSearch(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\p{M}\u0640'`‘’ʿʾ]/gu, '')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
}

/** True when every word of the query occurs in the (already normalized) haystack. */
export function matches(haystack, query) {
  return normalizeForSearch(query).split(/\s+/).filter(Boolean).every(word => haystack.includes(word))
}

export const isArabic = text => /[\u0600-\u06FF]/.test(String(text || ''))

/** "bukhari 52" or "nawawi #4" → { name, number }; anything else → null. */
export function parseReference(query) {
  const m = String(query || '').trim().match(/^(\D.*?)\s*#?\s*(\d+(?:\.\d+)?)$/)
  return m ? { name: m[1].trim(), number: m[2] } : null
}

/** Cached title lists per language and topic. A topic comes back in one request. */
export function createTitleIndex({ fetchList }) {
  const cache = new Map()

  function titlesFor(lang, categoryId) {
    const key = `${lang}:${categoryId}`
    if (!cache.has(key)) {
      const request = Promise.resolve(fetchList(lang, categoryId)).then(rows =>
        rows.map(row => ({ id: row.id, title: row.title, key: normalizeForSearch(row.title) })),
      )
      request.catch(() => cache.delete(key))
      cache.set(key, request)
    }
    return cache.get(key)
  }

  /** Every narration under the given topics, once each. */
  async function all(lang, categoryIds) {
    const lists = await Promise.all(categoryIds.map(id => titlesFor(lang, id)))
    return [...new Map(lists.flat().map(row => [String(row.id), row])).values()]
  }

  return { titlesFor, all }
}
