import { defineStore } from 'pinia'
import { ref } from 'vue'
import { badgesApi } from '@/api/badges'

// Queue of just-earned badges awaiting their celebration popup, plus the
// learner's full earned list for the dashboard.
export const useBadgesStore = defineStore('badges', () => {
  const queue = ref([])      // unseen badges to pop, one at a time
  const earned = ref([])     // all earned badges (dashboard)
  const earnedLoaded = ref(false)
  // Bumped on reset so a request started before logout can't refill the queue.
  let generation = 0

  async function fetchUnseen() {
    const gen = generation
    try {
      const unseen = await badgesApi.getUnseen()
      if (gen !== generation) return
      // Append any not already queued (avoid duplicates across polls).
      const have = new Set(queue.value.map(b => b.id))
      unseen.forEach(b => { if (!have.has(b.id)) queue.value.push(b) })
    } catch { /* ignore */ }
  }

  async function fetchEarned(force = false) {
    if (earnedLoaded.value && !force) return
    const gen = generation
    try {
      const mine = await badgesApi.getMine()
      if (gen !== generation) return
      earned.value = mine
      earnedLoaded.value = true
    } catch { /* ignore */ }
  }

  async function dismissCurrent() {
    const b = queue.value[0]
    if (b) {
      badgesApi.markSeen(b.id).catch(() => {})
      queue.value.shift()
    }
  }

  function reset() {
    generation++
    queue.value = []
    earned.value = []
    earnedLoaded.value = false
  }

  return { queue, earned, earnedLoaded, fetchUnseen, fetchEarned, dismissCurrent, reset }
})
