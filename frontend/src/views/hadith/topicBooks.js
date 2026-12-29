/** Per-book view of a topic, from the index built by scripts/hadithBookIndex.mjs. */
let index = null

export function loadBookIndex() {
  index ||= import('./topicBooks.json').then(module => module.default)
  return index
}

/** { bukhari: Set(narration ids), … } for the given topic rows. */
export function splitByBook(rows, { books, masks }) {
  const split = Object.fromEntries(books.map(key => [key, new Set()]))
  for (const { id } of rows) {
    books.forEach((key, bit) => {
      if ((masks[id] || 0) & (1 << bit)) split[key].add(String(id))
    })
  }
  return split
}
