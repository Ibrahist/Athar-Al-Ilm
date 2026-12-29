<template>
  <!-- Pattern: List / Index -->
  <div class="max-w-4xl mx-auto px-4 pt-2 pb-10 sm:pt-4">

    <!-- Loading -->
    <div v-if="loading">
      <div class="bg-gray-100 rounded-2xl h-20 w-2/3 mb-10 animate-pulse" />
      <div class="space-y-3">
        <div v-for="n in 4" :key="n" class="bg-gray-100 rounded-xl h-16 animate-pulse" />
      </div>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl text-sm">
      {{ error }}
    </div>

    <template v-else-if="subject">
      <!-- Subject header -->
      <div class="mb-8 flex items-start gap-3">
        <RouterLink
          :to="trackTo"
          :aria-label="t('subject.backToTrack')"
          class="-ms-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-700 hover:bg-gray-100 touch-manipulation"
        >
          <i class="pi pi-arrow-left" aria-hidden="true" />
        </RouterLink>
        <div class="min-w-0">
          <h1 class="text-2xl sm:text-3xl font-semibold text-gray-900 mb-2">{{ subject.title }}</h1>
          <p class="text-gray-500">{{ subject.description }}</p>
        </div>
      </div>

      <!-- Progress (logged-in users only) -->
      <div v-if="auth.isLoggedIn && totalLessons > 0" class="mb-8 bg-white border border-gray-100 rounded-2xl p-5 shadow-sm">
        <div class="flex items-center justify-between mb-2.5">
          <span class="text-sm font-medium text-gray-700">{{ t('subject.progressLabel') }}</span>
          <span class="text-sm font-semibold tabular-nums" :class="completedCount === totalLessons ? 'text-emerald-700' : 'text-gray-600'">
            {{ completedCount }}/{{ totalLessons }} {{ t('subject.lessonsCompleted') }}
          </span>
        </div>
        <ProgressBar :value="progressPercent" size="md" :label="t('subject.progressLabel')" />
        <p class="mt-1.5 text-xs text-gray-500">{{ Math.round(progressPercent) }}% {{ t('subject.percentComplete') }}</p>
      </div>

      <!-- Listen controls: play from the top, or prompt for sign-in / enrolment -->
      <div v-if="totalLessons > 0 && (audioAccess !== 'ok' || audioQueue.length)" class="mb-6 flex flex-wrap items-center gap-3">
        <template v-if="audioAccess === 'ok'">
          <button
            type="button"
            class="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white touch-manipulation"
            @click="playAll"
          >
            <i class="pi pi-play" aria-hidden="true" />
            {{ t('subject.playAll') }}
          </button>
          <button
            type="button"
            class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand/30 px-5 text-sm font-semibold text-brand hover:bg-brand/5 touch-manipulation"
            @click="resume"
          >
            <i class="pi pi-history" aria-hidden="true" />
            {{ t('subject.resume') }}
          </button>
        </template>
        <RouterLink
          v-else-if="audioAccess === 'login'"
          :to="loginTo"
          class="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white touch-manipulation"
        >
          <i class="pi pi-sign-in" aria-hidden="true" />
          {{ t('subject.signInToListen') }}
        </RouterLink>
        <button
          v-else
          type="button"
          class="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white disabled:opacity-60 touch-manipulation"
          :disabled="enrolling"
          @click="enroll"
        >
          <i class="pi pi-user-plus" aria-hidden="true" />
          {{ enrolling ? t('subject.enrolling') : t('subject.enrollToListen') }}
        </button>
        <p v-if="enrollFailed" role="alert" class="w-full text-sm text-red-700">{{ t('subject.enrollError') }}</p>
      </div>

      <!-- Lesson list -->
      <h2 class="text-lg font-semibold text-gray-700 mb-4">{{ t('subject.lessons') }}</h2>

      <div v-if="subject.lessons?.length === 0" class="text-gray-500 text-sm">
        {{ t('subject.noLessons') }}
      </div>

      <div v-else class="space-y-3">
        <div
          v-for="(lesson, idx) in subject.lessons"
          :key="lesson.id"
          class="flex items-center gap-2 sm:gap-3 bg-white border rounded-xl px-3 py-3 sm:px-4 sm:py-4 shadow-sm transition-colors"
          :class="rowClass(lesson)"
        >
          <RouterLink
            :to="{ name: 'lesson', params: { lessonSlug: lesson.slug } }"
            class="group flex min-w-0 flex-1 items-center gap-3 sm:gap-4 rounded-lg touch-manipulation"
          >
            <!-- Status circle -->
            <span
              class="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold"
              :class="statusCircleClass(lesson)"
              aria-hidden="true"
            >
              <i v-if="isPlaying(lesson)" class="pi pi-volume-up text-sm" />
              <i v-else-if="isCompleted(lesson.slug)" class="pi pi-check text-sm" />
              <span v-else>{{ idx + 1 }}</span>
            </span>

            <div class="flex-1 min-w-0">
              <p
                class="font-medium line-clamp-2 leading-snug transition-colors"
                :class="isCompleted(lesson.slug) ? 'text-gray-600 group-hover:text-emerald-700' : 'text-gray-900 group-hover:text-emerald-700'"
              >
                {{ lesson.title }}
              </p>
              <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                <span v-if="isPlaying(lesson)" class="font-semibold text-brand">{{ t('subject.nowPlaying') }}</span>
                <span v-else-if="isCompleted(lesson.slug)" class="font-semibold text-emerald-700">{{ t('subject.statusCompleted') }}</span>
                <span v-else-if="isInProgress(lesson.slug)" class="font-semibold text-brand">{{ t('subject.statusInProgress') }}</span>
                <span v-if="stripSiteBrand(lesson.summary)" class="truncate text-gray-500">{{ stripSiteBrand(lesson.summary) }}</span>
              </p>
              <div v-if="listenedFor(lesson) > 0" class="mt-2 max-w-xs">
                <ProgressBar :value="listenedFor(lesson)" :label="t('subject.listened', { percent: listenedFor(lesson) })" />
              </div>
            </div>

            <span v-if="lesson.estimated_minutes" class="hidden flex-shrink-0 text-xs text-gray-500 whitespace-nowrap sm:inline">
              {{ lesson.estimated_minutes }} {{ t('subject.min') }}
            </span>
          </RouterLink>

          <button
            v-if="lesson.audio && audioAccess === 'ok'"
            type="button"
            class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border touch-manipulation"
            :class="isPlaying(lesson)
              ? 'border-brand bg-brand text-white'
              : 'border-brand/30 text-brand hover:bg-brand/5'"
            :aria-label="isPlaying(lesson) ? t('subject.pauseLesson', { title: lesson.title }) : t('subject.playLesson', { title: lesson.title })"
            @click="toggleLesson(lesson)"
          >
            <i :class="isPlaying(lesson) ? 'pi pi-pause' : 'pi pi-play'" aria-hidden="true" />
          </button>
        </div>
      </div>
    </template>

  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onServerPrefetch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { curriculumApi } from '@/api/curriculum'
import ProgressBar from '@/components/common/ProgressBar.vue'
import { useAuthStore } from '@/stores/auth'
import { usePlayerStore } from '@/stores/player'
import { useProgressStore } from '@/stores/progress'
import { useSsrDataStore } from '@/stores/ssrData'
import { useSeo, SEO_ORIGIN } from '@/composables/useSeo'
import { stripSiteBrand } from '@/utils/stripSiteBrand'
import { loadLastLesson } from '@/utils/lessonAudio'

const route = useRoute()
const { t } = useI18n()
const auth = useAuthStore()
const player = usePlayerStore()
const progress = useProgressStore()
const ssr = useSsrDataStore()

const ssrKey = `subject:${route.params.subjectSlug}`
const subject = ref(ssr.get(ssrKey))
const loading = ref(subject.value == null)
const error = ref('')
const enrolling = ref(false)
const enrollFailed = ref(false)
// Bumped on every load so a slow response for a previous subject is dropped.
let loadSeq = 0

// Prerender the public subject so its lesson list + SEO meta render statically.
onServerPrefetch(async () => {
  try {
    subject.value = await curriculumApi.getSubject(route.params.subjectSlug)
    ssr.set(ssrKey, subject.value)
  } catch {
    /* leave empty; client surfaces the error */
  } finally {
    loading.value = false
  }
})

useSeo(() => {
  const s = subject.value
  if (!s) return {}
  const url = `${SEO_ORIGIN}/learn/${s.track_slug}/${s.slug}`
  return {
    title: s.meta_title || s.title,
    description: s.meta_description || s.description,
    url,
    image: s.og_image || s.thumbnail_url || undefined,
    noindex: s.is_beta || undefined,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Course',
      name: s.title,
      description: s.description,
      url,
      provider: { '@type': 'Organization', name: 'Athar Al \'Ilm', url: SEO_ORIGIN },
      isPartOf: s.track_title
        ? { '@type': 'Course', name: s.track_title, url: `${SEO_ORIGIN}/learn/${s.track_slug}` }
        : undefined,
    },
  }
})

const audioAccess = computed(() => subject.value?.audio_access || 'login')
const trackTo = computed(() => ({
  name: 'track',
  params: { trackSlug: subject.value?.track_slug || route.params.trackSlug },
}))
const loginTo = computed(() => ({ name: 'login', query: { redirect: route.fullPath } }))

const totalLessons = computed(() => subject.value?.lessons?.length ?? 0)

const completedCount = computed(() => {
  if (!subject.value?.lessons) return 0
  return subject.value.lessons.filter(l => progress.isCompleted(l.slug)).length
})

const progressPercent = computed(() =>
  totalLessons.value > 0 ? (completedCount.value / totalLessons.value) * 100 : 0
)

// Every lesson in this subject that has audio, in order: the queue behind Play all, Resume and the rows.
const audioQueue = computed(() => {
  if (audioAccess.value !== 'ok') return []
  const s = subject.value
  return (s?.lessons || [])
    .filter(l => l.audio?.url)
    .map(l => ({
      slug: l.slug,
      title: l.title,
      url: l.audio.url,
      speaker: l.audio.speaker || '',
      trackSlug: s.track_slug,
      subjectSlug: s.slug,
    }))
})

const resumeIndex = computed(() => {
  void player.listenVersion
  const queue = audioQueue.value
  if (!queue.length) return -1
  const last = loadLastLesson()
  const saved = last ? queue.findIndex(item => item.slug === last.slug) : -1
  if (saved >= 0) return saved
  const open = queue.findIndex(item => !progress.isCompleted(item.slug))
  return open >= 0 ? open : 0
})

function isCompleted(slug) {
  return auth.isLoggedIn && progress.isCompleted(slug)
}

function isInProgress(slug) {
  return auth.isLoggedIn
    && progress.continueLesson?.lesson_slug === slug
    && !progress.isCompleted(slug)
}

function isCurrent(lesson) {
  return !!lesson.audio?.url && player.current?.url === lesson.audio.url
}

function isPlaying(lesson) {
  return isCurrent(lesson) && player.playing
}

function listenedFor(lesson) {
  void player.listenVersion
  if (!lesson.audio?.url || !auth.isLoggedIn || isCompleted(lesson.slug)) return 0
  return player.progressFor(lesson.audio.url)
}

function rowClass(lesson) {
  if (isCurrent(lesson)) return 'border-brand/40 hover:border-brand/60'
  if (isCompleted(lesson.slug)) return 'border-emerald-200 hover:border-emerald-300'
  if (isInProgress(lesson.slug)) return 'border-blue-200 hover:border-blue-300'
  return 'border-gray-100 hover:border-emerald-200'
}

function statusCircleClass(lesson) {
  if (isPlaying(lesson)) return 'bg-brand text-white'
  if (isCompleted(lesson.slug)) return 'bg-emerald-100 text-emerald-700'
  if (isInProgress(lesson.slug)) return 'bg-blue-50 text-brand'
  return 'bg-gray-50 text-gray-500'
}

function startAt(index) {
  const item = audioQueue.value[index]
  if (!item) return
  if (player.current?.url === item.url) player.toggle()
  else player.playQueue(audioQueue.value, index)
}

function toggleLesson(lesson) {
  startAt(audioQueue.value.findIndex(item => item.slug === lesson.slug))
}

function playAll() {
  startAt(0)
}

function resume() {
  startAt(resumeIndex.value >= 0 ? resumeIndex.value : 0)
}

async function enroll() {
  if (enrolling.value || !subject.value) return
  const slug = subject.value.slug
  enrolling.value = true
  enrollFailed.value = false
  try {
    await progress.enrollTrack(subject.value.track_slug)
    const next = await curriculumApi.getSubject(slug)
    if (subject.value?.slug === slug) subject.value = next
  } catch {
    enrollFailed.value = true
  } finally {
    enrolling.value = false
  }
}

async function loadSubject(slug) {
  const seq = ++loadSeq
  error.value = ''
  enrollFailed.value = false
  try {
    // The prerendered copy is anonymous (no audio access), so signed-in visitors always refetch.
    if (!subject.value || subject.value.slug !== slug || auth.isLoggedIn) {
      const next = await curriculumApi.getSubject(slug)
      if (seq !== loadSeq) return
      subject.value = next
    }
    loading.value = false
    if (auth.isLoggedIn) await progress.fetchProgress()
  } catch (e) {
    if (seq !== loadSeq) return
    error.value = e.response?.status === 404 ? t('subject.notFound') : t('subject.loadError')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

watch(() => [route.params.trackSlug, route.params.subjectSlug], ([, slug]) => {
  if (!slug) return
  subject.value = null
  loading.value = true
  loadSubject(slug)
})

onMounted(() => loadSubject(route.params.subjectSlug))
</script>
