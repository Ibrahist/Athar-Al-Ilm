/**
 * Lazy, cached hadith detail loader. List rows lack Arabic text and explanation,
 * so visible cards request their detail here. At most `concurrency` requests run
 * at once. Entries are keyed by language and id, so a late response for an older
 * language can never replace the current one. cancelPending() drops queued work
 * (used on language or topic change); cards re-request what they still show.
 */
export function createHadithDetails({ fetchOne, store, concurrency = 3 }) {
  const queue = []
  const inflight = new Map()
  let active = 0
  let generation = 0

  const keyOf = (lang, id) => `${lang}:${id}`

  function pump() {
    while (active < concurrency && queue.length) {
      const job = queue.shift()
      active += 1
      job.run().finally(() => {
        active -= 1
        pump()
      })
    }
  }

  function entry(lang, id) {
    return store.get(keyOf(lang, id)) || null
  }

  function ensure(lang, id) {
    const key = keyOf(lang, id)
    const current = store.get(key)
    if (current?.status === 'ready') return Promise.resolve(current.row)
    if (inflight.has(key)) return inflight.get(key)

    const gen = generation
    let promise
    const run = async () => {
      try {
        const row = await fetchOne(id, lang)
        if (gen !== generation) return null
        store.set(key, { status: 'ready', row })
        return row
      } catch {
        if (gen === generation) store.set(key, { status: 'error' })
        return null
      } finally {
        if (inflight.get(key) === promise) inflight.delete(key)
      }
    }

    promise = new Promise((resolve) => {
      queue.push({
        run: async () => resolve(await run()),
        cancel: () => resolve(null),
      })
    })
    inflight.set(key, promise)
    store.set(key, { status: 'loading' })
    pump()
    return promise
  }

  function cancelPending() {
    generation += 1
    for (const job of queue.splice(0)) job.cancel()
    for (const key of [...inflight.keys()]) {
      if (store.get(key)?.status === 'loading') store.delete(key)
      inflight.delete(key)
    }
  }

  return { entry, ensure, cancelPending }
}
