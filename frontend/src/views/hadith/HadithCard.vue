<!-- One hadith card, used in the list and in the detail. Order: Arabic, translation, explanation, grade and source. -->
<template>
  <article ref="root" class="athar-card space-y-3" :aria-busy="loading ? 'true' : undefined">
    <p v-if="label" class="text-xs font-semibold tabular-nums text-gray-500">{{ label }}</p>

    <div v-if="loading" class="space-y-2.5 animate-pulse" aria-hidden="true">
      <div class="h-5 w-11/12 rounded bg-gray-100" />
      <div class="h-4 w-full rounded bg-gray-100" />
      <div class="h-4 w-2/3 rounded bg-gray-100" />
    </div>
    <p v-else-if="error" class="text-sm text-red-600">{{ error }}</p>

    <template v-else>
      <div v-if="arabic">
        <p
          dir="rtl"
          lang="ar"
          class="font-arabic text-[1.25rem] sm:text-[1.4rem] leading-[2] text-gray-900 whitespace-pre-wrap text-start"
          :class="collapsedFor('arabic', arabic) ? 'line-clamp-4' : ''"
        >{{ arabic }}</p>
        <button
          v-if="toggleFor(arabic)"
          type="button"
          class="min-h-11 text-sm font-semibold text-brand touch-manipulation"
          :aria-expanded="expanded.arabic ? 'true' : 'false'"
          @click="expanded.arabic = !expanded.arabic"
        >{{ expanded.arabic ? t('hadith.readLess') : t('hadith.readMore') }}</button>
      </div>

      <div v-if="translation || translationNote || narrator" class="space-y-1 border-t border-gray-100 pt-3">
        <p v-if="narrator" class="text-sm font-semibold text-gray-500">
          {{ t('hadith.narratorLabel') }}: {{ narrator }}
        </p>
        <template v-if="translation">
          <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t('hadith.translationLabel') }}</p>
          <p
            class="text-base leading-relaxed text-gray-800 whitespace-pre-wrap text-pretty"
            :class="collapsedFor('translation', translation) ? 'line-clamp-3' : ''"
          >{{ translation }}</p>
          <button
            v-if="toggleFor(translation)"
            type="button"
            class="min-h-11 text-sm font-semibold text-brand touch-manipulation"
            :aria-expanded="expanded.translation ? 'true' : 'false'"
            @click="expanded.translation = !expanded.translation"
          >{{ expanded.translation ? t('hadith.readLess') : t('hadith.readMore') }}</button>
        </template>
        <p v-else-if="translationNote" class="text-sm text-gray-500">{{ translationNote }}</p>
      </div>

      <div v-if="showExplanation && (explanation || explanationNote)" class="space-y-1 border-t border-gray-100 pt-3">
        <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t('hadith.explanation') }}</p>
        <template v-if="explanation">
          <p
            class="text-sm sm:text-base leading-relaxed text-gray-700 whitespace-pre-wrap text-pretty"
            :class="collapsedFor('explanation', explanation) ? 'line-clamp-4' : ''"
          >{{ explanation }}</p>
          <button
            v-if="toggleFor(explanation)"
            type="button"
            class="min-h-11 text-sm font-semibold text-brand touch-manipulation"
            :aria-expanded="expanded.explanation ? 'true' : 'false'"
            @click="expanded.explanation = !expanded.explanation"
          >{{ expanded.explanation ? t('hadith.readLess') : t('hadith.readMore') }}</button>
        </template>
        <p v-else class="text-sm text-gray-500">{{ explanationNote }}</p>
      </div>

      <footer class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-gray-100 pt-3">
        <div class="min-w-0 space-y-1">
          <p v-if="gradeText" class="text-xs text-gray-600">{{ gradeText }}</p>
          <p v-if="gradeNote" class="text-xs text-gray-500">{{ gradeNote }}</p>
          <p v-if="sourceText" class="text-xs text-gray-500">{{ sourceText }}</p>
        </div>
        <div v-if="$slots.actions" class="shrink-0">
          <slot name="actions" />
        </div>
      </footer>
    </template>
  </article>
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isLong } from './hadithContent.js'

const { t } = useI18n({ useScope: 'global' })

const props = defineProps({
  lang: { type: String, default: '' },
  label: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  arabic: { type: String, default: '' },
  translation: { type: String, default: '' },
  translationNote: { type: String, default: '' },
  narrator: { type: String, default: '' },
  explanation: { type: String, default: '' },
  explanationNote: { type: String, default: '' },
  showExplanation: { type: Boolean, default: true },
  gradeText: { type: String, default: '' },
  gradeNote: { type: String, default: '' },
  sourceText: { type: String, default: '' },
  collapsible: { type: Boolean, default: false },
})

const emit = defineEmits(['visible'])

const root = ref(null)
const seen = ref(false)
const expanded = reactive({ arabic: false, translation: false, explanation: false })
let observer = null

function toggleFor(text) {
  return props.collapsible && isLong(text)
}

function collapsedFor(key, text) {
  return toggleFor(text) && !expanded[key]
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') {
    seen.value = true
    return
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(e => e.isIntersecting)) return
      seen.value = true
      observer?.disconnect()
    },
    { rootMargin: '200px 0px' },
  )
  observer.observe(root.value)
})

onBeforeUnmount(() => observer?.disconnect())

watch([seen, () => props.lang], ([visible]) => {
  if (visible) emit('visible')
})
</script>
