<template>
  <!-- Pattern 8: Split Pane. Wide screens: list panel beside the reader. Phones: the list, then its own screen. -->
  <PageShell width="list">
    <PageHeader :title="header.title" :description="header.description" />

    <div class="space-y-8">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div
          class="inline-flex rounded-xl border border-gray-200 bg-white p-1"
          role="tablist"
          :aria-label="t('hadith.browseAs')"
        >
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            role="tab"
            :aria-selected="mode === tab.key"
            class="min-h-11 min-w-[5.5rem] px-3 sm:min-w-[6.75rem] sm:px-4 rounded-lg text-sm font-semibold touch-manipulation transition-colors"
            :class="mode === tab.key ? 'bg-brand-muted text-brand' : 'text-gray-600 hover:text-gray-900'"
            @click="go({ mode: tab.key })"
          >
            {{ tab.label }}
          </button>
        </div>

        <label v-if="mode === 'topics'">
          <span class="sr-only">{{ t('hadith.language') }}</span>
          <select
            class="athar-control !w-auto !min-w-[8rem] text-sm"
            :value="language"
            @change="setLanguage($event.target.value)"
          >
            <option v-for="lang in LANGUAGES" :key="lang.code" :value="lang.code">{{ lang.native }}</option>
          </select>
        </label>
      </div>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- List panel -->
        <aside
          class="min-w-0 lg:col-span-4 lg:block"
          :class="detailOpen ? 'hidden' : ''"
          :aria-label="mode === 'topics' ? t('hadith.categories') : t('hadith.books')"
        >
          <div class="flex flex-col gap-4 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:rounded-2xl lg:border lg:border-gray-200 lg:bg-white lg:p-3">
            <HadithSearchInput v-if="mode === 'topics'" v-model="topicQuery" :label="t('hadith.searchTopics')" />
            <HadithSearchInput v-else v-model="bookQuery" :label="t('hadith.searchBooks')" />

            <div class="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
              <template v-if="mode === 'topics'">
                <div v-if="catLoading" class="space-y-2">
                  <div v-for="n in 7" :key="n" class="h-16 rounded-xl bg-gray-100 animate-pulse" />
                </div>
                <p v-else-if="catError" class="text-sm text-red-600">{{ t('hadith.loadError') }}</p>
                <template v-else>
                  <HadithTopicList
                    v-if="topicMatches.length"
                    :topics="topicMatches"
                    :active-id="activeCategory?.id"
                    @select="id => go({ cat: String(id) })"
                  />

                  <section v-if="searching" class="space-y-2" aria-live="polite">
                    <h2 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t('hadith.narrationResults') }}</h2>
                    <p v-if="searchState === 'loading'" class="text-sm text-gray-500">{{ t('hadith.searching') }}</p>
                    <p v-else-if="searchState === 'error'" class="text-sm text-red-600">{{ t('hadith.loadError') }}</p>
                    <p v-else-if="!results.length" class="text-sm text-gray-500">{{ t('hadith.noResults') }}</p>
                    <template v-else>
                      <p v-if="results.length > MAX_RESULTS" class="text-xs text-gray-500">
                        {{ t('hadith.searchMore', { shown: MAX_RESULTS, total: results.length }) }}
                      </p>
                      <ul role="list" class="flex flex-col gap-2">
                        <li v-for="row in results.slice(0, MAX_RESULTS)" :key="row.id">
                          <button
                            type="button"
                            class="w-full min-h-11 rounded-xl border border-gray-200 bg-white p-3 text-start text-sm leading-relaxed hover:border-brand/40"
                            :class="String(row.id) === narrationId ? '!border-brand bg-brand-muted' : ''"
                            dir="auto"
                            @click="go({ id: String(row.id) })"
                          >
                            <span class="line-clamp-3">{{ row.title }}</span>
                          </button>
                        </li>
                      </ul>
                    </template>
                  </section>
                </template>
              </template>

              <template v-else>
                <div v-if="bookLoading" class="space-y-2">
                  <div v-for="n in 6" :key="n" class="h-24 rounded-xl bg-gray-100 animate-pulse" />
                </div>
                <p v-else-if="bookError" class="text-sm text-red-600">{{ t('hadith.loadError') }}</p>
                <template v-else>
                  <ul v-if="references.length" role="list" class="flex flex-col gap-2">
                    <li v-for="ref_ in references" :key="ref_.book.key">
                      <button type="button" class="athar-btn-secondary w-full" @click="go({ mode: 'books', book: ref_.book.key, n: ref_.number })">
                        {{ t('hadith.openReference', { book: ref_.book.name, n: ref_.number }) }}
                      </button>
                    </li>
                  </ul>
                  <ul v-if="bookMatches.length" role="list" class="flex flex-col gap-2 lg:gap-1">
                    <li v-for="book in bookMatches" :key="book.key">
                      <HadithBookRow
                        :book="book"
                        :step="books.indexOf(book)"
                        :selected="activeBook?.key === book.key"
                        @select="key => go({ mode: 'books', book: key })"
                      />
                    </li>
                  </ul>
                  <p v-else-if="!references.length" class="text-sm text-gray-500">{{ t('hadith.noResults') }}</p>
                  <HadithCoverCredits :books="books" />
                </template>
              </template>
            </div>
          </div>
        </aside>

        <!-- Reader: a panel on wide screens, its own screen on phones -->
        <section class="min-w-0 lg:col-span-8 lg:block" :class="detailOpen ? '' : 'hidden'">
          <HadithTopicPane
            v-if="mode === 'topics' && (activeCategory || narrationId)"
            :language="language"
            :language-name="languageName"
            :category-id="activeCategory?.id ?? null"
            :narration-id="narrationId"
            :title="activeCategory?.title"
            :step="activeCategory ? topCategories.indexOf(activeCategory) : 0"
            :titles="titles"
            @open="id => go({ cat: activeCategory && String(activeCategory.id), id: String(id) })"
          />
          <HadithBookPane
            v-else-if="mode === 'books' && activeBook"
            :book="activeBook"
            :number="query.n ? String(query.n) : null"
            @open="n => go({ mode: 'books', book: activeBook.key, n: String(n) })"
          />
        </section>
      </div>
    </div>
  </PageShell>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useSeo, SEO_ORIGIN } from '@/composables/useSeo'
import PageShell from '@/components/common/PageShell.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import { hadeethApi } from '@/api/hadeeth'
import { UMMAH_STRONG_COLLECTIONS, ummahHadithApi } from '@/api/ummahHadith'
import HadithTopicList from './HadithTopicList.vue'
import HadithTopicPane from './HadithTopicPane.vue'
import HadithBookRow from './HadithBookRow.vue'
import HadithBookPane from './HadithBookPane.vue'
import HadithSearchInput from './HadithSearchInput.vue'
import HadithCoverCredits from './HadithCoverCredits.vue'
import { createTitleIndex, isArabic, matches, normalizeForSearch, parseReference } from './hadithSearch.js'

const LANGUAGES = [
  { code: 'en', native: 'English' },
  { code: 'ar', native: 'العربية' },
  { code: 'sw', native: 'Kiswahili' },
]
const MAX_RESULTS = 30

const { t, locale } = useI18n({ useScope: 'global' })
const route = useRoute()
const router = useRouter()

useSeo(() => {
  const title = t('hadith.title')
  const description = t('hadith.subtitle')
  const url = `${SEO_ORIGIN}/hadith`
  return {
    title,
    description,
    url,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          name: title,
          description,
          url,
          inLanguage: ['en', 'ar', 'sw'],
          isPartOf: { '@id': `${SEO_ORIGIN}/#website` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Athar Al \'Ilm', item: `${SEO_ORIGIN}/` },
            { '@type': 'ListItem', position: 2, name: title, item: url },
          ],
        },
      ],
    },
  }
})

// The URL is the state, so the phone's back gesture returns to the list.
const query = computed(() => route.query)
const mode = computed(() => (query.value.mode === 'books' ? 'books' : 'topics'))
const defaultLanguage = computed(() => (['ar', 'sw'].includes(locale.value) ? locale.value : 'en'))
const language = computed(() =>
  LANGUAGES.some(l => l.code === query.value.lang) ? query.value.lang : defaultLanguage.value,
)
const languageName = computed(() => LANGUAGES.find(l => l.code === language.value).native)
const narrationId = computed(() => (query.value.id ? String(query.value.id) : null))
const detailOpen = computed(() =>
  mode.value === 'books' ? Boolean(query.value.book) : Boolean(query.value.cat || query.value.id),
)

const tabs = computed(() => [
  { key: 'topics', label: t('hadith.modeTopics') },
  { key: 'books', label: t('hadith.modeBooks') },
])

function go({ mode: nextMode, ...rest }) {
  const next = { ...rest }
  if (nextMode === 'books') next.mode = 'books'
  if (query.value.lang) next.lang = query.value.lang
  if (!next.cat) delete next.cat
  router.push({ query: next })
}

function setLanguage(code) {
  router.replace({ query: { ...query.value, lang: code } })
}

// Wide screens open the first item so the panel is never empty.
const wide = ref(false)
let media = null
const onMedia = (event) => {
  wide.value = event.matches
}

const categories = ref([])
const catLoading = ref(true)
const catError = ref(false)
const books = ref([])
const bookLoading = ref(false)
const bookError = ref(false)
let catSeq = 0

const titles = createTitleIndex({
  fetchList: async (lang, categoryId) => {
    const data = await hadeethApi.list({ language: lang, categoryId, page: 1, perPage: 2000 })
    return data?.data || []
  },
})

const topCategories = computed(() => categories.value.filter(c => !c.parent_id))

const activeCategory = computed(() => {
  if (mode.value !== 'topics') return null
  if (query.value.cat) return topCategories.value.find(c => String(c.id) === String(query.value.cat)) || null
  return wide.value && !query.value.id ? topCategories.value[0] || null : null
})

const activeBook = computed(() => {
  if (mode.value !== 'books') return null
  if (query.value.book) return books.value.find(b => b.key === query.value.book) || null
  return wide.value ? books.value[0] || null : null
})

// On phones the opened item takes over the page heading.
const header = computed(() => {
  const item = !wide.value && detailOpen.value ? activeBook.value || activeCategory.value : null
  if (item) {
    const count = item.total_hadiths || item.hadeeths_count
    return { title: item.name || item.title, description: count ? `${count} ${t('hadith.narrations')}` : '' }
  }
  return {
    title: t('hadith.title'),
    description: mode.value === 'books' ? t('hadith.booksSubtitle') : t('hadith.subtitle'),
  }
})

const topicQuery = ref('')
const bookQuery = ref('')
const results = ref([])
const searchState = ref('ready')
let searchSeq = 0

const searching = computed(() => topicQuery.value.trim().length >= 2)

const topicMatches = computed(() =>
  topCategories.value.filter(c => matches(normalizeForSearch(c.title), topicQuery.value)),
)

watch([topicQuery, language, topCategories], async ([text, lang, topics]) => {
  const mine = ++searchSeq
  results.value = []
  if (text.trim().length < 2 || !topics.length) return
  searchState.value = 'loading'
  try {
    const rows = await titles.all(isArabic(text) ? 'ar' : lang, topics.map(c => c.id))
    if (mine !== searchSeq) return
    results.value = rows.filter(row => matches(row.key, text))
    searchState.value = 'ready'
  } catch {
    if (mine === searchSeq) searchState.value = 'error'
  }
})

const matchBooks = text =>
  books.value.filter(b => matches(normalizeForSearch(`${b.name} ${b.arabic_name} ${b.key}`), text))

const bookMatches = computed(() => matchBooks(parseReference(bookQuery.value)?.name ?? bookQuery.value))

const references = computed(() => {
  const ref_ = parseReference(bookQuery.value)
  return ref_ ? matchBooks(ref_.name).map(book => ({ book, number: ref_.number })) : []
})

async function loadCategories() {
  const mine = ++catSeq
  catLoading.value = true
  catError.value = false
  try {
    const data = await hadeethApi.categories(language.value)
    if (mine !== catSeq) return
    categories.value = Array.isArray(data) ? data : (data?.data || [])
  } catch {
    if (mine !== catSeq) return
    categories.value = []
    catError.value = true
  } finally {
    if (mine === catSeq) catLoading.value = false
  }
}

async function loadBooks() {
  if (books.value.length || bookLoading.value) return
  bookLoading.value = true
  bookError.value = false
  try {
    const data = await ummahHadithApi.collections()
    const allow = new Set(UMMAH_STRONG_COLLECTIONS)
    books.value = (data?.collections || []).filter(c => allow.has(c.key))
  } catch {
    bookError.value = true
  } finally {
    bookLoading.value = false
  }
}

onMounted(() => {
  media = window.matchMedia?.('(min-width: 1024px)')
  if (media) {
    wide.value = media.matches
    media.addEventListener('change', onMedia)
  }
  loadCategories()
  watch(mode, (value) => {
    if (value === 'books') loadBooks()
  }, { immediate: true })
})

watch(language, loadCategories)

onBeforeUnmount(() => media?.removeEventListener('change', onMedia))
</script>
