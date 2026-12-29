<!-- Right panel (own screen on phones) for a book: its narrations, or one narration by number. -->
<template>
  <div class="space-y-4">
    <header class="hidden lg:block space-y-1">
      <h2 class="text-lg font-semibold leading-snug text-gray-900"><bdi>{{ bookName(book, language) }}</bdi></h2>
      <p v-if="book.total_hadiths" class="text-xs tabular-nums text-gray-500">{{ book.total_hadiths }} {{ t('hadith.narrations') }}</p>
    </header>

    <div class="flex gap-2">
      <HadithSearchInput v-model="wanted" class="min-w-0 flex-1" :label="t('hadith.goToNumber')" />
      <slot name="tools" />
    </div>
    <p v-if="language !== 'ar'" class="text-xs text-gray-500 max-w-[70ch]">{{ t('hadith.booksLangNote') }}</p>

    <template v-if="number">
      <div class="flex justify-end gap-3">
        <button type="button" class="athar-btn-secondary" :disabled="!prevNumber" @click="emit('open', prevNumber)">
          {{ t('hadith.prev') }}
        </button>
        <button type="button" class="athar-btn-secondary" :disabled="!nextNumber" @click="emit('open', nextNumber)">
          {{ t('hadith.next') }}
        </button>
      </div>
      <p v-if="oneError" class="athar-card border-dashed py-12 text-center text-sm text-gray-500">
        {{ t('hadith.noSuchNarration', { n: number }) }}
      </p>
      <div v-else-if="!one" class="athar-card h-48 animate-pulse bg-gray-50" />
      <HadithCard
        v-else
        :label="labelFor(one)"
        :show-explanation="false"
        :grade-note="one.grade ? t('hadith.collectionLabelNote') : ''"
        v-bind="cardProps(one)"
      />
    </template>

    <template v-else>
      <div v-if="loading && !items.length" class="flex flex-col gap-4">
        <div v-for="n in 3" :key="n" class="athar-card h-48 animate-pulse bg-gray-50" />
      </div>
      <p v-else-if="error" class="text-sm text-red-600">{{ t('hadith.loadError') }}</p>
      <p v-else-if="!items.length" class="athar-card border-dashed py-12 text-center text-sm text-gray-500">
        {{ t('hadith.empty') }}
      </p>
      <ul v-else class="flex flex-col gap-4" role="list">
        <li v-for="item in items" :key="item.id || item.hadithnumber">
          <HadithCard
            collapsible
            :label="labelFor(item)"
            :show-explanation="false"
            v-bind="cardProps(item)"
          >
            <template #actions>
              <button type="button" class="athar-btn-secondary" @click="emit('open', item.hadithnumber)">
                {{ t('hadith.openNarration') }}
              </button>
            </template>
          </HadithCard>
        </li>
      </ul>
      <div v-if="hasMore" class="flex justify-center">
        <button type="button" class="athar-btn-secondary" :disabled="loading" @click="loadMore">
          {{ loading ? '…' : t('hadith.more') }}
        </button>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ummahHadithApi } from '@/api/ummahHadith'
import HadithCard from './HadithCard.vue'
import HadithSearchInput from './HadithSearchInput.vue'
import { bookContent } from './hadithContent.js'
import { bookName } from './citations.js'

const props = defineProps({
  book: { type: Object, required: true },
  number: { type: String, default: null },
  language: { type: String, default: 'en' },
})

const emit = defineEmits(['open', 'jump'])

const { t } = useI18n({ useScope: 'global' })

const items = ref([])
const page = ref(1)
const hasMore = ref(false)
const loading = ref(false)
const error = ref(false)
const one = ref(null)
const oneError = ref(false)
const wanted = ref('')
let listSeq = 0
let oneSeq = 0

const position = computed(() =>
  items.value.findIndex(i => String(i.hadithnumber) === String(props.number)),
)

function neighbour(step) {
  if (position.value >= 0) {
    const found = items.value[position.value + step]
    if (found) return String(found.hadithnumber)
  }
  const next = Number(props.number) + step
  return Number.isInteger(next) && next >= 1 && next <= (props.book.total_hadiths || Infinity) ? String(next) : null
}

const prevNumber = computed(() => neighbour(-1))
const nextNumber = computed(() => neighbour(1))

// This source gives the hadith number only: no chapter or page.
const labelFor = item => t(
  'hadith.bookNumber',
  { book: bookName(props.book, props.language), n: item.hadithnumber },
  { locale: props.language },
)

function cardProps(item) {
  const c = bookContent(item)
  const arabicOnly = props.language === 'ar'
  return {
    arabic: c.arabic,
    translation: arabicOnly ? '' : c.translation,
    narrator: arabicOnly ? '' : c.narrator,
    gradeText: c.grade ? t('hadith.collectionLabel', { label: c.grade }) : '',
    sourceText: `${t('hadith.sourceLabel')}: ${bookName(props.book, props.language)}`,
  }
}

async function load({ append = false } = {}) {
  const mine = ++listSeq
  loading.value = true
  error.value = false
  try {
    const data = await ummahHadithApi.list({ collection: props.book.key, page: page.value, limit: 20 })
    if (mine !== listSeq) return
    const rows = data?.hadiths || []
    items.value = append ? [...items.value, ...rows] : rows
    const total = Number(data?.total_pages || 0)
    hasMore.value = page.value < total || (!total && rows.length >= 20)
  } catch {
    if (mine !== listSeq) return
    error.value = true
  } finally {
    if (mine === listSeq) loading.value = false
  }
}

function loadMore() {
  page.value += 1
  load({ append: true })
}

// The narration follows the typed number; clearing it returns to the list.
let typing = null
watch(wanted, (value) => {
  clearTimeout(typing)
  const n = value.trim()
  if (n === (props.number || '') || (n && !/^\d+(\.\d+)?$/.test(n))) return
  typing = setTimeout(() => emit('jump', n || null), 400)
})
watch(() => props.number, (number) => {
  if (wanted.value) wanted.value = number || ''
})
onBeforeUnmount(() => clearTimeout(typing))

watch(
  () => props.book.key,
  () => {
    items.value = []
    page.value = 1
    hasMore.value = false
    wanted.value = ''
    load()
  },
  { immediate: true },
)

watch(
  [() => props.book.key, () => props.number],
  async ([key, number]) => {
    const mine = ++oneSeq
    one.value = null
    oneError.value = false
    if (!number) return
    try {
      const row = await ummahHadithApi.one(key, number)
      if (mine !== oneSeq) return
      if (row) one.value = row
      else oneError.value = true
    } catch {
      if (mine === oneSeq) oneError.value = true
    }
  },
  { immediate: true },
)
</script>
