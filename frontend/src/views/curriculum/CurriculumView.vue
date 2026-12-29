<template>
  <!-- Pattern: List / Index -->
  <div class="max-w-6xl mx-auto px-4 pt-2 pb-10 sm:pt-4">

    <!-- Page Header -->
    <div
      class="mb-6"
      :class="bannerActive ? 'rounded-2xl overflow-hidden relative px-6 py-12 sm:py-16' : ''"
      :style="bannerActive ? {
        backgroundImage: `url(${bannerImage})`,
        backgroundSize: 'cover', backgroundPosition: 'center'
      } : {}"
    >
      <h1
        class="text-2xl sm:text-3xl font-semibold mb-1.5"
        :class="bannerActive ? '' : 'text-gray-900'"
        :style="bannerActive ? {
          color: bannerTextColor,
          fontSize: bannerFontSize + 'px',
          textShadow: bannerTextShadow ? '0 1px 6px rgba(0,0,0,.55)' : 'none',
        } : {}"
      >{{ bannerActive && bannerTitle ? bannerTitle : t('curriculum.title') }}</h1>
      <p
        :class="bannerActive ? '' : 'text-gray-500'"
        :style="bannerActive ? {
          color: bannerTextColor,
          opacity: 0.9,
          fontSize: Math.max(14, Math.round(bannerFontSize * 0.45)) + 'px',
          textShadow: bannerTextShadow ? '0 1px 6px rgba(0,0,0,.55)' : 'none',
        } : {}"
      >{{ bannerActive && bannerSubtitle ? bannerSubtitle : t('curriculum.subtitle') }}</p>
    </div>

    <div class="mb-6 empty:hidden">
      <ResumeCard />
    </div>

    <RouterLink
      v-if="lastLesson"
      :to="{ name: 'lesson', params: { lessonSlug: lastLesson.slug } }"
      class="mb-6 flex items-center gap-3 rounded-xl border border-brand/15 bg-brand/[0.04] px-4 py-3 transition-colors hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
    >
      <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-white" aria-hidden="true">
        <i class="pi pi-play text-sm" />
      </span>
      <span class="min-w-0">
        <span class="block text-xs font-semibold uppercase tracking-wide text-brand">{{ t('lesson.continueListening') }}</span>
        <span class="block truncate text-sm text-gray-800">{{ lastLesson.title }}</span>
      </span>
      <span class="ms-auto shrink-0 text-sm tabular-nums text-brand">{{ formatAudioTime(lastLesson.position) }}</span>
    </RouterLink>

    <!-- Category tabs: one scrollable row, never wrapping -->
    <div class="mb-4 flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap py-1 -my-1 px-1 -mx-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <button
        v-for="cat in categoryTabs"
        :key="cat.slug"
        type="button"
        :aria-pressed="activeCategory === cat.slug ? 'true' : 'false'"
        @click="activeCategory = cat.slug"
        :class="activeCategory === cat.slug
          ? 'bg-brand text-white border-brand'
          : 'bg-white text-gray-600 border-gray-200 hover:border-brand/30 hover:text-brand'"
        class="inline-flex shrink-0 items-center gap-1.5 min-h-11 text-sm font-medium px-4 rounded-xl border transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
      >
        <img
          v-if="cat.icon_url && features.isEnabled('learn_page_media')"
          :src="cat.icon_url"
          class="w-4 h-4 rounded-sm object-cover shrink-0"
          :class="activeCategory === cat.slug ? 'invert' : ''"
          alt=""
        />
        {{ cat.title }}
      </button>
    </div>

    <!-- Toolbar row: search + sort -->
    <div class="mb-3 flex min-w-0 items-center gap-2">
      <div class="relative min-w-0 flex-1">
        <span class="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none">
          <i class="pi pi-search text-sm text-gray-500" aria-hidden="true" />
        </span>
        <input
          v-model="searchQuery"
          type="search"
          :aria-label="t('curriculum.searchLabel')"
          :placeholder="t('curriculum.searchPlaceholder')"
          class="w-full min-h-11 ps-9 text-sm bg-white border border-gray-200 rounded-xl
                 focus:outline-none focus:ring-2 focus:ring-brand/10 focus:border-brand/50
                 placeholder-gray-500 transition-colors"
          :class="searchQuery ? 'pe-9' : 'pe-3'"
        />
        <button
          v-if="searchQuery"
          type="button"
          :aria-label="t('curriculum.clearSearch')"
          @click="searchQuery = ''"
          class="absolute end-0 top-1/2 -translate-y-1/2 min-h-11 min-w-11 flex items-center justify-center
                 text-gray-500 hover:text-gray-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 rounded-xl"
        >
          <i class="pi pi-times text-xs" aria-hidden="true" />
        </button>
      </div>

      <select
        v-model="sortOrder"
        :aria-label="t('curriculum.sortLabel')"
        class="shrink-0 min-h-11 w-[9.5rem] sm:w-44 text-sm whitespace-nowrap bg-white border border-gray-200 rounded-xl px-3
               focus:outline-none focus:ring-2 focus:ring-brand/10 focus:border-brand/50
               text-gray-700 cursor-pointer transition-colors"
      >
        <option value="default">{{ t('curriculum.sortDefault') }}</option>
        <option value="az">{{ t('curriculum.sortAZ') }}</option>
        <option value="za">{{ t('curriculum.sortZA') }}</option>
      </select>
    </div>

    <!-- Filter row: level + enrolment chips scroll on one line; view toggle stays pinned -->
    <div class="mb-6 flex min-w-0 items-center gap-2">
      <div class="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap py-1 -my-1 px-1 -mx-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <select
          v-if="activeCategory !== 'all' && levelOptions.length"
          v-model="activeLevel"
          :aria-label="t('curriculum.levelLabel')"
          class="shrink-0 min-h-11 text-sm whitespace-nowrap bg-white border border-gray-200 rounded-xl px-3
                 focus:outline-none focus:ring-2 focus:ring-brand/10 focus:border-brand/50
                 text-gray-700 cursor-pointer transition-colors"
        >
          <option value="">{{ t('curriculum.allLevels') }}</option>
          <option v-for="lvl in levelOptions" :key="lvl.slug" :value="lvl.slug">{{ lvl.name }}</option>
        </select>

        <template v-if="auth.isLoggedIn">
          <button
            v-for="f in filterOptions"
            :key="f.value"
            type="button"
            :aria-pressed="filterMode === f.value ? 'true' : 'false'"
            @click="filterMode = f.value"
            :class="filterMode === f.value
              ? 'bg-brand text-white border-brand'
              : 'bg-white text-gray-600 border-gray-200 hover:border-brand/30 hover:text-brand'"
            class="shrink-0 inline-flex items-center min-h-11 text-sm font-medium px-3.5 rounded-xl border transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            {{ f.label }}
          </button>
        </template>
      </div>

      <!-- View mode toggle -->
      <div class="shrink-0 flex items-center bg-gray-100 rounded-xl p-1 gap-0.5">
        <button v-tooltip.top="t('curriculum.viewIcon')"
          @click="viewMode = 'icon'"
          :aria-label="t('curriculum.viewIcon')"
          :aria-pressed="viewMode === 'icon' ? 'true' : 'false'"
          :class="viewMode === 'icon' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'"
          class="w-11 h-11 inline-flex items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <i class="pi pi-th-large text-sm" aria-hidden="true" />
        </button>
        <button v-tooltip.top="t('curriculum.viewCard')"
          @click="viewMode = 'card'"
          :aria-label="t('curriculum.viewCard')"
          :aria-pressed="viewMode === 'card' ? 'true' : 'false'"
          :class="viewMode === 'card' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'"
          class="w-11 h-11 inline-flex items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <i class="pi pi-id-card text-sm" aria-hidden="true" />
        </button>
      </div>
    </div>

    <!-- Loading skeleton -->
    <div v-if="loading" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
      <div
        v-for="n in 3" :key="n"
        class="bg-gray-100 rounded-2xl animate-pulse"
        :class="viewMode === 'card' ? 'h-64' : 'h-44'"
      />
    </div>

    <!-- Error -->
    <div
      v-else-if="error"
      class="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl text-sm"
    >
      {{ error }}
    </div>

    <!-- No tracks at all -->
    <EmptyState
      v-else-if="tracks.length === 0"
      :title="t('curriculum.emptyTitle')"
      :description="t('curriculum.empty')"
    >
      <template #action>
        <RouterLink
          to="/quran"
          class="inline-flex items-center justify-center min-h-11 px-4 rounded-xl bg-brand text-white text-sm font-semibold hover:bg-brand-dark transition-colors"
        >
          {{ t('curriculum.emptyCta') }}
        </RouterLink>
      </template>
    </EmptyState>

    <!-- No results from search/filter -->
    <EmptyState
      v-else-if="displayedTracks.length === 0"
      :title="t('curriculum.noResults')"
      :description="t('curriculum.noResultsHint')"
      :clear-label="t('curriculum.clearFilters')"
      @clear="clearFilters"
    />

    <!-- Track grid (icon or card view) -->
    <div v-else class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
      <RouterLink
        v-for="track in displayedTracks"
        :key="track.id"
        :to="{ name: 'track', params: { trackSlug: track.slug } }"
        class="group flex h-full flex-col overflow-hidden bg-white rounded-2xl border shadow-sm transition-all hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        :class="auth.isLoggedIn && progress.isTrackComplete(track.slug)
          ? 'border-brand/30 hover:border-brand/50'
          : 'border-gray-200 hover:border-brand/30'"
      >
        <!-- Card view: thumbnail or brand-tinted icon hero -->
        <div v-if="viewMode === 'card'" class="relative h-36 overflow-hidden">
          <img
            v-if="track.thumbnail_url"
            :src="track.thumbnail_url"
            :alt="track.title"
            class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
          />
          <div v-else class="flex h-full w-full items-center justify-center bg-brand/10 text-brand" aria-hidden="true">
            <i :class="['pi', iconFor(track), 'text-5xl']" />
          </div>
        </div>

        <div class="flex flex-1 flex-col p-5">
          <div class="flex items-start gap-3">
            <span
              v-if="viewMode === 'icon'"
              class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
              aria-hidden="true"
            >
              <i :class="['pi', iconFor(track), 'text-lg']" />
            </span>
            <div class="min-w-0 flex-1">
              <span
                v-if="track.is_beta"
                class="mb-1.5 inline-block text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded"
              >
                {{ t('curriculum.beta') }}
              </span>
              <h2 class="text-base font-semibold text-gray-900 group-hover:text-brand transition-colors line-clamp-2">
                {{ track.title }}
              </h2>
              <p class="mt-1 text-sm text-gray-500 line-clamp-2">{{ stripSiteBrand(track.description) }}</p>
            </div>
          </div>

          <TrackLanguages :languages="track.languages" :title="t('curriculum.availableIn')" class="mt-3" />

          <div class="mt-auto pt-5">
            <template v-if="auth.isLoggedIn">
              <div class="mb-2 flex items-center justify-between gap-3 text-xs">
                <span class="inline-flex min-w-0 items-center gap-1.5 font-medium text-gray-700">
                  <i :class="['pi', STATE_META[trackState(track.slug)].icon, 'shrink-0']" aria-hidden="true" />
                  <span class="truncate">{{ t(STATE_META[trackState(track.slug)].label) }}</span>
                </span>
                <span class="shrink-0 tabular-nums font-medium text-gray-600">{{ trackPercent(track.slug) }}%</span>
              </div>
              <ProgressBar :value="trackPercent(track.slug)" :label="t('curriculum.progressLabel')" />
            </template>

            <span class="mt-4 flex items-center justify-between gap-2 text-sm font-semibold text-brand">
              {{ t(auth.isLoggedIn ? STATE_META[trackState(track.slug)].action : 'curriculum.actionStart') }}
              <i class="pi pi-arrow-right icon-dir text-xs" aria-hidden="true" />
            </span>
          </div>
        </div>
      </RouterLink>
    </div>

  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onServerPrefetch } from 'vue'
import { useI18n } from 'vue-i18n'
import { curriculumApi } from '@/api/curriculum'
import { useAuthStore } from '@/stores/auth'
import { useProgressStore } from '@/stores/progress'
import { useSsrDataStore } from '@/stores/ssrData'
import { useSeo, SEO_ORIGIN } from '@/composables/useSeo'
import { useFeaturesStore } from '@/stores/features'
import TrackLanguages from '@/components/TrackLanguages.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import ProgressBar from '@/components/common/ProgressBar.vue'
import ResumeCard from '@/components/audio/ResumeCard.vue'
import { formatAudioTime, loadLastLesson } from '@/utils/lessonAudio'
import { stripSiteBrand } from '@/utils/stripSiteBrand'
import { iconForCurriculum } from './curriculumIcons'

const { t } = useI18n()
const auth = useAuthStore()
const progress = useProgressStore()
const ssr = useSsrDataStore()
const features = useFeaturesStore()

const ssrKey = 'tracks'
const tracks = ref(ssr.get(ssrKey) ?? [])
const loading = ref(ssr.get(ssrKey) == null)
const error = ref('')

const bannerSsrKey = 'learnBanner'
const bannerCache = ssr.get(bannerSsrKey) ?? {}
const bannerImage = ref(bannerCache.banner_image ?? '')
const bannerTitle = ref(bannerCache.banner_title ?? '')
const bannerSubtitle = ref(bannerCache.banner_subtitle ?? '')
const bannerTextColor = ref(bannerCache.banner_text_color ?? '#ffffff')
const bannerFontSize = ref(bannerCache.banner_font_size ?? 30)
const bannerTextShadow = ref(bannerCache.banner_text_shadow ?? false)
const bannerActive = computed(() => !!bannerImage.value && features.isEnabled('learn_page_media'))

function applyBannerSettings(s) {
  bannerImage.value = s.banner_image || ''
  bannerTitle.value = s.banner_title || ''
  bannerSubtitle.value = s.banner_subtitle || ''
  bannerTextColor.value = s.banner_text_color || '#ffffff'
  bannerFontSize.value = s.banner_font_size || 30
  bannerTextShadow.value = !!s.banner_text_shadow
}

// Prerender the track list so /learn ships the full grid + ItemList JSON-LD.
onServerPrefetch(async () => {
  try {
    tracks.value = await curriculumApi.getTracks()
    ssr.set(ssrKey, tracks.value)
  } catch {
    /* leave empty; client surfaces the error */
  } finally {
    loading.value = false
  }
  try {
    const s = await curriculumApi.getLearnSettings()
    applyBannerSettings(s)
    ssr.set(bannerSsrKey, s)
  } catch {
    /* banner is optional — never let it affect the tracks grid */
  }
})

useSeo(() => ({
  title: 'Learning Tracks',
  description: 'Browse Athar Al \'Ilm’s structured Islamic learning tracks — scholar-verified curriculum from beginner to advanced, free forever.',
  url: `${SEO_ORIGIN}/learn`,
  jsonLd: tracks.value.length
    ? {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'Athar Al \'Ilm Learning Tracks',
        itemListElement: tracks.value.map((tr, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: tr.title,
          url: `${SEO_ORIGIN}/learn/${tr.slug}`,
          item: tr.description
            ? {
                '@type': 'Course',
                name: tr.title,
                description: stripSiteBrand(tr.description),
                url: `${SEO_ORIGIN}/learn/${tr.slug}`,
                provider: { '@type': 'Organization', name: 'Athar Al \'Ilm', url: SEO_ORIGIN },
              }
            : undefined,
        })),
      }
    : undefined,
}))

const lastLesson = ref(null)
const viewMode = ref('card')      // 'icon' | 'card' — default to card view
const searchQuery = ref('')
const sortOrder = ref('default')  // 'default' | 'az' | 'za'
const filterMode = ref('all')     // 'all' | 'enrolled' | 'not-enrolled'
const activeCategory = ref('all') // 'all' | category slug
const activeLevel = ref('')       // '' (any level) | level slug, scoped to activeCategory

const filterOptions = computed(() => [
  { value: 'all',          label: t('curriculum.filterAll') },
  { value: 'enrolled',     label: t('curriculum.filterEnrolled') },
  { value: 'not-enrolled', label: t('curriculum.filterNotEnrolled') },
])

// Tabs are derived from the tracks actually returned — a category with no
// published tracks never gets a stray tab, and no separate API call is needed.
const categoryTabs = computed(() => {
  const seen = new Map()
  for (const track of tracks.value) {
    if (track.category && !seen.has(track.category.slug)) {
      seen.set(track.category.slug, { title: track.category.title, icon_url: track.category.icon_url || '' })
    }
  }
  return [
    { slug: 'all', title: t('curriculum.allTracks'), icon_url: '' },
    ...[...seen.entries()].map(([slug, v]) => ({ slug, title: v.title, icon_url: v.icon_url })),
  ]
})

const levelOptions = computed(() => {
  if (activeCategory.value === 'all') return []
  const seen = new Map()
  for (const track of tracks.value) {
    if (track.category?.slug === activeCategory.value && track.level && !seen.has(track.level.slug)) {
      seen.set(track.level.slug, track.level.name)
    }
  }
  return [...seen.entries()].map(([slug, name]) => ({ slug, name }))
})

watch(activeCategory, () => { activeLevel.value = '' })

const displayedTracks = computed(() => {
  let result = tracks.value

  if (activeCategory.value !== 'all') {
    result = result.filter(track => track.category?.slug === activeCategory.value)
  }
  if (activeLevel.value) {
    result = result.filter(track => track.level?.slug === activeLevel.value)
  }

  if (searchQuery.value.trim()) {
    const q = searchQuery.value.toLowerCase()
    result = result.filter(track =>
      track.title.toLowerCase().includes(q) ||
      stripSiteBrand(track.description || '').toLowerCase().includes(q)
    )
  }

  if (auth.isLoggedIn) {
    if (filterMode.value === 'enrolled')
      result = result.filter(track => progress.isEnrolled(track.slug))
    else if (filterMode.value === 'not-enrolled')
      result = result.filter(track => !progress.isEnrolled(track.slug))
  }

  if (sortOrder.value === 'az') result = [...result].sort((a, b) => a.title.localeCompare(b.title))
  else if (sortOrder.value === 'za') result = [...result].sort((a, b) => b.title.localeCompare(a.title))
  else result = [...result]

  // Completed tracks always sink to the bottom, regardless of sort mode.
  if (auth.isLoggedIn) {
    const incomplete = result.filter(track => !progress.isTrackComplete(track.slug))
    const complete = result.filter(track => progress.isTrackComplete(track.slug))
    result = [...incomplete, ...complete]
  }

  return result
})

function clearFilters() {
  searchQuery.value = ''
  sortOrder.value = 'default'
  filterMode.value = 'all'
  activeCategory.value = 'all'
  activeLevel.value = ''
}

// --- Progress & status ---

const STATE_META = {
  completed:      { icon: 'pi-check-circle', label: 'curriculum.statusCompleted',  action: 'curriculum.actionReview' },
  'in-progress':  { icon: 'pi-play-circle',  label: 'curriculum.statusInProgress', action: 'curriculum.actionContinue' },
  'not-started':  { icon: 'pi-circle',       label: 'curriculum.statusNotStarted', action: 'curriculum.actionStart' },
}

function trackPercent(slug) {
  return progress.tracksProgress[slug] ?? 0
}

function trackState(slug) {
  if (progress.isTrackComplete(slug)) return 'completed'
  if (trackPercent(slug) > 0) return 'in-progress'
  return 'not-started'
}

function iconFor(track) {
  return iconForCurriculum(track.slug, track.title)
}

onMounted(async () => {
  lastLesson.value = loadLastLesson()
  try {
    // The prerendered/cached list is always built anonymously, so a track
    // scoped to specific testers (audience: 'selected') is never in it — a
    // logged-in user needs a fresh, authenticated fetch to see their own beta
    // tracks. Anonymous visitors can keep the prerendered list as-is.
    if (!tracks.value.length || auth.isLoggedIn) {
      tracks.value = await curriculumApi.getTracks()
    }
    if (auth.isLoggedIn) {
      await progress.fetchProgress()
      progress.fetchTracksProgress()
    }
  } catch {
    error.value = t('curriculum.loadError')
  } finally {
    loading.value = false
  }

  // Refresh in case the banner changed since the last static build.
  curriculumApi.getLearnSettings().then(applyBannerSettings).catch(() => {})
})
</script>
