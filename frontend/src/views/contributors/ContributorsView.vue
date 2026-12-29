<template>
  <!-- Pattern: List / Index -->
  <div class="min-h-screen bg-white">
    <div class="max-w-3xl mx-auto px-4 sm:px-6 pt-2 pb-10 sm:pt-4">
      <p class="text-xs font-semibold uppercase tracking-widest text-brand mb-3 flex items-center gap-2">
        <i class="pi pi-users text-sm" aria-hidden="true" />
        {{ t('contributors.eyebrow') }}
      </p>
      <h1 class="text-3xl sm:text-4xl font-semibold text-gray-900 tracking-tight mb-3">
        {{ t('contributors.title') }}
      </h1>
      <p class="text-gray-600 text-base sm:text-lg leading-relaxed mb-10">
        {{ t('contributors.subtitle') }}
      </p>

      <section
        class="mb-12 rounded-2xl border border-brand/20 bg-brand/[0.04] p-5 sm:p-6"
        aria-labelledby="dua-heading"
      >
        <h2 id="dua-heading" class="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-brand mb-3">
          <i class="pi pi-book text-sm" aria-hidden="true" />
          {{ t('contributors.duaTitle') }}
        </h2>
        <p class="font-arabic text-xl sm:text-2xl leading-relaxed text-gray-900 text-end mb-3" dir="rtl" lang="ar">
          {{ t('contributors.duaArabic') }}
        </p>
        <p class="text-sm sm:text-base text-gray-700 leading-relaxed mb-2">
          {{ t('contributors.duaTranslation') }}
        </p>
        <p class="text-xs text-gray-500">
          {{ t('contributors.duaSource') }}
        </p>
      </section>

      <ul class="space-y-6">
        <li
          v-for="item in items"
          :key="item.id"
          class="flex gap-4 border-b border-gray-100 pb-6 last:border-0"
        >
          <span class="hidden sm:flex shrink-0 w-10 h-10 rounded-xl bg-brand/[0.06] text-brand items-center justify-center" aria-hidden="true">
            <i class="pi pi-user" />
          </span>
          <div class="min-w-0">
            <h3 class="text-lg font-semibold text-gray-900 mb-1">{{ item.name }}</h3>
            <p class="text-sm text-gray-600 leading-relaxed mb-2">{{ item.taken }}</p>
            <a
              v-if="item.href"
              :href="item.href"
              target="_blank"
              rel="noopener noreferrer"
              class="text-sm font-semibold text-brand hover:underline"
            >
              {{ item.linkLabel || item.href }}
            </a>
          </div>
        </li>
      </ul>

      <p class="mt-10 text-sm text-gray-500 leading-relaxed">
        {{ t('contributors.mitNote') }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSeo, SEO_ORIGIN } from '@/composables/useSeo'

const { t } = useI18n({ useScope: 'global' })

useSeo(() => {
  const title = t('contributors.title')
  const description = t('contributors.subtitle')
  const url = `${SEO_ORIGIN}/contributors`
  return {
    title,
    description,
    url,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'AboutPage',
          name: title,
          description,
          url,
          inLanguage: ['en', 'ar', 'sw'],
          isPartOf: { '@id': `${SEO_ORIGIN}/#website` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Athar Al \'Ilm', item: `${SEO_ORIGIN}/` },
            { '@type': 'ListItem', position: 2, name: title, item: url },
          ],
        },
      ],
    },
  }
})

const items = computed(() => [
  {
    id: 'tadabbur',
    name: t('contributors.items.tadabbur.name'),
    taken: t('contributors.items.tadabbur.taken'),
    href: 'https://github.com/mohhomadfarman/Tadabbur',
    linkLabel: 'github.com/mohhomadfarman/Tadabbur',
  },
  {
    id: 'quranapi',
    name: t('contributors.items.quranapi.name'),
    taken: t('contributors.items.quranapi.taken'),
    href: 'https://github.com/fawazahmed0/quran-api',
    linkLabel: 'github.com/fawazahmed0/quran-api',
  },
  {
    id: 'everyayah',
    name: t('contributors.items.everyayah.name'),
    taken: t('contributors.items.everyayah.taken'),
    href: 'https://everyayah.com/',
    linkLabel: 'everyayah.com',
  },
  {
    id: 'qurancom',
    name: t('contributors.items.qurancom.name'),
    taken: t('contributors.items.qurancom.taken'),
    href: 'https://api-docs.quran.com/',
    linkLabel: 'api-docs.quran.com',
  },
  {
    id: 'quranfi',
    name: t('contributors.items.quranfi.name'),
    taken: t('contributors.items.quranfi.taken'),
    href: 'https://github.com/Quranfi-Project/quranfi-web',
    linkLabel: 'Quranfi-Project/quranfi-web',
  },
  {
    id: 'ibnuh',
    name: t('contributors.items.ibnuh.name'),
    taken: t('contributors.items.ibnuh.taken'),
    href: 'https://github.com/ibnuh/quran',
    linkLabel: 'ibnuh/quran',
  },
  {
    id: 'adhan',
    name: t('contributors.items.adhan.name'),
    taken: t('contributors.items.adhan.taken'),
    href: 'https://github.com/batoulapps/adhan-js',
    linkLabel: 'batoulapps/adhan-js',
  },
  {
    id: 'islamhouse',
    name: t('contributors.items.islamhouse.name'),
    taken: t('contributors.items.islamhouse.taken'),
    href: 'https://islamhouse.com/',
    linkLabel: 'islamhouse.com',
  },
  {
    id: 'quranenc',
    name: t('contributors.items.quranenc.name'),
    taken: t('contributors.items.quranenc.taken'),
    href: 'https://quranenc.com/',
    linkLabel: 'quranenc.com',
  },
  {
    id: 'betterdesign',
    name: t('contributors.items.betterdesign.name'),
    taken: t('contributors.items.betterdesign.taken'),
    href: 'https://www.better.design/',
    linkLabel: 'better.design',
  },
])
</script>
