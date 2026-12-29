<!-- The one page container. list: browse and overview; detail: one record; reading: long-form. -->
<template>
  <div class="mx-auto w-full px-4 pb-12 pt-2 sm:px-6 sm:pt-4" :class="widths[width]">
    <slot />
  </div>
</template>

<script setup>
defineProps({ width: { type: String, default: 'list' } })

const widths = { list: 'max-w-6xl', detail: 'max-w-4xl', reading: 'max-w-3xl' }
</script>
