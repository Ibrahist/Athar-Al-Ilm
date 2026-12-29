<!-- The one page header: optional back button, title, one line of description, one primary action. -->
<template>
  <header class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div class="flex min-w-0 items-start gap-2">
      <RouterLink
        v-if="backTo"
        :to="backTo"
        class="-ms-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        :aria-label="backLabel"
      >
        <i class="pi pi-arrow-left icon-dir" aria-hidden="true" />
      </RouterLink>
      <div class="min-w-0">
        <h1 class="text-2xl font-semibold leading-tight text-gray-900 sm:text-3xl" :class="backTo ? 'pt-1.5 sm:pt-1' : ''">{{ title }}</h1>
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
  backTo: { type: [String, Object], default: null },
  backLabel: { type: String, default: '' },
})
</script>
