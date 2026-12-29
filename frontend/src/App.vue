<template>
  <div id="athar-app">
    <AppHeader v-if="!route.meta.fullScreen" />
    <!-- Home page: hero sits behind the transparent header (no padding needed).
         Admin pages (fullScreen): own their own chrome entirely, no header padding.
         All other pages: add padding so content isn't hidden under the fixed header. -->
    <main
      class="min-h-screen"
      :class="[
        (isHomePage || route.meta.fullScreen) ? '' : 'pt-24',
        playerBarVisible ? 'pb-[calc(7rem+env(safe-area-inset-bottom))]' : '',
      ]"
    >
      <EmailVerificationBanner v-if="!route.meta.fullScreen" />
      <RouterView />
    </main>

    <MiniPlayer :bar-hidden="playerBarHidden" />

    <!-- Global admin-authored pop-up modals (logged-in users, normal pages) -->
    <AnnouncementModal v-if="features.isEnabled('announcement_modals')" />

    <!-- Badge celebration popups (logged-in users, normal pages) -->
    <BadgeRewardModal v-if="features.isEnabled('badges')" />
  </div>
</template>

<script setup>
import { computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useHead } from '@unhead/vue'
import { useAuthStore } from '@/stores/auth'
import { useFeaturesStore } from '@/stores/features'
import { usePlayerStore } from '@/stores/player'
import { clearLastLesson } from '@/utils/lessonAudio'
import AppHeader from '@/components/common/AppHeader.vue'
import MiniPlayer from '@/components/audio/MiniPlayer.vue'
import AnnouncementModal from '@/components/AnnouncementModal.vue'
import BadgeRewardModal from '@/components/BadgeRewardModal.vue'
import EmailVerificationBanner from '@/components/EmailVerificationBanner.vue'

const auth     = useAuthStore()
const features = useFeaturesStore()
const player   = usePlayerStore()
const route    = useRoute()

const isHomePage = computed(() => route.name === 'home')

// The bar hides on admin and Quran pages, and on the lesson whose page already has its own player.
const playerBarHidden = computed(() => (
  !!route.meta.fullScreen
  || route.name === 'quran'
  || route.name === 'quran-dua'
  || (route.name === 'lesson' && route.params.lessonSlug === player.current?.slug)
))
const playerBarVisible = computed(() => player.hasItem && !playerBarHidden.value)

// Logging out ends playback and forgets the last lesson, so the next learner on this device doesn't see it.
watch(() => auth.isLoggedIn, (signedIn, wasSignedIn) => {
  if (wasSignedIn && !signedIn) {
    player.close()
    clearLastLesson()
  }
})

// Keep auth/personalized routes out of search indexes (they're also excluded
// from prerender + sitemap). Overrides the index.html default robots tag.
useHead(() => (route.meta.noindex ? { meta: [{ name: 'robots', content: 'noindex, nofollow' }] } : {}))

onMounted(() => {
  // Restore session from localStorage on app load
  // Only a rejected token ends the session; a network/5xx failure keeps it.
  if (auth.token) {
    auth.fetchUser().catch((err) => {
      if (err?.response?.status === 401) auth.logout()
    })
  }
  // Load the effective feature-flag map (works for anonymous users too).
  features.loadFlags()
})
</script>
