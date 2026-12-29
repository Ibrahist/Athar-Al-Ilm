<!-- One narration, full size: reference, Arabic, translation, folded explanation, then the facts. -->
<template>
  <article class="athar-card flex flex-col !p-0 overflow-hidden" :aria-busy="loading ? 'true' : undefined">
    <header v-if="reference" class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-gray-100 px-4 py-3 sm:px-6">
      <h3 class="text-sm font-semibold tabular-nums text-gray-900"><bdi>{{ reference }}</bdi></h3>
      <p v-if="place" class="text-xs tabular-nums text-gray-500">{{ place }}</p>
    </header>

    <div v-if="loading" class="min-h-64 space-y-4 px-4 py-6 animate-pulse sm:px-6" aria-hidden="true">
      <div class="h-6 w-11/12 rounded bg-gray-100" />
      <div class="h-4 w-full rounded bg-gray-100" />
      <div class="h-4 w-2/3 rounded bg-gray-100" />
    </div>
    <p v-else-if="error" class="px-4 py-12 text-center text-sm text-red-600">{{ error }}</p>

    <template v-else>
      <div class="space-y-6 px-4 py-6 sm:px-6">
        <p
          v-if="arabic"
          dir="rtl"
          lang="ar"
          class="font-arabic text-[1.35rem] sm:text-2xl leading-[2.1] text-gray-900 whitespace-pre-wrap text-start"
        >{{ arabic }}</p>

        <section v-if="translation || translationNote" class="space-y-2 border-t border-gray-100 pt-5">
          <template v-if="translation">
            <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t('hadith.translationLabel') }}</h4>
            <p class="max-w-[70ch] text-base leading-relaxed text-gray-800 whitespace-pre-wrap text-pretty">{{ translation }}</p>
          </template>
          <p v-else class="text-sm text-gray-500">{{ translationNote }}</p>
        </section>
      </div>

      <details v-if="showExplanation && explanation" class="group border-t border-gray-100">
        <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-brand hover:bg-gray-50 sm:px-6 [&::-webkit-details-marker]:hidden">
          {{ t('hadith.explanation') }}
          <i class="pi pi-chevron-down text-xs transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <p class="max-w-[75ch] px-4 pb-5 pt-1 text-sm sm:text-base leading-relaxed text-gray-700 whitespace-pre-wrap text-pretty sm:px-6">{{ explanation }}</p>
      </details>
      <p v-else-if="showExplanation && explanationNote" class="border-t border-gray-100 px-4 py-3 text-sm text-gray-500 sm:px-6">{{ explanationNote }}</p>

      <footer v-if="facts.length || note" class="mt-auto space-y-2 border-t border-gray-100 bg-gray-50 px-4 py-4 sm:px-6">
        <dl v-if="facts.length" class="grid grid-cols-[minmax(5rem,auto)_1fr] gap-x-4 gap-y-1.5 text-xs leading-5">
          <template v-for="fact in facts" :key="fact.label">
            <dt class="text-gray-500">{{ fact.label }}</dt>
            <dd class="min-w-0 text-gray-800"><bdi>{{ fact.value }}</bdi></dd>
          </template>
        </dl>
        <p v-if="note" class="text-xs text-gray-500">{{ note }}</p>
      </footer>
    </template>
  </article>
</template>

<script setup>
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

defineProps({
  reference: { type: String, default: '' },
  place: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  arabic: { type: String, default: '' },
  translation: { type: String, default: '' },
  translationNote: { type: String, default: '' },
  explanation: { type: String, default: '' },
  explanationNote: { type: String, default: '' },
  showExplanation: { type: Boolean, default: true },
  // Footer rows, as { label, value }.
  facts: { type: Array, default: () => [] },
  note: { type: String, default: '' },
})
</script>
