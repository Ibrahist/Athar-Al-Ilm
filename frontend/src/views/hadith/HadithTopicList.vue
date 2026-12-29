<!-- Topic rows: cover thumb, the title as the source gives it, and its narration count. Used by the desktop sidebar and the phone disclosure. -->
<template>
  <ul role="list" :class="grid ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3' : 'flex flex-col gap-0.5'">
    <li v-for="(topic, idx) in topics" :key="topic.id">
      <button
        type="button"
        class="flex w-full min-h-12 items-center gap-3 text-start text-sm touch-manipulation transition-colors"
        :class="[
          grid ? 'athar-card h-full hover:border-brand/40' : 'rounded-xl px-3 py-2 hover:bg-gray-50',
          String(activeId) === String(topic.id) ? 'bg-brand-muted text-brand font-semibold' : 'text-gray-700',
        ]"
        :aria-current="String(activeId) === String(topic.id) ? 'true' : undefined"
        @click="emit('select', topic.id)"
      >
        <BrandCover variant="thumb" :seed="String(topic.id)" :step="idx" />
        <span class="min-w-0 flex-1">
          <span class="block leading-snug" dir="auto">{{ topic.title }}</span>
          <span
            class="block text-xs tabular-nums mt-0.5"
            :class="String(activeId) === String(topic.id) ? 'text-brand/70' : 'text-gray-500'"
          >
            {{ topic.hadeeths_count }} {{ t('hadith.narrations') }}
          </span>
        </span>
      </button>
    </li>
  </ul>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import BrandCover from '@/components/common/BrandCover.vue'

const { t } = useI18n({ useScope: 'global' })

defineProps({
  topics: { type: Array, default: () => [] },
  activeId: { type: [String, Number], default: null },
  grid: { type: Boolean, default: false },
})

const emit = defineEmits(['select'])
</script>
