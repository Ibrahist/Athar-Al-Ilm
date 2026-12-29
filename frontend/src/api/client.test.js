// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import axios from 'axios'
import client from './client'

function httpError(status, config) {
  return Object.assign(new Error(`HTTP ${status}`), {
    response: status ? { status, data: {} } : undefined,
    config,
  })
}

function ok(config) {
  return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config }
}

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    clear: () => data.clear(),
  }
}

describe('client 401 refresh', () => {
  let adapter
  let refreshPost

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.clear()
    localStorage.setItem('access_token', 'old')
    localStorage.setItem('refresh_token', 'r1')
    // Only the fresh token is accepted by the API.
    adapter = vi.fn(async (config) => {
      if (config.headers.Authorization !== 'Bearer new') throw httpError(401, config)
      return ok(config)
    })
    client.defaults.adapter = adapter
    refreshPost = vi.spyOn(axios, 'post')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('shares one refresh between parallel 401s and retries both', async () => {
    refreshPost.mockImplementation(() => new Promise(resolve => {
      setTimeout(() => resolve({ data: { access: 'new' } }), 10)
    }))

    const [a, b] = await Promise.all([client.get('/a/'), client.get('/b/')])

    expect(a.data.ok).toBe(true)
    expect(b.data.ok).toBe(true)
    expect(refreshPost).toHaveBeenCalledTimes(1)
    expect(refreshPost.mock.calls[0][1]).toEqual({ refresh: 'r1' })
    expect(localStorage.getItem('access_token')).toBe('new')
  })

  it('keeps tokens when the refresh fails with a network error', async () => {
    refreshPost.mockRejectedValue(httpError(undefined))

    await expect(client.get('/a/')).rejects.toThrow('HTTP 401')

    expect(localStorage.getItem('access_token')).toBe('old')
    expect(localStorage.getItem('refresh_token')).toBe('r1')
  })

  it('keeps tokens when the refresh fails with a 5xx', async () => {
    refreshPost.mockRejectedValue(httpError(503))

    await expect(client.get('/a/')).rejects.toThrow('HTTP 401')

    expect(localStorage.getItem('access_token')).toBe('old')
    expect(localStorage.getItem('refresh_token')).toBe('r1')
  })

  it.each([400, 401])('clears tokens when the server rejects the refresh with %i', async (status) => {
    refreshPost.mockRejectedValue(httpError(status))

    await expect(client.get('/a/')).rejects.toThrow('HTTP 401')

    expect(localStorage.getItem('access_token')).toBeNull()
    expect(localStorage.getItem('refresh_token')).toBeNull()
  })

  it('does not try to refresh when the request opts out', async () => {
    await expect(client.post('/auth/logout/', {}, { skipAuthRefresh: true })).rejects.toThrow('HTTP 401')

    expect(refreshPost).not.toHaveBeenCalled()
    expect(localStorage.getItem('access_token')).toBe('old')
  })
})
