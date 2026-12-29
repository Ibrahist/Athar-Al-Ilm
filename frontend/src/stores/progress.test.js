import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const { mockApi } = vi.hoisted(() => ({ mockApi: {} }))

vi.mock('@/api/progress', () => ({ progressApi: mockApi }))

import { useProgressStore } from './progress.js'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const progressPayload = {
  completed_lessons: ['lesson-a'],
  total_lessons_completed: 1,
  enrolled_tracks: ['track-1'],
  track_languages: { 'track-1': 'sw' },
  current_streak_days: 2,
  longest_streak_days: 3,
  continue_learning: null,
  last_activity: null,
}

beforeEach(() => {
  setActivePinia(createPinia())
  for (const k of Object.keys(mockApi)) delete mockApi[k]
  Object.assign(mockApi, {
    getProgress: vi.fn().mockResolvedValue(progressPayload),
    markComplete: vi.fn().mockResolvedValue({}),
    uncompleteLesson: vi.fn().mockResolvedValue({ lesson_slug: 'lesson-a', completed: false }),
    enrollTrack: vi.fn().mockResolvedValue({ language: 'sw' }),
    getTrackProgress: vi.fn().mockResolvedValue({ subjects: [] }),
    getTracksProgress: vi.fn().mockResolvedValue({ 'track-1': 50 }),
  })
})

describe('progress store reset', () => {
  it('drops a progress response that was in flight during logout', async () => {
    const store = useProgressStore()
    const pending = deferred()
    mockApi.getProgress.mockReturnValueOnce(pending.promise)

    const fetching = store.fetchProgress()
    store.reset()
    pending.resolve(progressPayload)
    await fetching

    expect(store.isCompleted('lesson-a')).toBe(false)
    expect(store.totalCompleted).toBe(0)
    expect(store.enrolledTracks).toEqual([])
    expect(store.loaded).toBe(false)
  })

  it('drops a track progress response that was in flight during logout', async () => {
    const store = useProgressStore()
    const pending = deferred()
    mockApi.getTrackProgress.mockReturnValueOnce(pending.promise)

    const fetching = store.fetchTrackProgress('track-1')
    store.reset()
    pending.resolve({ subjects: [{ subject_slug: 'x' }] })
    await expect(fetching).resolves.toBeNull()

    expect(store.trackProgressCache).toEqual({})
  })

  it('drops tracks progress that was in flight during logout', async () => {
    const store = useProgressStore()
    const pending = deferred()
    mockApi.getTracksProgress.mockReturnValueOnce(pending.promise)

    const fetching = store.fetchTracksProgress()
    store.reset()
    pending.resolve({ 'track-1': 100 })
    await fetching

    expect(store.tracksProgress).toEqual({})
  })

  it('does not add a lesson completed after logout', async () => {
    const store = useProgressStore()
    const pending = deferred()
    mockApi.markComplete.mockReturnValueOnce(pending.promise)

    const marking = store.markComplete('lesson-b')
    store.reset()
    pending.resolve({})
    await marking

    expect(store.isCompleted('lesson-b')).toBe(false)
    expect(store.totalCompleted).toBe(0)
  })

  it('still loads normally when no reset happens', async () => {
    const store = useProgressStore()
    await store.fetchProgress()

    expect(store.isCompleted('lesson-a')).toBe(true)
    expect(store.totalCompleted).toBe(1)
    expect(store.loaded).toBe(true)
  })
})

describe('progress store enrollment language', () => {
  it('keeps the saved track language when enrolling without a choice', async () => {
    const store = useProgressStore()
    await store.fetchProgress()

    await store.enrollTrack('track-1')

    expect(mockApi.enrollTrack).toHaveBeenCalledWith('track-1', 'sw')
    expect(store.getTrackLanguage('track-1')).toBe('sw')
  })

  it('uses an explicit language when the learner picks one', async () => {
    const store = useProgressStore()
    await store.fetchProgress()
    mockApi.enrollTrack.mockResolvedValueOnce({ language: 'ar' })

    await store.enrollTrack('track-1', 'ar')

    expect(mockApi.enrollTrack).toHaveBeenCalledWith('track-1', 'ar')
    expect(store.getTrackLanguage('track-1')).toBe('ar')
  })

  it('rejects so the caller can show an error and retry', async () => {
    const store = useProgressStore()
    mockApi.enrollTrack.mockRejectedValueOnce(new Error('network'))

    await expect(store.enrollTrack('track-2')).rejects.toThrow('network')
    expect(store.enrolling).toBe(false)
    expect(store.isEnrolled('track-2')).toBe(false)
  })
})

describe('progress store undo completion', () => {
  it('removes the lesson and refreshes progress', async () => {
    const store = useProgressStore()
    await store.fetchProgress()
    mockApi.getProgress.mockResolvedValueOnce({
      ...progressPayload,
      completed_lessons: [],
      total_lessons_completed: 0,
    })

    await store.uncompleteLesson('lesson-a')

    expect(mockApi.uncompleteLesson).toHaveBeenCalledWith('lesson-a')
    expect(store.isCompleted('lesson-a')).toBe(false)
    expect(store.totalCompleted).toBe(0)
    expect(store.unmarking).toBe(false)
  })

  it('keeps the lesson marked when the request fails', async () => {
    const store = useProgressStore()
    await store.fetchProgress()
    mockApi.uncompleteLesson.mockRejectedValueOnce(new Error('boom'))

    await expect(store.uncompleteLesson('lesson-a')).rejects.toThrow('boom')
    expect(store.isCompleted('lesson-a')).toBe(true)
    expect(store.unmarking).toBe(false)
  })
})
