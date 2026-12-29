<!-- One book in the books list: cover, name, Arabic name and narration count. -->
<template>
  <button
    type="button"
    class="flex w-full items-center gap-3 rounded-xl border p-3 text-start text-sm touch-manipulation transition-colors"
    :class="selected
      ? 'border-brand bg-brand-muted text-brand font-semibold'
      : 'border-gray-200 bg-white text-gray-800 hover:border-brand/40 lg:border-transparent'"
    :aria-current="selected ? 'true' : undefined"
    @click="emit('select', book.key)"
  >
    <img
      v-if="!failed"
      :src="bookCoverSrc(book.key)"
      alt=""
      width="44"
      height="66"
      loading="lazy"
      decoding="async"
      class="h-[66px] w-11 shrink-0 rounded-md border border-gray-200 object-cover"
      @error="failed = true"
    />
    <BrandCover v-else variant="thumb" icon="pi-book" :seed="book.key" :step="step" />
    <span class="min-w-0 flex-1">
      <span class="block leading-snug"><bdi>{{ book.name }}</bdi></span>
      <span v-if="book.arabic_name" class="block text-xs font-normal leading-relaxed text-gray-500" ><bdi lang="ar">{{ book.arabic_name }}</bdi></span>
      <span v-if="count ?? book.total_hadiths" class="block text-xs font-normal tabular-nums text-gray-500">
        {{ count ?? book.total_hadiths }} {{ t('hadith.narrations') }}
      </span>
    </span>
  </button>
</template>

<script setup>
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import BrandCover from '@/components/common/BrandCover.vue'
import { bookCoverSrc } from './bookCovers.js'

const { t } = useI18n({ useScope: 'global' })

defineProps({
  book: { type: Object, required: true },
  step: { type: Number, default: 0 },
  // Set when a topic filter narrows the book.
  count: { type: Number, default: null },
  selected: { type: Boolean, default: false },
})

const emit = defineEmits(['select'])

const failed = ref(false)
</script>
