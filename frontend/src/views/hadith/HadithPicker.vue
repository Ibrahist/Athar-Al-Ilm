<!-- Jumps to any book or topic on screens without the side panel. -->
<template>
  <label class="shrink-0">
    <span class="sr-only">{{ t('hadith.browseAs') }}</span>
    <select
      class="athar-control !w-32 sm:!w-56 truncate text-sm font-semibold"
      data-testid="hadith-picker"
      :value="modelValue"
      @change="emit('pick', $event.target.value)"
    >
      <optgroup :label="t('hadith.modeBooks')">
        <option value="books">{{ t('hadith.allBooks') }}</option>
        <option v-for="book in books" :key="book.key" :value="`book:${book.key}`">{{ book.name }}</option>
      </optgroup>
      <optgroup :label="t('hadith.modeTopics')">
        <option value="topics">{{ t('hadith.allTopics') }}</option>
        <option v-for="topic in topics" :key="topic.id" :value="`cat:${topic.id}`">{{ topic.title }}</option>
      </optgroup>
    </select>
  </label>
</template>

<script setup>
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

defineProps({
  modelValue: { type: String, required: true },
  books: { type: Array, default: () => [] },
  topics: { type: Array, default: () => [] },
})

const emit = defineEmits(['pick'])
</script>
