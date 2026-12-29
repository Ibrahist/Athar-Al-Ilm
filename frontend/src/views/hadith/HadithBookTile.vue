<!-- One book in the books cover grid. The whole tile is the button; the name is text under the cover. -->
<template>
  <button
    type="button"
    class="group flex w-full flex-col gap-2 rounded-xl text-center touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-2"
    :aria-current="selected ? 'true' : undefined"
    @click="emit('select', book.key)"
  >
    <span
      class="relative block aspect-[2/3] w-full overflow-hidden rounded-lg border bg-gray-100 shadow-sm transition-colors"
      :class="selected ? 'border-brand ring-2 ring-brand' : 'border-gray-200 group-hover:border-brand/40'"
    >
      <img
        v-if="!failed"
        :src="bookCoverSrc(book.key)"
        alt=""
        loading="lazy"
        decoding="async"
        class="absolute inset-0 h-full w-full object-contain"
        @error="failed = true"
      />
      <BrandCover
        v-else
        class="absolute inset-0"
        variant="banner"
        icon="pi-book"
        :seed="book.key"
        :step="step"
        :title="book.name"
      />
    </span>
    <span class="block text-xs sm:text-sm lg:text-xs leading-snug" :class="selected ? 'font-semibold text-brand' : 'text-gray-800'" dir="auto">
      {{ book.name }}
    </span>
    <span
      v-if="book.arabic_name"
      class="block text-xs leading-snug"
      :class="selected ? 'text-brand/70' : 'text-gray-500'"
      dir="rtl"
      lang="ar"
    >{{ book.arabic_name }}</span>
  </button>
</template>

<script setup>
import { ref } from 'vue'
import BrandCover from '@/components/common/BrandCover.vue'
import { bookCoverSrc } from './bookCovers.js'

defineProps({
  book: { type: Object, required: true },
  step: { type: Number, default: 0 },
  selected: { type: Boolean, default: false },
})

const emit = defineEmits(['select'])

const failed = ref(false)
</script>
