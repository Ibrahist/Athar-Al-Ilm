<!-- Right panel (own screen on phones) for a topic: filterable narrations, or one narration. -->
<template>
  <div class="space-y-4">
    <header v-if="categoryId" class="hidden lg:flex items-center gap-3">
      <BrandCover variant="thumb" :seed="String(categoryId)" :step="step" />
      <div class="min-w-0">
        <h2 class="text-lg font-semibold leading-snug text-gray-900" dir="auto">{{ title }}</h2>
        <p v-if="inScope.length" class="text-xs tabular-nums text-gray-500">{{ inScope.length }} {{ t('hadith.narrations') }}</p>
      </div>
    </header>

    <div class="flex justify-end gap-2" :class="narrationId && !only ? 'lg:hidden' : ''">
      <HadithSearchInput v-if="!narrationId && categoryId" v-model="filter" class="min-w-0 flex-1" :label="t('hadith.filterNarrations')" />
      <slot name="tools" />
    </div>

    <template v-if="narrationId">
      <div v-if="inScope.length" class="flex justify-end gap-3">
        <button type="button" class="athar-btn-secondary" :disabled="!prevId" @click="emit('open', prevId)">
          {{ t('hadith.prev') }}
        </button>
        <button type="button" class="athar-btn-secondary" :disabled="!nextId" @click="emit('open', nextId)">
          {{ t('hadith.next') }}
        </button>
      </div>
      <HadithCard
        :key="`${language}:${narrationId}`"
        :lang="language"
        :label="labelFor(narrationId)"
        :loading="isLoading(narrationId)"
        :error="errorFor(narrationId)"
        v-bind="cardProps(narrationId)"
      />
    </template>

    <template v-else-if="categoryId">
      <div v-if="loading" class="flex flex-col gap-4">
        <div v-for="n in 3" :key="n" class="athar-card h-48 animate-pulse bg-gray-50" />
      </div>
      <p v-else-if="error" class="text-sm text-red-600">{{ t('hadith.loadError') }}</p>
      <p v-else-if="!filtered.length" class="athar-card border-dashed py-12 text-center text-sm text-gray-500">
        {{ filter ? t('hadith.noResults') : t('hadith.empty') }}
      </p>
      <ul v-else class="flex flex-col gap-4" role="list">
        <li v-for="row in visible" :key="`${language}:${categoryId}:${row.id}`">
          <HadithCard
            :lang="language"
            collapsible
            :label="labelFor(row.id)"
            :loading="isLoading(row.id)"
            :error="errorFor(row.id)"
            v-bind="cardProps(row.id)"
            @visible="details.ensure(language, row.id)"
          >
            <template #actions>
              <button type="button" class="athar-btn-secondary" @click="emit('open', row.id)">
                {{ t('hadith.openNarration') }}
              </button>
            </template>
          </HadithCard>
        </li>
      </ul>
      <div v-if="filtered.length > shown" class="flex justify-center">
        <button type="button" class="athar-btn-secondary" @click="shown += PAGE">{{ t('hadith.more') }}</button>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { hadeethApi } from '@/api/hadeeth'
import BrandCover from '@/components/common/BrandCover.vue'
import HadithCard from './HadithCard.vue'
import HadithSearchInput from './HadithSearchInput.vue'
import { topicContent } from './hadithContent.js'
import { createHadithDetails } from './hadithDetails.js'
import { matches } from './hadithSearch.js'
import { citationLabel } from './citations.js'
import { loadBookIndex } from './topicBooks.js'

const PAGE = 20

const props = defineProps({
  language: { type: String, required: true },
  languageName: { type: String, required: true },
  categoryId: { type: [String, Number], default: null },
  narrationId: { type: [String, Number], default: null },
  title: { type: String, default: '' },
  step: { type: Number, default: 0 },
  titles: { type: Object, required: true },
  // Narration ids to keep, when the topic is narrowed to one book.
  only: { type: Set, default: null },
  preferBook: { type: String, default: '' },
})

const emit = defineEmits(['open'])

const { t } = useI18n({ useScope: 'global' })

const store = reactive(new Map())
const details = createHadithDetails({ fetchOne: (id, lang) => hadeethApi.one(id, lang), store })

const rows = ref([])
const loading = ref(false)
const error = ref(false)
const filter = ref('')
const shown = ref(PAGE)
let seq = 0

const inScope = computed(() =>
  props.only ? rows.value.filter(r => props.only.has(String(r.id))) : rows.value,
)
const filtered = computed(() =>
  filter.value.trim() ? inScope.value.filter(r => matches(r.key, filter.value)) : inScope.value,
)
const visible = computed(() => filtered.value.slice(0, shown.value))

const position = computed(() => inScope.value.findIndex(r => String(r.id) === String(props.narrationId)))
const prevId = computed(() => (position.value > 0 ? inScope.value[position.value - 1].id : null))
const nextId = computed(() => (position.value >= 0 ? inScope.value[position.value + 1]?.id ?? null : null))

// Book, number, volume and page as the source cites them.
const bookIndex = ref(null)
loadBookIndex().then(index => { bookIndex.value = index }).catch(() => {})
const labelFor = id => citationLabel(id, bookIndex.value, {
  language: props.language,
  prefer: props.preferBook,
  translate: (key, named) => t(key, named, { locale: props.language }),
})
const entry = id => store.get(`${props.language}:${id}`)
const isLoading = id => !entry(id) || entry(id).status === 'loading'
const errorFor = id => (entry(id)?.status === 'error' ? t('hadith.loadError') : '')

function cardProps(id) {
  const c = topicContent(entry(id)?.row || null, props.language)
  const language = props.languageName
  return {
    arabic: c?.arabic || '',
    translation: c?.translation || '',
    translationNote: c?.translationMissing ? t('hadith.noTranslation', { language }) : '',
    explanation: c?.explanation || '',
    explanationNote: c?.explanationMissing ? t('hadith.noExplanation', { language }) : '',
    gradeText: c?.grade ? `${t('hadith.gradeLabel')}: ${c.grade}` : '',
    sourceText: c?.source ? `${t('hadith.sourceLabel')}: ${c.source}` : '',
  }
}

async function loadRows() {
  const mine = ++seq
  rows.value = []
  error.value = false
  loading.value = Boolean(props.categoryId)
  if (!props.categoryId) return
  try {
    const list = await props.titles.titlesFor(props.language, props.categoryId)
    if (mine === seq) rows.value = list
  } catch {
    if (mine === seq) error.value = true
  } finally {
    if (mine === seq) loading.value = false
  }
}

watch(
  [() => props.categoryId, () => props.language],
  () => {
    details.cancelPending()
    filter.value = ''
    shown.value = PAGE
    loadRows()
  },
  { immediate: true },
)

watch(
  [() => props.narrationId, () => props.language],
  ([id, lang]) => {
    if (id) details.ensure(lang, id)
  },
  { immediate: true },
)

watch(filter, () => {
  shown.value = PAGE
})
</script>
