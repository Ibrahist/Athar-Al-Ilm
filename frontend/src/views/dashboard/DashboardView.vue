<template>
  <!-- Pattern: Dashboard / Overview -->
  <div class="max-w-6xl mx-auto px-4 pt-2 pb-10 sm:pt-4">

    <header class="mb-6 sm:mb-8">
      <h1 class="text-xl sm:text-2xl font-semibold text-gray-900">
        {{ auth.user?.full_name ? t('dashboard.welcomeName', { name: auth.user.full_name }) : t('dashboard.welcome') }}
      </h1>
      <p class="text-gray-500 mt-1 text-sm">{{ t('dashboard.subtitle') }}</p>
    </header>

    <!-- Loading skeleton -->
    <div v-if="loading" class="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-pulse" aria-busy="true">
      <div class="lg:col-span-2 space-y-4">
        <div class="bg-gray-100 rounded-2xl h-36" />
        <div class="bg-gray-100 rounded-2xl h-20" />
        <div class="grid grid-cols-2 gap-4">
          <div v-for="i in 4" :key="i" class="bg-gray-100 rounded-2xl h-28" />
        </div>
        <div class="bg-gray-100 rounded-2xl h-40" />
      </div>
      <div class="space-y-4">
        <div class="bg-gray-100 rounded-2xl h-36" />
        <div class="bg-gray-100 rounded-2xl h-48" />
      </div>
    </div>

    <div v-else class="grid grid-cols-1 lg:grid-cols-3 gap-6">

      <!-- Main column -->
      <div class="lg:col-span-2 space-y-6">

        <!-- Continue learning -->
        <section
          v-if="progress.continueLesson"
          class="bg-brand rounded-2xl p-6 text-white shadow-sm"
          aria-labelledby="continue-title"
        >
          <div id="continue-title" class="flex items-center gap-2 text-white/70 text-xs font-semibold uppercase tracking-wider mb-3">
            <i class="pi pi-play-circle text-sm" aria-hidden="true" />
            {{ t('dashboard.continueLearning') }}
          </div>
          <p class="text-white/80 text-sm">{{ progress.continueLesson.subject_title }}</p>
          <p class="text-xl font-semibold mb-5 leading-snug">{{ progress.continueLesson.lesson_title }}</p>
          <RouterLink
            :to="{ name: 'lesson', params: { lessonSlug: progress.continueLesson.lesson_slug } }"
            class="inline-flex items-center justify-center gap-2 min-h-11 bg-white text-brand font-semibold text-sm rounded-xl px-5 hover:bg-white/90 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {{ t('dashboard.resume') }}
            <i class="pi pi-arrow-right text-xs icon-dir" aria-hidden="true" />
          </RouterLink>
        </section>

        <ResumeCard />

        <!-- Overall progress -->
        <section
          v-if="enrolledCount > 0"
          class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm"
          aria-labelledby="overall-title"
        >
          <div class="flex items-start justify-between gap-4 mb-3">
            <div class="min-w-0">
              <h2 id="overall-title" class="text-sm font-semibold text-gray-900">{{ t('dashboard.overallProgress') }}</h2>
              <p class="text-xs text-gray-500 mt-0.5">
                {{ t('dashboard.overallDesc', { completed: overallCompleted, total: overallTotal }) }}
              </p>
            </div>
            <span class="text-2xl font-semibold text-brand tabular-nums shrink-0">{{ overallPercent }}%</span>
          </div>
          <ProgressBar :value="overallPercent" size="md" :label="t('dashboard.overallProgress')" />
        </section>

        <!-- Stats -->
        <div class="grid grid-cols-2 gap-4">
          <div class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
            <div class="w-10 h-10 rounded-xl bg-brand/10 text-brand flex items-center justify-center mb-3">
              <i class="pi pi-check-circle text-base" aria-hidden="true" />
            </div>
            <div class="text-2xl sm:text-3xl font-semibold text-gray-900 tabular-nums">{{ progress.totalCompleted }}</div>
            <div class="text-xs text-gray-500 mt-1">{{ t('dashboard.lessonsCompleted') }}</div>
          </div>

          <div class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
            <div class="w-10 h-10 rounded-xl bg-brand/10 text-brand flex items-center justify-center mb-3">
              <i class="pi pi-book text-base" aria-hidden="true" />
            </div>
            <div class="text-2xl sm:text-3xl font-semibold text-gray-900 tabular-nums">{{ enrolledCount }}</div>
            <div class="text-xs text-gray-500 mt-1">{{ t('dashboard.tracksEnrolled') }}</div>
          </div>

          <div class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
            <div class="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center mb-3">
              <i class="pi pi-bolt text-base" :class="streakIconClass" aria-hidden="true" />
            </div>
            <div class="text-2xl sm:text-3xl font-semibold tabular-nums" :class="progress.currentStreak > 0 ? 'text-gray-900' : 'text-gray-500'">
              {{ progress.currentStreak }}
            </div>
            <div class="text-xs text-gray-500 mt-1">{{ t('dashboard.dayStreak') }}</div>
            <div class="text-xs font-medium mt-1" :class="streakTextClass">{{ streakSubtext }}</div>
          </div>

          <div class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
            <div class="w-10 h-10 rounded-xl bg-brand/10 text-brand flex items-center justify-center mb-3">
              <i class="pi pi-clock text-base" aria-hidden="true" />
            </div>
            <div class="text-2xl sm:text-3xl font-semibold tabular-nums" :class="progress.lastActivity ? 'text-gray-900' : 'text-gray-500'">
              {{ lastActivityLabel }}
            </div>
            <div class="text-xs text-gray-500 mt-1">{{ t('dashboard.lastActivity') }}</div>
            <div v-if="lastActivityDate" class="text-xs text-gray-500 mt-1">{{ lastActivityDate }}</div>
            <div v-else class="text-xs font-medium text-brand mt-1">{{ t('dashboard.noActivityYet') }}</div>
          </div>
        </div>

        <!-- Tracks -->
        <section v-if="enrolledCount > 0" aria-labelledby="tracks-title" class="space-y-4">
          <h2 id="tracks-title" class="text-sm font-semibold text-gray-500 uppercase tracking-wider">{{ t('dashboard.yourTracks') }}</h2>

          <article
            v-for="slug in progress.enrolledTracks"
            :key="slug"
            class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm"
          >
            <template v-if="trackStats[slug]">
              <div class="flex items-start justify-between gap-4 mb-3">
                <div class="min-w-0">
                  <h3 class="font-semibold text-gray-900 truncate">
                    <RouterLink
                      :to="{ name: 'track', params: { trackSlug: slug } }"
                      class="hover:text-brand transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand rounded"
                    >
                      {{ trackStats[slug].track_title }}
                    </RouterLink>
                  </h3>
                  <p class="text-xs text-gray-500 mt-0.5">
                    {{ trackStats[slug].completed_lessons }} / {{ trackStats[slug].total_lessons }} {{ t('dashboard.lessons') }}
                  </p>
                </div>
                <span class="text-lg font-semibold text-brand tabular-nums shrink-0">{{ trackStats[slug].percent }}%</span>
              </div>
              <ProgressBar :value="trackStats[slug].percent" size="md" :label="trackStats[slug].track_title" />

              <ul v-if="trackStats[slug].subjects?.length" class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5">
                <li v-for="subj in trackStats[slug].subjects" :key="subj.subject_slug">
                  <RouterLink
                    :to="{ name: 'subject', params: { trackSlug: slug, subjectSlug: subj.subject_slug } }"
                    class="block h-full border border-gray-200 rounded-xl p-4 hover:border-brand/40 hover:bg-gray-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    <p class="font-semibold text-gray-900 text-sm leading-snug line-clamp-2 mb-3">{{ subj.subject_title }}</p>
                    <ProgressBar :value="subj.percent" :label="subj.subject_title" />
                    <div class="flex items-center justify-between gap-2 mt-2 text-xs text-gray-500">
                      <span>{{ subj.completed_lessons }} / {{ subj.total_lessons }} {{ t('dashboard.lessons') }}</span>
                      <span class="font-semibold text-brand tabular-nums">{{ subj.percent }}%</span>
                    </div>
                  </RouterLink>
                </li>
              </ul>
            </template>

            <p v-else-if="trackStats[slug] === null" class="text-sm text-gray-500">
              {{ t('dashboard.trackProgressError') }}
            </p>

            <div v-else class="animate-pulse space-y-3" aria-busy="true">
              <div class="bg-gray-100 rounded h-4 w-1/2" />
              <div class="bg-gray-100 rounded-full h-2.5" />
              <div class="bg-gray-100 rounded h-16" />
            </div>
          </article>
        </section>

        <!-- No enrollment yet -->
        <EmptyState
          v-else
          :title="t('dashboard.emptyTitle')"
          :description="t('dashboard.emptyDesc')"
        >
          <template #action>
            <RouterLink
              to="/learn"
              class="inline-flex items-center justify-center min-h-11 bg-brand text-white px-6 rounded-xl text-sm font-semibold hover:bg-brand/90 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {{ t('dashboard.browseCurriculum') }}
            </RouterLink>
          </template>
        </EmptyState>

      </div>

      <!-- Sidebar -->
      <aside class="lg:col-span-1 space-y-4">

        <!-- Streak -->
        <section class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm text-center" aria-labelledby="streak-title">
          <i class="pi pi-bolt text-3xl mb-2 transition-colors" :class="streakIconClass" aria-hidden="true" />
          <h2 id="streak-title" class="sr-only">{{ t('dashboard.dayStreak') }}</h2>
          <div class="text-4xl font-semibold tabular-nums transition-colors" :class="progress.currentStreak > 0 ? 'text-gray-900' : 'text-gray-500'">
            {{ progress.currentStreak }}
          </div>
          <div class="text-sm text-gray-500 mt-1">{{ t('dashboard.dayStreak') }}</div>
          <div v-if="progress.longestStreak > 1" class="text-xs text-gray-500 mt-1">
            {{ t('dashboard.bestStreak', { count: progress.longestStreak }) }}
          </div>
          <div class="text-xs font-medium mt-2" :class="streakTextClass">{{ streakSubtext }}</div>
        </section>

        <!-- Badges -->
        <section v-if="features.isEnabled('badges')" class="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
          <h2 class="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">{{ t('badges.earned') }}</h2>
          <div v-if="badges.earned.length" class="grid grid-cols-4 gap-3">
            <div v-for="b in badges.earned" :key="b.id" :title="b.name" class="flex flex-col items-center gap-1">
              <div class="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden">
                <img v-if="b.icon_url" :src="b.icon_url" :alt="b.name" class="w-full h-full object-cover" />
                <i v-else class="pi pi-trophy text-amber-600" aria-hidden="true" />
              </div>
              <span class="text-xs text-gray-500 text-center leading-tight line-clamp-2">{{ b.name }}</span>
            </div>
          </div>
          <p v-else class="text-xs text-gray-500">{{ t('badges.noBadges') }}</p>
        </section>

        <!-- Explore -->
        <section class="bg-white border border-gray-200 rounded-2xl p-3 shadow-sm" aria-labelledby="explore-title">
          <h2 id="explore-title" class="text-xs font-semibold text-gray-500 uppercase tracking-wider px-2 pt-2 pb-2">{{ t('dashboard.exploreLabel') }}</h2>
          <nav class="space-y-1">
            <RouterLink
              v-for="link in exploreLinks"
              :key="link.to"
              :to="link.to"
              class="group flex items-center gap-3 min-h-11 px-2 py-2 rounded-xl text-gray-700 hover:bg-gray-50 hover:text-brand transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
            >
              <span class="w-8 h-8 rounded-lg bg-brand/10 text-brand flex items-center justify-center shrink-0">
                <i :class="link.icon" class="text-sm" aria-hidden="true" />
              </span>
              <span class="text-sm font-medium">{{ t(link.label) }}</span>
            </RouterLink>
          </nav>
        </section>

      </aside>
    </div>

  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import { useProgressStore } from '@/stores/progress'
import { useFeaturesStore } from '@/stores/features'
import { useBadgesStore } from '@/stores/badges'
import { formatDate } from '@/utils/datetime'
import { percentOf } from '@/utils/chartData'
import ProgressBar from '@/components/common/ProgressBar.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import ResumeCard from '@/components/audio/ResumeCard.vue'

const auth = useAuthStore()
const progress = useProgressStore()
const features = useFeaturesStore()
const badges = useBadgesStore()
const { t } = useI18n()

const loading = ref(true)
// Per track: undefined = still loading, null = failed, object = loaded.
const trackStats = ref({})

const exploreLinks = [
  { to: '/learn', icon: 'pi pi-list', label: 'dashboard.browseCurriculum' },
  { to: '/library', icon: 'pi pi-book', label: 'dashboard.openLibrary' },
  { to: '/videos', icon: 'pi pi-video', label: 'dashboard.watchVideos' },
]

const enrolledCount = computed(() => progress.enrolledTracks.length)

const loadedTracks = computed(() => Object.values(trackStats.value).filter(Boolean))
const overallCompleted = computed(() => loadedTracks.value.reduce((n, s) => n + (s.completed_lessons || 0), 0))
const overallTotal = computed(() => loadedTracks.value.reduce((n, s) => n + (s.total_lessons || 0), 0))
const overallPercent = computed(() => Math.round(percentOf(overallCompleted.value, overallTotal.value)))

// Parse "YYYY-MM-DD" as local midnight (not UTC) to avoid timezone off-by-one
function parseLocalDate(str) {
  const [y, m, d] = str.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function localToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function dayDiff(dateStr) {
  if (!dateStr) return null
  return Math.round((localToday() - parseLocalDate(dateStr)) / 86400000)
}

const lastActivityLabel = computed(() => {
  const diff = dayDiff(progress.lastActivity)
  if (diff === null) return '—'
  if (diff === 0) return t('dashboard.today')
  if (diff === 1) return t('dashboard.yesterday')
  return t('dashboard.daysAgo', { count: diff })
})

const lastActivityDate = computed(() => {
  if (!progress.lastActivity) return null
  return formatDate(parseLocalDate(progress.lastActivity))
})

// Icon colour scales with streak length; contrast kept at 3:1 or better on white
const streakIconClass = computed(() => {
  const s = progress.currentStreak
  if (s === 0) return 'text-gray-500'
  if (s < 3) return 'text-amber-600'
  if (s < 7) return 'text-orange-600'
  return 'text-red-600'
})

// At risk = last activity was yesterday and user hasn't studied today yet
const streakAtRisk = computed(() => {
  if (!progress.lastActivity || progress.currentStreak === 0) return false
  return dayDiff(progress.lastActivity) === 1
})

const streakTextClass = computed(() => {
  if (progress.currentStreak === 0) return 'text-brand'
  if (streakAtRisk.value) return 'text-orange-700'
  return 'text-emerald-700'
})

const streakSubtext = computed(() => {
  if (progress.currentStreak === 0) return t('dashboard.startStreak')
  if (streakAtRisk.value) return t('dashboard.streakAtRisk')
  return t('dashboard.streakActive')
})

async function loadTrackStats() {
  await Promise.all(
    progress.enrolledTracks.map(async (slug) => {
      trackStats.value[slug] = (await progress.fetchTrackProgress(slug)) ?? null
    })
  )
}

onMounted(async () => {
  // Figures must reflect the latest completions, so bypass both caches.
  progress.loaded = false
  progress.trackProgressCache = {}
  trackStats.value = {}
  await progress.fetchProgress()
  await loadTrackStats()
  if (features.isEnabled('badges')) badges.fetchEarned(true)
  loading.value = false
})
</script>
