import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { progressApi } from '@/api/progress'

export const useProgressStore = defineStore('progress', () => {
  const completedLessons = ref(new Set())
  const enrolledTracks = ref([])
  const trackLanguages = ref({})       // { track_slug: lang_code }
  const currentStreak = ref(0)
  const longestStreak = ref(0)
  const totalCompleted = ref(0)
  const continueLesson = ref(null)
  const lastActivity = ref(null)

  const trackProgressCache = ref({})
  const tracksProgress = ref({})       // { track_slug: percent } for ALL published tracks

  const loaded = ref(false)
  const marking = ref(false)
  const unmarking = ref(false)
  const enrolling = ref(false)

  // Bumped on reset() (logout). Responses that started before a reset are
  // dropped so a slow request can't repopulate the previous learner's state.
  let generation = 0

  async function fetchProgress() {
    if (loaded.value) return
    const gen = generation
    try {
      const data = await progressApi.getProgress()
      if (gen !== generation) return
      completedLessons.value = new Set(data.completed_lessons)
      totalCompleted.value = data.total_lessons_completed
      enrolledTracks.value = data.enrolled_tracks || []
      trackLanguages.value = data.track_languages || {}
      currentStreak.value = data.current_streak_days || 0
      longestStreak.value = data.longest_streak_days || 0
      continueLesson.value = data.continue_learning || null
      lastActivity.value = data.last_activity || null
      loaded.value = true
    } catch {
      // unauthenticated or network error — stay empty
    }
  }

  async function markComplete(slug) {
    if (marking.value) return
    marking.value = true
    const gen = generation
    try {
      await progressApi.markComplete(slug)
      if (gen !== generation) return
      completedLessons.value.add(slug)
      totalCompleted.value++
      clearTrackFigures()
      // Refresh full progress to get updated streak and continue-learning
      loaded.value = false
      await fetchProgress()
    } finally {
      marking.value = false
    }
  }

  async function uncompleteLesson(slug) {
    if (unmarking.value) return
    unmarking.value = true
    const gen = generation
    try {
      await progressApi.uncompleteLesson(slug)
      if (gen !== generation) return
      completedLessons.value.delete(slug)
      totalCompleted.value = Math.max(0, totalCompleted.value - 1)
      clearTrackFigures()
      loaded.value = false
      await fetchProgress()
    } finally {
      unmarking.value = false
    }
  }

  // Cached percentages are stale once a completion changes; bars refetch them.
  function clearTrackFigures() {
    trackProgressCache.value = {}
    tracksProgress.value = {}
  }

  // Enrolling without an explicit language keeps the saved track language;
  // sending '' here would erase the learner's choice on the server.
  async function enrollTrack(trackSlug, language) {
    if (enrolling.value) return
    const lang = language ?? getTrackLanguage(trackSlug)
    const gen = generation
    enrolling.value = true
    try {
      const res = await progressApi.enrollTrack(trackSlug, lang)
      if (gen !== generation) return
      if (!enrolledTracks.value.includes(trackSlug)) {
        enrolledTracks.value.push(trackSlug)
      }
      trackLanguages.value = { ...trackLanguages.value, [trackSlug]: res?.language ?? lang }
    } finally {
      enrolling.value = false
    }
  }

  async function setTrackLanguage(trackSlug, language = '') {
    const res = await progressApi.setTrackLanguage(trackSlug, language)
    trackLanguages.value = { ...trackLanguages.value, [trackSlug]: res?.language || '' }
    return res?.language || ''
  }

  function getTrackLanguage(trackSlug) {
    return trackLanguages.value[trackSlug] || ''
  }

  async function unenrollTrack(trackSlug) {
    await progressApi.unenrollTrack(trackSlug)
    enrolledTracks.value = enrolledTracks.value.filter(s => s !== trackSlug)
    delete trackProgressCache.value[trackSlug]
  }

  async function fetchTrackProgress(trackSlug) {
    if (trackProgressCache.value[trackSlug]) return trackProgressCache.value[trackSlug]
    const gen = generation
    try {
      const data = await progressApi.getTrackProgress(trackSlug)
      if (gen !== generation) return null
      trackProgressCache.value[trackSlug] = data
      return data
    } catch {
      return null
    }
  }

  async function fetchTracksProgress() {
    const gen = generation
    try {
      const data = await progressApi.getTracksProgress()
      if (gen !== generation) return
      tracksProgress.value = data
    } catch {
      // unauthenticated or network error — stay empty
    }
  }

  function isCompleted(slug) {
    return completedLessons.value.has(slug)
  }

  function isEnrolled(trackSlug) {
    return enrolledTracks.value.includes(trackSlug)
  }

  function isTrackComplete(trackSlug) {
    return tracksProgress.value[trackSlug] === 100
  }

  function reset() {
    generation++
    completedLessons.value = new Set()
    enrolledTracks.value = []
    trackLanguages.value = {}
    currentStreak.value = 0
    longestStreak.value = 0
    totalCompleted.value = 0
    continueLesson.value = null
    lastActivity.value = null
    trackProgressCache.value = {}
    tracksProgress.value = {}
    loaded.value = false
  }

  return {
    completedLessons,
    enrolledTracks,
    trackLanguages,
    currentStreak,
    longestStreak,
    totalCompleted,
    continueLesson,
    lastActivity,
    trackProgressCache,
    tracksProgress,
    loaded,
    marking,
    unmarking,
    enrolling,
    fetchProgress,
    markComplete,
    uncompleteLesson,
    enrollTrack,
    setTrackLanguage,
    getTrackLanguage,
    unenrollTrack,
    fetchTrackProgress,
    fetchTracksProgress,
    isCompleted,
    isEnrolled,
    isTrackComplete,
    reset,
  }
})
