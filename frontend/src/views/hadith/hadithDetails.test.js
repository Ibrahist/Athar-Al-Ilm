import { describe, expect, it } from 'vitest'
import { createHadithDetails } from './hadithDetails.js'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createHadithDetails', () => {
  it('caches a loaded detail per language and id', async () => {
    const calls = []
    const store = new Map()
    const details = createHadithDetails({
      store,
      fetchOne: async (id, lang) => {
        calls.push(`${lang}:${id}`)
        return { id, lang }
      },
    })
    await details.ensure('sw', '1')
    await details.ensure('sw', '1')
    await details.ensure('en', '1')
    expect(calls).toEqual(['sw:1', 'en:1'])
    expect(details.entry('sw', '1')).toEqual({ status: 'ready', row: { id: '1', lang: 'sw' } })
  })

  it('never runs more than three requests at once', async () => {
    const gates = []
    let active = 0
    let peak = 0
    const details = createHadithDetails({
      store: new Map(),
      fetchOne: (id) => {
        active += 1
        peak = Math.max(peak, active)
        const gate = deferred()
        gates.push(gate)
        return gate.promise.finally(() => {
          active -= 1
        })
      },
    })
    const all = ['1', '2', '3', '4', '5'].map(id => details.ensure('en', id))
    expect(active).toBe(3)
    while (gates.length) {
      gates.shift().resolve({})
      await new Promise(r => setTimeout(r, 0))
    }
    await Promise.all(all)
    expect(peak).toBe(3)
  })

  it('shares one in-flight request for the same key', async () => {
    let calls = 0
    const gate = deferred()
    const details = createHadithDetails({
      store: new Map(),
      fetchOne: () => {
        calls += 1
        return gate.promise
      },
    })
    const a = details.ensure('en', '9')
    const b = details.ensure('en', '9')
    gate.resolve({ id: '9' })
    await Promise.all([a, b])
    expect(calls).toBe(1)
  })

  it('records an error and allows a retry', async () => {
    let fail = true
    const details = createHadithDetails({
      store: new Map(),
      fetchOne: async (id) => {
        if (fail) throw new Error('down')
        return { id }
      },
    })
    expect(await details.ensure('en', '4')).toBeNull()
    expect(details.entry('en', '4').status).toBe('error')
    fail = false
    expect(await details.ensure('en', '4')).toEqual({ id: '4' })
    expect(details.entry('en', '4').status).toBe('ready')
  })

  it('drops queued work on cancelPending and lets a later request start again', async () => {
    const gates = {}
    const details = createHadithDetails({
      store: new Map(),
      fetchOne: (id) => {
        gates[id] = deferred()
        return gates[id].promise
      },
    })
    details.ensure('sw', 'a')
    details.ensure('sw', 'b')
    details.ensure('sw', 'c')
    const queued = details.ensure('sw', 'd')
    details.cancelPending()
    expect(await queued).toBeNull()
    expect(details.entry('sw', 'd')).toBeNull()
    gates.a.resolve({})
    gates.b.resolve({})
    gates.c.resolve({})
    await new Promise(r => setTimeout(r, 0))
    const again = details.ensure('en', 'd')
    expect(gates.d).toBeDefined()
    gates.d.resolve({ id: 'd' })
    expect(await again).toEqual({ id: 'd' })
  })

  it('does not let a response that finished after cancel overwrite the store', async () => {
    const gate = deferred()
    const store = new Map()
    const details = createHadithDetails({ store, fetchOne: () => gate.promise })
    const p = details.ensure('sw', '7')
    details.cancelPending()
    gate.resolve({ id: '7', lang: 'sw' })
    expect(await p).toBeNull()
    expect(store.has('sw:7')).toBe(false)
  })
})
