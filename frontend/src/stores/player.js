import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useProgressStore } from '@/stores/progress'
import {
  SPEEDS,
  listenedPercent,
  loadPosition,
  loadSpeed,
  rememberAudioDuration,
  rememberLessonAudio,
  resumeSeconds,
  saveSpeed,
} from '@/utils/lessonAudio'

// One sound at a time. The <audio> element lives in components/audio/MiniPlayer.vue
// and is handed to this store with attach(); every player surface talks to it here.
const COMPLETE_AT = 0.95
const SEEK_STEP = 10
const RESTART_AFTER = 3

export const usePlayerStore = defineStore('player', () => {
  const queue = ref([])
  const index = ref(-1)
  const playing = ref(false)
  const position = ref(0)
  const duration = ref(0)
  const speed = ref(loadSpeed())
  const resumedAt = ref(0)
  // Bumped whenever a saved position or length changes, so views that show
  // listening progress re-read localStorage.
  const listenVersion = ref(0)

  let el = null
  let lastPersist = 0
  let switching = false
  const blocked = new Set()
  const pending = new Set()

  const current = computed(() => (index.value >= 0 ? queue.value[index.value] : null))
  const hasItem = computed(() => current.value !== null)
  const hasNext = computed(() => index.value >= 0 && index.value < queue.value.length - 1)

  function attach(node) {
    if (typeof window === 'undefined') return
    if (el) window.removeEventListener('pagehide', flush)
    el = node || null
    if (el) {
      el.playbackRate = speed.value
      window.addEventListener('pagehide', flush)
    }
  }

  function persist(seconds) {
    const item = current.value
    if (!item) return
    rememberLessonAudio({
      slug: item.slug,
      title: item.title,
      url: item.url,
      position: seconds,
      speaker: item.speaker,
      trackSlug: item.trackSlug,
      subjectSlug: item.subjectSlug,
    })
    listenVersion.value++
  }

  function flush() {
    if (!el || !current.value || switching) return
    persist(el.ended ? 0 : el.currentTime)
  }

  function load(at) {
    index.value = at
    const item = queue.value[at]
    position.value = 0
    duration.value = 0
    resumedAt.value = 0
    lastPersist = 0
    switching = true
    syncMediaMetadata(item)
    if (!el) return
    el.src = item.url
    el.play().catch(() => {})
  }

  function playQueue(items, startIndex = 0) {
    const source = Array.isArray(items) ? items : []
    const start = source[startIndex]
    const list = source.filter(item => item?.url)
    if (!list.length) return
    flush()
    queue.value = list
    const at = start ? list.findIndex(item => item.url === start.url && item.slug === start.slug) : -1
    load(at >= 0 ? at : 0)
  }

  function play() {
    if (el && current.value) el.play().catch(() => {})
  }

  function toggle() {
    if (!el || !current.value) return
    if (el.paused) play()
    else el.pause()
  }

  function next() {
    flush()
    if (hasNext.value) load(index.value + 1)
    else el?.pause()
  }

  function prev() {
    if (position.value > RESTART_AFTER || index.value <= 0) seek(0)
    else {
      flush()
      load(index.value - 1)
    }
  }

  function seek(seconds) {
    if (!el || !duration.value) return
    const to = Math.min(Math.max(0, seconds), duration.value)
    el.currentTime = to
    position.value = to
    lastPersist = to
    persist(to)
  }

  function seekBy(delta) {
    seek((el?.currentTime || 0) + delta)
  }

  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed.value) + 1) % SPEEDS.length]
    speed.value = next
    if (el) el.playbackRate = next
    saveSpeed(next)
  }

  function close() {
    flush()
    if (el) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
    queue.value = []
    index.value = -1
    playing.value = false
    position.value = 0
    duration.value = 0
    resumedAt.value = 0
    clearMediaSession()
  }

  function progressFor(url) {
    void listenVersion.value
    return listenedPercent(url)
  }

  function onLoaded() {
    const item = current.value
    if (!el || !item) return
    switching = false
    duration.value = Number.isFinite(el.duration) ? el.duration : 0
    el.playbackRate = speed.value
    rememberAudioDuration(item.url, duration.value)
    listenVersion.value++
    const resume = resumeSeconds(loadPosition(item.url), duration.value)
    if (!resume) return
    el.currentTime = resume
    position.value = resume
    resumedAt.value = resume
    lastPersist = resume
  }

  function onTime() {
    const item = current.value
    if (!el || !item) return
    position.value = el.currentTime
    if (duration.value && el.currentTime / duration.value >= COMPLETE_AT) markListened(item)
    if (Math.abs(el.currentTime - lastPersist) < 5) return
    lastPersist = el.currentTime
    persist(el.currentTime)
  }

  function onPlay() {
    const item = current.value
    playing.value = true
    switching = false
    resumedAt.value = 0
    if (item) blocked.delete(item.slug)
    syncMediaSession()
    setPlaybackState('playing')
  }

  function onPause() {
    playing.value = false
    setPlaybackState('paused')
    flush()
  }

  function onEnded() {
    const item = current.value
    playing.value = false
    position.value = 0
    resumedAt.value = 0
    lastPersist = 0
    if (!item) return
    persist(0)
    markListened(item)
    if (hasNext.value) load(index.value + 1)
    else setPlaybackState('paused')
  }

  // Completion counts only for enrolled, signed-in learners. A failed attempt is
  // retried the next time the learner plays this lesson, not on every tick.
  async function markListened(item) {
    const auth = useAuthStore()
    if (!auth.isLoggedIn || !item.trackSlug || !item.slug) return
    if (blocked.has(item.slug) || pending.has(item.slug)) return
    const progress = useProgressStore()
    pending.add(item.slug)
    try {
      if (!progress.loaded) await progress.fetchProgress()
      if (!progress.loaded) throw new Error('progress unavailable')
      if (!progress.isEnrolled(item.trackSlug) || progress.isCompleted(item.slug)) return
      await progress.markComplete(item.slug)
    } catch {
      blocked.add(item.slug)
    } finally {
      pending.delete(item.slug)
    }
  }

  function mediaSession() {
    return typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null
  }

  function setMediaAction(session, action, handler) {
    try {
      session.setActionHandler(action, handler)
    } catch {
      /* this browser does not support the action */
    }
  }

  function setPlaybackState(state) {
    const session = mediaSession()
    if (session) session.playbackState = state
  }

  function syncMediaMetadata(item) {
    const session = mediaSession()
    if (!session || !item || typeof MediaMetadata === 'undefined') return
    session.metadata = new MediaMetadata({
      title: item.title,
      artist: item.speaker || '',
      album: "Athar Al 'Ilm",
    })
  }

  function syncMediaSession() {
    const session = mediaSession()
    if (!session) return
    setMediaAction(session, 'play', play)
    setMediaAction(session, 'pause', () => el?.pause())
    setMediaAction(session, 'previoustrack', prev)
    setMediaAction(session, 'nexttrack', next)
    setMediaAction(session, 'seekbackward', (details) => seekBy(-(details?.seekOffset || SEEK_STEP)))
    setMediaAction(session, 'seekforward', (details) => seekBy(details?.seekOffset || SEEK_STEP))
    setMediaAction(session, 'seekto', (details) => {
      if (Number.isFinite(details?.seekTime)) seek(details.seekTime)
    })
  }

  function clearMediaSession() {
    const session = mediaSession()
    if (!session) return
    for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto']) {
      setMediaAction(session, action, null)
    }
    session.metadata = null
    session.playbackState = 'none'
  }

  return {
    queue,
    index,
    current,
    hasItem,
    hasNext,
    playing,
    position,
    duration,
    speed,
    resumedAt,
    listenVersion,
    attach,
    playQueue,
    play,
    toggle,
    next,
    prev,
    seek,
    cycleSpeed,
    close,
    progressFor,
    onLoaded,
    onTime,
    onPlay,
    onPause,
    onEnded,
  }
})
