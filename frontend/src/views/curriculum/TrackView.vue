<template>
  <!-- Pattern: Detail / Record -->
  <div class="max-w-7xl mx-auto px-4 pt-2 pb-10 sm:pt-4">

    <!-- Loading -->
    <div v-if="loading">
      <div class="bg-gray-100 rounded-2xl h-24 w-2/3 mb-10 animate-pulse" />
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
        <div v-for="n in 3" :key="n" class="bg-gray-100 rounded-2xl h-40 animate-pulse" />
      </div>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl text-sm">
      {{ error }}
    </div>

    <template v-else-if="track">
      <!-- Track header -->
      <header class="mb-6 flex items-start gap-3 sm:gap-4">
        <RouterLink
          to="/learn"
          :aria-label="t('track.backToTracks')"
          :title="t('track.backToTracks')"
          class="shrink-0 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-600 hover:border-brand/30 hover:text-brand transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <i class="pi pi-arrow-left icon-dir text-sm" aria-hidden="true" />
        </RouterLink>

        <div class="min-w-0 flex-1 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div class="min-w-0 flex items-start gap-4">
            <span
              class="hidden sm:inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
              aria-hidden="true"
            >
              <i :class="['pi', trackIcon, 'text-xl']" />
            </span>
            <div class="min-w-0">
              <h1 class="text-2xl sm:text-3xl font-semibold text-gray-900 mb-2">{{ track.title }}</h1>
              <p class="text-gray-600 max-w-2xl">{{ stripSiteBrand(track.description) }}</p>

              <!-- Available translation languages -->
              <div v-if="track.languages?.length && features.isEnabled('ai_translation')" class="flex items-center gap-2 mt-3 flex-wrap">
                <span class="text-xs text-gray-500">{{ t('track.availableIn') }}</span>
                <TrackLanguages :languages="track.languages" :max="6" />
              </div>
            </div>
          </div>

          <!-- Enroll button (authenticated users only) -->
          <div v-if="auth.isLoggedIn" class="shrink-0 self-start sm:self-auto">
            <button
              v-if="!progress.isEnrolled(track.slug)"
              :disabled="progress.enrolling"
              @click="handleEnroll"
              class="flex items-center gap-2 min-h-11 bg-brand hover:bg-brand/90 disabled:opacity-60 text-white px-5 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-2"
            >
              <i class="pi pi-plus text-xs" aria-hidden="true" />
              {{ progress.enrolling ? t('track.enrolling') : (enrollError ? t('track.retry') : t('track.enroll')) }}
            </button>
            <div
              v-else
              class="flex min-h-11 items-center gap-2 bg-brand/10 text-brand border border-brand/20 px-5 rounded-xl text-sm font-semibold"
            >
              <i class="pi pi-check-circle text-sm" aria-hidden="true" />
              {{ t('track.enrolled') }}
            </div>
            <p v-if="enrollError" role="alert" class="mt-2 text-sm text-red-700 max-w-xs">{{ enrollError }}</p>
          </div>
          <RouterLink
            v-else
            :to="{ name: 'login', query: { redirect: $route.fullPath } }"
            class="shrink-0 self-start sm:self-auto inline-flex min-h-11 items-center border border-brand/30 text-brand hover:bg-brand/5 px-5 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            {{ t('track.loginToEnroll') }}
          </RouterLink>
        </div>
      </header>

      <!-- Track progress (logged-in learners; 0% is shown too) -->
      <div v-if="auth.isLoggedIn" class="mb-8 max-w-2xl">
        <div class="mb-2 flex items-center justify-between gap-3 text-xs">
          <span class="inline-flex min-w-0 items-center gap-1.5 font-medium text-gray-700">
            <i :class="['pi', trackStateMeta.icon, 'shrink-0']" aria-hidden="true" />
            <span class="truncate">{{ t(trackStateMeta.label) }}</span>
          </span>
          <span class="shrink-0 tabular-nums font-medium text-gray-600">
            <template v-if="trackTotal > 0">{{ trackCompleted }}/{{ trackTotal }} · </template>{{ trackPercent }}%
          </span>
        </div>
        <ProgressBar size="md" :value="trackPercent" :label="t('curriculum.progressLabel')" />
      </div>

      <div class="mb-6 empty:hidden">
        <ResumeCard />
      </div>

      <!-- Subjects -->
      <h2 class="text-lg font-semibold text-gray-900 mb-4">{{ t('track.subjects') }}</h2>

      <div v-if="track.subjects?.length === 0" class="text-gray-500 text-sm">
        {{ t('track.noSubjects') }}
      </div>

      <div v-else class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
        <RouterLink
          v-for="subject in track.subjects"
          :key="subject.id"
          :to="{ name: 'subject', params: { trackSlug: $route.params.trackSlug, subjectSlug: subject.slug } }"
          class="group flex h-full flex-col bg-white border rounded-2xl p-5 shadow-sm hover:shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          :class="subjectState(subject.slug) === 'completed'
            ? 'border-brand/30 hover:border-brand/50'
            : 'border-gray-200 hover:border-brand/30'"
        >
          <div class="flex items-start gap-3">
            <span
              class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
              aria-hidden="true"
            >
              <i :class="['pi', iconForCurriculum(subject.slug, subject.title), 'text-lg']" />
            </span>
            <div class="min-w-0 flex-1">
              <h3 class="font-semibold text-gray-900 group-hover:text-brand transition-colors line-clamp-2">
                {{ subject.title }}
              </h3>
              <p class="mt-1 text-sm text-gray-500 line-clamp-2">{{ subject.description }}</p>
            </div>
          </div>

          <div class="mt-auto pt-5">
            <template v-if="auth.isLoggedIn">
              <div class="mb-2 flex items-center justify-between gap-3 text-xs">
                <span class="inline-flex min-w-0 items-center gap-1.5 font-medium text-gray-700">
                  <i :class="['pi', STATE_META[subjectState(subject.slug)].icon, 'shrink-0']" aria-hidden="true" />
                  <span class="truncate">{{ t(STATE_META[subjectState(subject.slug)].label) }}</span>
                </span>
                <span class="shrink-0 tabular-nums font-medium text-gray-600">{{ subjectPercent(subject.slug) }}%</span>
              </div>
              <ProgressBar :value="subjectPercent(subject.slug)" :label="t('curriculum.progressLabel')" />
            </template>

            <div class="mt-4 flex items-center justify-between gap-3 text-sm font-semibold text-brand">
              <span v-if="subjectLessons(subject.slug) > 0" class="text-xs font-normal text-gray-500">
                {{ t('curriculum.lessonsCount', { n: subjectLessons(subject.slug) }) }}
              </span>
              <span v-else />
              <span class="inline-flex items-center gap-1.5">
                {{ t(auth.isLoggedIn ? STATE_META[subjectState(subject.slug)].action : 'curriculum.actionStart') }}
                <i class="pi pi-arrow-right icon-dir text-xs" aria-hidden="true" />
              </span>
            </div>
          </div>
        </RouterLink>
      </div>
    </template>

    <!-- Language choice on enroll -->
    <EnrollLanguageModal
      v-if="showEnrollModal"
      :track-title="track?.title || ''"
      :languages="languages"
      :enrolling="progress.enrolling"
      @confirm="confirmEnroll"
      @cancel="showEnrollModal = false"
    />

  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onServerPrefetch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { curriculumApi } from '@/api/curriculum'
import { useAuthStore } from '@/stores/auth'
import { useProgressStore } from '@/stores/progress'
import { useFeaturesStore } from '@/stores/features'
import EnrollLanguageModal from '@/components/EnrollLanguageModal.vue'
import TrackLanguages from '@/components/TrackLanguages.vue'
import ProgressBar from '@/components/common/ProgressBar.vue'
import ResumeCard from '@/components/audio/ResumeCard.vue'
import { useSsrDataStore } from '@/stores/ssrData'
import { useSeo, SEO_ORIGIN } from '@/composables/useSeo'
import { stripSiteBrand } from '@/utils/stripSiteBrand'
import { iconForCurriculum } from './curriculumIcons'

const route = useRoute()
const auth = useAuthStore()
const progress = useProgressStore()
const features = useFeaturesStore()
const ssr = useSsrDataStore()
const { t } = useI18n()

const ssrKey = `track:${route.params.trackSlug}`
const track = ref(ssr.get(ssrKey))
const loading = ref(track.value == null)
const error = ref('')
const trackProgressData = ref(null)
const enrollError = ref('')
// Bumped on every load so a slow response for a previous track is dropped.
let loadSeq = 0

const showEnrollModal = ref(false)
const languages = ref([])
const languagesLoaded = ref(false)

const STATE_META = {
  completed:     { icon: 'pi-check-circle', label: 'curriculum.statusCompleted',  action: 'curriculum.actionReview' },
  'in-progress': { icon: 'pi-play-circle',  label: 'curriculum.statusInProgress', action: 'curriculum.actionContinue' },
  'not-started': { icon: 'pi-circle',       label: 'curriculum.statusNotStarted', action: 'curriculum.actionStart' },
}

const trackIcon = computed(() => iconForCurriculum(track.value?.slug, track.value?.title))

const trackPercent = computed(() => trackProgressData.value?.percent ?? 0)
const trackCompleted = computed(() => trackProgressData.value?.completed_lessons ?? 0)
const trackTotal = computed(() => trackProgressData.value?.total_lessons ?? 0)
const trackStateMeta = computed(() => {
  if (trackPercent.value === 100) return STATE_META.completed
  return trackCompleted.value > 0 ? STATE_META['in-progress'] : STATE_META['not-started']
})

// Prerender the public track so its subjects + SEO meta land in the static HTML.
onServerPrefetch(async () => {
  try {
    track.value = await curriculumApi.getTrack(route.params.trackSlug)
    ssr.set(ssrKey, track.value)
  } catch {
    /* leave empty; client surfaces the error */
  } finally {
    loading.value = false
  }
})

useSeo(() => {
  const tr = track.value
  if (!tr) return {}
  const url = `${SEO_ORIGIN}/learn/${tr.slug}`
  return {
    title: tr.meta_title || tr.title,
    description: stripSiteBrand(tr.meta_description || tr.description),
    url,
    image: tr.og_image || tr.thumbnail_url || undefined,
    // Beta tracks are already excluded from the sitemap/prerender, but this
    // is a cheap extra guard in case a tester's link ever gets crawled directly.
    noindex: tr.is_beta || undefined,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Course',
      name: tr.title,
      description: stripSiteBrand(tr.description),
      url,
      provider: { '@type': 'Organization', name: 'Athar Al \'Ilm', url: SEO_ORIGIN },
    },
  }
})

function subjectData(slug) {
  return trackProgressData.value?.subjects?.find(s => s.subject_slug === slug) ?? null
}

function subjectPercent(slug) {
  return subjectData(slug)?.percent ?? 0
}

function subjectLessons(slug) {
  return subjectData(slug)?.total_lessons ?? 0
}

function subjectState(slug) {
  const d = subjectData(slug)
  if (d && d.total_lessons > 0 && d.percent === 100) return 'completed'
  if (d && d.completed_lessons > 0) return 'in-progress'
  return 'not-started'
}

async function handleEnroll() {
  enrollError.value = ''
  // Offer a language choice when translations are available; otherwise enroll directly.
  if (features.isEnabled('ai_translation') && !languagesLoaded.value) {
    try { languages.value = await curriculumApi.getLanguages() } catch { languages.value = [] }
    languagesLoaded.value = true
  }
  if (features.isEnabled('ai_translation') && languages.value.length) {
    showEnrollModal.value = true
  } else {
    await enrollWith()
  }
}

// An undefined language keeps the learner's saved track language (see the progress store).
async function enrollWith(language) {
  try {
    await progress.enrollTrack(track.value.slug, language)
  } catch {
    enrollError.value = t('track.enrollError')
  }
}

async function confirmEnroll(language) {
  await enrollWith(language)
  showEnrollModal.value = false
}

async function loadTrack(slug) {
  const seq = ++loadSeq
  error.value = ''
  try {
    // Keep the prerendered/hydrated track; only fetch if we have nothing for this slug.
    if (!track.value || track.value.slug !== slug) {
      const next = await curriculumApi.getTrack(slug)
      if (seq !== loadSeq) return
      track.value = next
    }
    loading.value = false
    if (auth.isLoggedIn) {
      await progress.fetchProgress()
      if (seq !== loadSeq) return
      // Always fetch fresh — don't serve a stale cached 0% result
      delete progress.trackProgressCache[slug]
      const data = await progress.fetchTrackProgress(slug)
      if (seq !== loadSeq) return
      trackProgressData.value = data
    }
  } catch (e) {
    if (seq !== loadSeq) return
    error.value = e.response?.status === 404 ? t('track.notFound') : t('track.loadError')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

watch(() => route.params.trackSlug, (slug) => {
  if (!slug) return
  track.value = null
  trackProgressData.value = null
  showEnrollModal.value = false
  enrollError.value = ''
  loading.value = true
  loadTrack(slug)
})

onMounted(() => loadTrack(route.params.trackSlug))
</script>
