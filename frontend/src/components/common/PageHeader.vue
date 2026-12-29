<!-- The one page header: title, one line of description, one primary action. -->
<template>
  <header class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div class="flex min-w-0 items-start gap-2">
      <div class="min-w-0">
        <h1 class="text-2xl font-semibold leading-tight text-gray-900 sm:text-3xl">{{ title }}</h1>
        <p v-if="description" class="mt-1 max-w-[70ch] text-sm text-gray-600 sm:text-base">{{ description }}</p>
        <slot name="meta" />
      </div>
    </div>
    <div v-if="$slots.actions" class="flex shrink-0 flex-wrap items-center gap-2">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
})
</script>
