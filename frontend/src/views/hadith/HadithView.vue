<template>
  <!-- Pattern 8: Split Pane (browse topics or books, read in place). -->
  <PageShell width="list">
    <PageHeader
      :title="t('hadith.title')"
      :description="mode === 'books' ? t('hadith.booksSubtitle') : t('hadith.subtitle')"
    />

    <div class="space-y-8">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div
            class="inline-flex rounded-xl border border-gray-200 bg-white p-1"
            role="tablist"
            :aria-label="t('hadith.browseAs')"
          >
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'topics'"
              class="min-h-11 min-w-[6.75rem] px-4 rounded-lg text-sm font-semibold touch-manipulation transition-colors"
              :class="mode === 'topics' ? 'bg-brand-muted text-brand' : 'text-gray-600 hover:text-gray-900'"
              @click="setMode('topics')"
            >
              {{ t('hadith.modeTopics') }}
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'books'"
              class="min-h-11 min-w-[6.75rem] px-4 rounded-lg text-sm font-semibold touch-manipulation transition-colors"
              :class="mode === 'books' ? 'bg-brand-muted text-brand' : 'text-gray-600 hover:text-gray-900'"
              @click="setMode('books')"
            >
              {{ t('hadith.modeBooks') }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-4">
            <div v-if="mode === 'topics'">
              <label class="sr-only" for="hadith-lang">{{ t('hadith.language') }}</label>
              <select
                id="hadith-lang"
                v-model="language"
                class="athar-control !w-auto !min-w-[9rem] !min-h-11 text-sm"
                @change="onLanguageChange"
              >
                <option v-for="lang in preferredLanguages" :key="lang.code || lang" :value="lang.code || lang">
                  {{ lang.native || lang.language || lang.code || lang }}
                </option>
              </select>
            </div>
            <p v-else class="text-xs text-gray-500 max-w-[70ch]">{{ t('hadith.booksLangNote') }}</p>
            <span v-if="listCountLabel" class="text-xs text-gray-500 tabular-nums">{{ listCountLabel }}</span>
          </div>
        </div>

        <!-- Mobile collection rail -->
        <div class="lg:hidden -mx-4 sm:-mx-6">
          <div
            ref="mobileRail"
            class="flex gap-2 px-4 sm:px-6 overflow-x-auto overscroll-x-contain pb-1 scroll-smooth"
          >
            <template v-if="mode === 'topics'">
              <template v-if="catLoading">
                <div v-for="n in 5" :key="n" class="h-11 w-28 shrink-0 rounded-xl bg-gray-100 animate-pulse" />
              </template>
              <button
                v-for="cat in topCategories"
                v-else
                :key="cat.id"
                type="button"
                :data-rail-id="`cat-${cat.id}`"
                class="athar-chip shrink-0 whitespace-nowrap"
                :class="categoryId === cat.id ? 'athar-chip--on' : ''"
                :aria-current="categoryId === cat.id ? 'true' : undefined"
                @click="selectCategory(cat.id)"
              >
                {{ cat.title }}
                <span class="ms-1.5 text-xs font-normal tabular-nums opacity-70">{{ cat.hadeeths_count }}</span>
              </button>
            </template>
            <template v-else>
              <template v-if="bookLoading">
                <div v-for="n in 5" :key="n" class="h-11 w-28 shrink-0 rounded-xl bg-gray-100 animate-pulse" />
              </template>
              <button
                v-for="book in books"
                v-else
                :key="book.key"
                type="button"
                :data-rail-id="`book-${book.key}`"
                class="athar-chip shrink-0 whitespace-nowrap"
                :class="collectionKey === book.key ? 'athar-chip--on' : ''"
                :aria-current="collectionKey === book.key ? 'true' : undefined"
                @click="selectBook(book.key)"
              >
                {{ bookShortName(book) }}
                <span class="ms-1.5 text-xs font-normal tabular-nums opacity-70">{{ book.total_hadiths }}</span>
              </button>
            </template>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-8">
        <aside
          class="hidden lg:block lg:col-span-4 xl:col-span-3"
          :aria-label="mode === 'topics' ? t('hadith.categories') : t('hadith.books')"
        >
          <div class="athar-card overflow-hidden p-0 lg:sticky lg:top-6">
            <div class="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2">
              <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                {{ mode === 'topics' ? t('hadith.categories') : t('hadith.books') }}
              </p>
              <span v-if="sidebarCount" class="text-xs tabular-nums text-gray-500">{{ sidebarCount }}</span>
            </div>
            <div v-if="sidebarLoading" class="p-3 space-y-2">
              <div v-for="n in 8" :key="n" class="h-12 rounded-xl bg-gray-50 animate-pulse" />
            </div>
            <p v-else-if="sidebarError" class="p-4 text-sm text-red-600">{{ sidebarError }}</p>
            <ul v-else class="max-h-[min(70vh,38rem)] overflow-y-auto overscroll-contain py-1.5 px-1.5">
              <template v-if="mode === 'topics'">
                <li v-for="cat in topCategories" :key="cat.id">
                  <button
                    type="button"
                    class="w-full text-start px-3 py-2.5 rounded-xl min-h-12 text-sm touch-manipulation transition-colors"
                    :class="categoryId === cat.id
                      ? 'bg-brand-muted text-brand font-semibold'
                      : 'text-gray-700 hover:bg-gray-50'"
                    :aria-current="categoryId === cat.id ? 'true' : undefined"
                    @click="selectCategory(cat.id)"
                  >
                    <span class="block leading-snug">{{ cat.title }}</span>
                    <span
                      class="block text-xs tabular-nums mt-0.5"
                      :class="categoryId === cat.id ? 'text-brand/70' : 'text-gray-500'"
                    >
                      {{ cat.hadeeths_count }} {{ t('hadith.narrations') }}
                    </span>
                  </button>
                </li>
              </template>
              <template v-else>
                <li v-for="book in books" :key="book.key">
                  <button
                    type="button"
                    class="w-full text-start px-3 py-2.5 rounded-xl min-h-12 text-sm touch-manipulation transition-colors"
                    :class="collectionKey === book.key
                      ? 'bg-brand-muted text-brand font-semibold'
                      : 'text-gray-700 hover:bg-gray-50'"
                    :aria-current="collectionKey === book.key ? 'true' : undefined"
                    @click="selectBook(book.key)"
                  >
                    <span class="block leading-snug">{{ book.name }}</span>
                    <span
                      v-if="book.arabic_name"
                      class="block text-xs mt-0.5"
                      :class="collectionKey === book.key ? 'text-brand/70' : 'text-gray-500'"
                      dir="rtl"
                      lang="ar"
                    >{{ book.arabic_name }}</span>
                    <span
                      class="block text-xs tabular-nums mt-0.5"
                      :class="collectionKey === book.key ? 'text-brand/70' : 'text-gray-500'"
                    >
                      {{ book.total_hadiths }} {{ t('hadith.narrations') }}
                    </span>
                  </button>
                </li>
              </template>
            </ul>
          </div>
        </aside>

        <section ref="mainPane" class="scroll-mt-24 lg:col-span-8 xl:col-span-9 min-w-0" tabindex="-1">
          <!-- Topics -->
          <template v-if="mode === 'topics'">
            <div v-if="!categoryId" class="athar-card border-dashed py-12 text-center">
              <p class="text-base font-semibold text-gray-800">{{ t('hadith.pickCategory') }}</p>
              <p class="mt-1 text-sm text-gray-500 max-w-sm mx-auto">{{ t('hadith.pickCategoryHint') }}</p>
            </div>

            <div v-else-if="selected" class="space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-4">
                <p class="text-sm text-gray-500">{{ activeCategoryTitle }}</p>
                <div class="flex gap-3">
                  <button
                    type="button"
                    class="athar-btn-secondary"
                    :disabled="!topicPrevId"
                    @click="openOne(topicPrevId)"
                  >
                    {{ t('hadith.prev') }}
                  </button>
                  <button
                    type="button"
                    class="athar-btn-secondary"
                    :disabled="!topicNextId"
                    @click="openOne(topicNextId)"
                  >
                    {{ t('hadith.next') }}
                  </button>
                </div>
              </div>
              <HadithCard :lang="language" v-bind="topicCardProps(selected)" />
            </div>

            <div v-else class="flex flex-col gap-4">
              <div v-if="listLoading && !items.length" class="flex flex-col gap-4">
                <div v-for="n in 3" :key="n" class="athar-card h-48 animate-pulse bg-gray-50" />
              </div>
              <p v-else-if="listError" class="text-sm text-red-600">{{ listError }}</p>
              <ul v-else class="flex flex-col gap-4" role="list">
                <li v-for="(item, idx) in items" :key="item.id">
                  <HadithCard
                    :lang="language"
                    collapsible
                    :label="t('hadith.narrationN', { n: idx + 1 })"
                    :loading="topicLoading(item.id)"
                    :error="topicError(item.id)"
                    v-bind="topicCardProps(topicRow(item.id))"
                    @visible="ensureTopic(item.id)"
                  >
                    <template #actions>
                      <button type="button" class="athar-btn-secondary" @click="openOne(item.id)">
                        {{ t('hadith.openNarration') }}
                      </button>
                    </template>
                  </HadithCard>
                </li>
              </ul>
              <p v-if="!items.length && !listLoading && !listError" class="athar-card border-dashed py-12 text-center text-sm text-gray-500">
                {{ t('hadith.empty') }}
              </p>
              <div v-if="hasMore" class="flex justify-center">
                <button type="button" class="athar-btn-secondary" :disabled="listLoading" @click="loadMore">
                  {{ listLoading ? '…' : t('hadith.more') }}
                </button>
              </div>
            </div>
          </template>

          <!-- Books -->
          <template v-else>
            <div v-if="!collectionKey" class="athar-card border-dashed py-12 text-center">
              <p class="text-base font-semibold text-gray-800">{{ t('hadith.pickBook') }}</p>
              <p class="mt-1 text-sm text-gray-500 max-w-sm mx-auto">{{ t('hadith.pickBookHint') }}</p>
            </div>

            <div v-else-if="bookSelected" class="space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-4">
                <p class="text-sm text-gray-500">{{ bookSelected.collection_name || activeBookName }}</p>
                <div class="flex gap-3">
                  <button
                    type="button"
                    class="athar-btn-secondary"
                    :disabled="!bookPrevNumber"
                    @click="openBookHadith(bookPrevNumber)"
                  >
                    {{ t('hadith.prev') }}
                  </button>
                  <button
                    type="button"
                    class="athar-btn-secondary"
                    :disabled="!bookNextNumber"
                    @click="openBookHadith(bookNextNumber)"
                  >
                    {{ t('hadith.next') }}
                  </button>
                </div>
              </div>
              <HadithCard
                :label="t('hadith.narrationN', { n: bookSelected.hadithnumber })"
                :show-explanation="false"
                :grade-note="bookSelected.grade ? t('hadith.collectionLabelNote') : ''"
                v-bind="bookCardProps(bookSelected)"
              />
            </div>

            <div v-else class="flex flex-col gap-4">
              <div v-if="bookListLoading && !bookItems.length" class="flex flex-col gap-4">
                <div v-for="n in 3" :key="n" class="athar-card h-48 animate-pulse bg-gray-50" />
              </div>
              <p v-else-if="bookListError" class="text-sm text-red-600">{{ bookListError }}</p>
              <ul v-else class="flex flex-col gap-4" role="list">
                <li v-for="item in bookItems" :key="item.id || item.hadithnumber">
                  <HadithCard
                    collapsible
                    :label="t('hadith.narrationN', { n: item.hadithnumber })"
                    :show-explanation="false"
                    v-bind="bookCardProps(item)"
                  >
                    <template #actions>
                      <button
                        type="button"
                        class="athar-btn-secondary"
                        @click="openBookHadith(item.hadithnumber)"
                      >
                        {{ t('hadith.openNarration') }}
                      </button>
                    </template>
                  </HadithCard>
                </li>
              </ul>
              <p v-if="!bookItems.length && !bookListLoading && !bookListError" class="athar-card border-dashed py-12 text-center text-sm text-gray-500">
                {{ t('hadith.empty') }}
              </p>
              <div v-if="bookHasMore" class="flex justify-center">
                <button type="button" class="athar-btn-secondary" :disabled="bookListLoading" @click="loadMoreBooks">
                  {{ bookListLoading ? '…' : t('hadith.more') }}
                </button>
              </div>
            </div>
          </template>
        </section>
      </div>
    </div>
  </PageShell>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useSeo, SEO_ORIGIN } from '@/composables/useSeo'
import PageShell from '@/components/common/PageShell.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import { hadeethApi } from '@/api/hadeeth'
import { UMMAH_STRONG_COLLECTIONS, ummahHadithApi } from '@/api/ummahHadith'
import HadithCard from './HadithCard.vue'
import { bookContent, topicContent } from './hadithContent.js'
import { createHadithDetails } from './hadithDetails.js'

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

const mode = ref('topics')
const language = ref(locale.value === 'ar' ? 'ar' : locale.value === 'sw' ? 'sw' : 'en')
const languages = ref([
  { code: 'en', native: 'English' },
  { code: 'ar', native: 'العربية' },
  { code: 'sw', native: 'Kiswahili' },
])
const categories = ref([])
const categoryId = ref(null)
const items = ref([])
const page = ref(1)
const hasMore = ref(false)
const selected = ref(null)
const catLoading = ref(true)
const catError = ref('')
const listLoading = ref(false)
const listError = ref('')

const books = ref([])
const collectionKey = ref(null)
const bookItems = ref([])
const bookPage = ref(1)
const bookHasMore = ref(false)
const bookSelected = ref(null)
const bookLoading = ref(false)
const bookError = ref('')
const bookListLoading = ref(false)
const bookListError = ref('')
const booksLoaded = ref(false)
const syncingFromRoute = ref(false)
const writingQuery = ref(false)
let catSeq = 0
let listSeq = 0
let detailSeq = 0
let bookListSeq = 0
let bookDetailSeq = 0

const detailStore = reactive(new Map())
const details = createHadithDetails({
  fetchOne: (id, lang) => hadeethApi.one(id, lang),
  store: detailStore,
})

const mainPane = ref(null)
const mobileRail = ref(null)

const topCategories = computed(() =>
  (categories.value || []).filter(c => !c.parent_id).slice(0, 40),
)

const preferredLanguages = computed(() => {
  const prefer = new Set(['ar', 'en', 'sw'])
  const list = languages.value || []
  const ranked = list.filter(l => prefer.has(String(l.code || l).toLowerCase()))
  return ranked.length ? ranked : list
})

const activeCategoryTitle = computed(() => {
  const cat = topCategories.value.find(c => String(c.id) === String(categoryId.value))
  return cat?.title || ''
})

const activeBookName = computed(() => {
  const book = books.value.find(b => b.key === collectionKey.value)
  return book?.name || ''
})

const sidebarLoading = computed(() =>
  mode.value === 'topics' ? catLoading.value : bookLoading.value,
)

const sidebarError = computed(() =>
  mode.value === 'topics' ? catError.value : bookError.value,
)

const sidebarCount = computed(() =>
  mode.value === 'topics' ? topCategories.value.length : books.value.length,
)

const listCountLabel = computed(() => {
  if (mode.value === 'topics' && categoryId.value && !selected.value && items.value.length) {
    return `${items.value.length}${hasMore.value ? '+' : ''} ${t('hadith.narrations')}`
  }
  if (mode.value === 'books' && collectionKey.value && !bookSelected.value && bookItems.value.length) {
    return `${bookItems.value.length}${bookHasMore.value ? '+' : ''} ${t('hadith.narrations')}`
  }
  return ''
})

const topicIndex = computed(() => {
  if (!selected.value) return -1
  return items.value.findIndex(i => String(i.id) === String(selected.value.id))
})

const topicPrevId = computed(() => {
  const i = topicIndex.value
  return i > 0 ? items.value[i - 1]?.id : null
})

const topicNextId = computed(() => {
  const i = topicIndex.value
  if (i < 0) return null
  return i < items.value.length - 1 ? items.value[i + 1]?.id : null
})

const bookIndex = computed(() => {
  if (!bookSelected.value) return -1
  return bookItems.value.findIndex(
    i => String(i.hadithnumber) === String(bookSelected.value.hadithnumber),
  )
})

const bookPrevNumber = computed(() => {
  const i = bookIndex.value
  return i > 0 ? bookItems.value[i - 1]?.hadithnumber : null
})

const bookNextNumber = computed(() => {
  const i = bookIndex.value
  if (i < 0) return null
  return i < bookItems.value.length - 1 ? bookItems.value[i + 1]?.hadithnumber : null
})

function languageName(code) {
  const found = languages.value.find(l => (l.code || l) === code)
  return found?.native || found?.language || code
}

function topicRow(id) {
  return detailStore.get(`${language.value}:${id}`)?.row || null
}

function topicLoading(id) {
  const entry = detailStore.get(`${language.value}:${id}`)
  return !entry || entry.status === 'loading'
}

function topicError(id) {
  return detailStore.get(`${language.value}:${id}`)?.status === 'error' ? t('hadith.loadError') : ''
}

function ensureTopic(id) {
  details.ensure(language.value, id)
}

function topicCardProps(row) {
  const c = topicContent(row, language.value)
  const lang = languageName(language.value)
  return {
    arabic: c?.arabic || '',
    translation: c?.translation || '',
    translationNote: c?.translationMissing ? t('hadith.noTranslation', { language: lang }) : '',
    explanation: c?.explanation || '',
    explanationNote: c?.explanationMissing ? t('hadith.noExplanation', { language: lang }) : '',
    gradeText: c?.grade ? `${t('hadith.gradeLabel')}: ${c.grade}` : '',
    sourceText: c?.source ? `${t('hadith.sourceLabel')}: ${c.source}` : '',
  }
}

function bookCardProps(item) {
  const c = bookContent(item)
  const source = item?.collection_name || activeBookName.value
  return {
    arabic: c?.arabic || '',
    translation: c?.translation || '',
    narrator: c?.narrator || '',
    gradeText: c?.grade ? t('hadith.collectionLabel', { label: c.grade }) : '',
    sourceText: source ? `${t('hadith.sourceLabel')}: ${source}` : '',
  }
}

function bookShortName(book) {
  const name = String(book?.name || book?.key || '')
  return name
    .replace(/^Sahih\s+/i, '')
    .replace(/^Sunan\s+/i, '')
    .replace(/^Jami(?:\s+at-)?/i, '')
    || name
}

function focusMain() {
  nextTick(() => {
    mainPane.value?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  })
}

function scrollActiveChip() {
  nextTick(() => {
    const id = mode.value === 'topics'
      ? (categoryId.value != null ? `cat-${categoryId.value}` : '')
      : (collectionKey.value ? `book-${collectionKey.value}` : '')
    if (!id || !mobileRail.value) return
    const el = mobileRail.value.querySelector(`[data-rail-id="${id}"]`)
    el?.scrollIntoView?.({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  })
}

function syncQuery() {
  if (syncingFromRoute.value || writingQuery.value) return
  const q = {}
  if (mode.value === 'books') q.mode = 'books'
  if (mode.value === 'topics' && language.value && language.value !== 'en') q.lang = language.value
  if (mode.value === 'topics' && categoryId.value) q.cat = String(categoryId.value)
  if (mode.value === 'topics' && selected.value?.id) q.id = String(selected.value.id)
  if (mode.value === 'books' && collectionKey.value) q.book = collectionKey.value
  if (mode.value === 'books' && bookSelected.value?.hadithnumber != null) {
    q.n = String(bookSelected.value.hadithnumber)
  }
  const cur = route.query
  const same =
    String(cur.mode || '') === String(q.mode || '')
    && String(cur.lang || '') === String(q.lang || '')
    && String(cur.cat || '') === String(q.cat || '')
    && String(cur.id || '') === String(q.id || '')
    && String(cur.book || '') === String(q.book || '')
    && String(cur.n || '') === String(q.n || '')
  if (same) return
  writingQuery.value = true
  router.replace({ query: q }).finally(() => {
    writingQuery.value = false
  })
}

async function loadLanguages() {
  try {
    const data = await hadeethApi.languages()
    const list = Array.isArray(data) ? data : (data?.data || [])
    if (list.length) languages.value = list
  } catch {
    /* keep defaults */
  }
}

async function loadCategories() {
  const seq = ++catSeq
  catLoading.value = true
  catError.value = ''
  try {
    const data = await hadeethApi.categories(language.value)
    if (seq !== catSeq) return
    categories.value = Array.isArray(data) ? data : (data?.data || [])
  } catch {
    if (seq !== catSeq) return
    catError.value = t('hadith.loadError')
    categories.value = []
  } finally {
    if (seq === catSeq) catLoading.value = false
  }
}

async function loadList({ append = false } = {}) {
  if (!categoryId.value) return
  const seq = ++listSeq
  const cat = categoryId.value
  const lang = language.value
  listLoading.value = true
  listError.value = ''
  try {
    const data = await hadeethApi.list({
      language: lang,
      categoryId: cat,
      page: page.value,
      perPage: 20,
    })
    if (seq !== listSeq) return
    const rows = data?.data || data?.hadeeths || (Array.isArray(data) ? data : [])
    items.value = append ? [...items.value, ...rows] : rows
    const meta = data?.meta || data?.pagination
    hasMore.value = Boolean(meta?.next_page || (rows.length >= 20))
  } catch {
    if (seq !== listSeq) return
    listError.value = t('hadith.loadError')
    if (!append) items.value = []
  } finally {
    if (seq === listSeq) listLoading.value = false
  }
}

function selectCategory(id) {
  categoryId.value = id
  selected.value = null
  items.value = []
  detailSeq += 1
  details.cancelPending()
  page.value = 1
  loadList()
  scrollActiveChip()
  syncQuery()
}

async function openOne(id) {
  if (!id) return
  const seq = ++detailSeq
  const row = await details.ensure(language.value, id)
  if (seq !== detailSeq) return
  if (!row) {
    listError.value = t('hadith.loadError')
    return
  }
  selected.value = row
  focusMain()
  syncQuery()
}

function loadMore() {
  page.value += 1
  loadList({ append: true })
}

function onLanguageChange() {
  selected.value = null
  categoryId.value = null
  items.value = []
  detailSeq += 1
  listSeq += 1
  listLoading.value = false
  details.cancelPending()
  loadCategories()
  syncQuery()
}

async function loadBooks() {
  bookLoading.value = true
  bookError.value = ''
  try {
    const data = await ummahHadithApi.collections()
    const rows = data?.collections || (Array.isArray(data) ? data : [])
    const allow = new Set(UMMAH_STRONG_COLLECTIONS)
    books.value = rows.filter(c => allow.has(c.key))
    booksLoaded.value = true
  } catch {
    bookError.value = t('hadith.loadError')
    books.value = []
  } finally {
    bookLoading.value = false
  }
}

async function loadBookList({ append = false } = {}) {
  if (!collectionKey.value) return
  const seq = ++bookListSeq
  const key = collectionKey.value
  bookListLoading.value = true
  bookListError.value = ''
  try {
    const data = await ummahHadithApi.list({
      collection: key,
      page: bookPage.value,
      limit: 20,
    })
    if (seq !== bookListSeq) return
    const rows = data?.hadiths || []
    bookItems.value = append ? [...bookItems.value, ...rows] : rows
    const totalPages = Number(data?.total_pages || 0)
    bookHasMore.value = bookPage.value < totalPages || (!totalPages && rows.length >= 20)
  } catch {
    if (seq !== bookListSeq) return
    bookListError.value = t('hadith.loadError')
    if (!append) bookItems.value = []
  } finally {
    if (seq === bookListSeq) bookListLoading.value = false
  }
}

function selectBook(key) {
  collectionKey.value = key
  bookSelected.value = null
  bookItems.value = []
  bookDetailSeq += 1
  bookPage.value = 1
  loadBookList()
  scrollActiveChip()
  syncQuery()
}

async function openBookHadith(number) {
  if (number == null) return
  const seq = ++bookDetailSeq
  const key = collectionKey.value
  try {
    const row = await ummahHadithApi.one(key, number)
    if (seq !== bookDetailSeq) return
    bookSelected.value = row
    focusMain()
    syncQuery()
  } catch {
    if (seq !== bookDetailSeq) return
    bookListError.value = t('hadith.loadError')
  }
}

function loadMoreBooks() {
  bookPage.value += 1
  loadBookList({ append: true })
}

async function setMode(next) {
  if (mode.value === next) return
  mode.value = next
  detailSeq += 1
  bookDetailSeq += 1
  selected.value = null
  bookSelected.value = null
  if (next === 'books' && !booksLoaded.value) await loadBooks()
  scrollActiveChip()
  syncQuery()
}

async function applyRouteQuery() {
  syncingFromRoute.value = true
  try {
    const q = route.query
    const nextMode = q.mode === 'books' ? 'books' : 'topics'
    mode.value = nextMode

    if (nextMode === 'topics') {
      if (q.lang && ['ar', 'en', 'sw'].includes(String(q.lang))) {
        language.value = String(q.lang)
      }
      await loadCategories()
      if (q.cat) {
        categoryId.value = String(q.cat)
        page.value = 1
        await loadList()
        if (q.id) await openOne(String(q.id))
      }
    } else {
      if (!booksLoaded.value) await loadBooks()
      if (q.book && UMMAH_STRONG_COLLECTIONS.includes(String(q.book))) {
        collectionKey.value = String(q.book)
        bookPage.value = 1
        await loadBookList()
        if (q.n) await openBookHadith(String(q.n))
      }
    }
    scrollActiveChip()
  } finally {
    syncingFromRoute.value = false
  }
}

watch(
  () => route.query,
  async (q, prev) => {
    if (syncingFromRoute.value || writingQuery.value) return
    const keys = ['mode', 'lang', 'cat', 'id', 'book', 'n']
    const changed = keys.some(k => String(q[k] || '') !== String(prev?.[k] || ''))
    if (!changed) return
    await applyRouteQuery()
  },
)

onMounted(async () => {
  await loadLanguages()
  if (Object.keys(route.query || {}).length) {
    await applyRouteQuery()
  } else {
    await loadCategories()
  }
})
</script>
