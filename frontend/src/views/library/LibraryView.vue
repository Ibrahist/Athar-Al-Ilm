<template>
  <!-- Pattern: List / Index -->
  <PageShell>
    <PageHeader
      title="Books for the Ummah"
      description="Scholar-reviewed Islamic books — read online, listen, or download. Free forever."
    />

    <!-- Search + filters -->
    <div class="mb-6 space-y-3">
      <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div class="relative flex-1">
          <svg
            class="absolute left-3 rtl:left-auto rtl:right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none"
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
          </svg>
          <input
            v-model="searchQuery"
            type="search"
            placeholder="Search books…"
            class="athar-control pl-9 rtl:pl-3 rtl:pr-9"
            @input="debouncedSearch"
          />
        </div>

        <select
          v-model="langFilter"
          @change="fetchBooks"
          class="athar-control cursor-pointer sm:w-48"
        >
          <option value="">All Languages</option>
          <option value="en">English</option>
          <option value="ar">العربية</option>
          <option value="ur">اردو</option>
          <option value="fr">Français</option>
          <option value="id">Bahasa</option>
        </select>
      </div>

      <div v-if="categories.length" class="flex flex-wrap gap-2">
        <button
          @click="categoryFilter = ''; fetchBooks()"
          class="athar-chip"
          :class="categoryFilter === '' ? 'athar-chip--on' : ''"
        >
          All
        </button>
        <button
          v-for="cat in categories"
          :key="cat"
          @click="categoryFilter = cat; fetchBooks()"
          class="athar-chip"
          :class="categoryFilter === cat ? 'athar-chip--on' : ''"
        >
          {{ cat }}
        </button>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      <div
        v-for="n in 8" :key="n"
        class="animate-pulse overflow-hidden rounded-2xl border border-gray-200 bg-gray-100"
      >
        <div class="aspect-[3/4] bg-gray-200"></div>
        <div class="p-3 space-y-2">
          <div class="h-3 rounded-full bg-gray-200 w-full"></div>
          <div class="h-3 rounded-full bg-gray-100 w-2/3"></div>
        </div>
      </div>
    </div>

    <!-- Error -->
    <div
      v-else-if="error"
      role="alert"
      class="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl text-sm"
    >
      {{ error }}
    </div>

    <EmptyState
      v-else-if="books.length === 0 && (searchQuery || categoryFilter || langFilter)"
      title="No books match these filters"
      description="Try a broader search or reset filters."
      clear-label="Clear all filters"
      @clear="resetFilters"
    />
    <EmptyState
      v-else-if="books.length === 0"
      title="No books yet"
      description="Scholar-reviewed books will appear here when published."
    >
      <template #action>
        <RouterLink
          to="/learn"
          class="athar-btn-primary"
        >
          Start learning
        </RouterLink>
      </template>
    </EmptyState>

    <!-- Grid -->
    <div
      v-else
      class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
    >
      <RouterLink
        v-for="book in books"
        :key="book.id"
        :to="{ name: 'book', params: { slug: book.slug } }"
        class="group flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 rounded-2xl"
      >
        <!-- Cover -->
        <div class="relative aspect-[3/4] overflow-hidden rounded-xl ring-1 ring-black/5 shadow-sm transition-shadow duration-300 group-hover:shadow-md">
          <!-- Real cover -->
          <img
            v-if="book.cover_url"
            :src="book.cover_url"
            :alt="book.title"
            class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
            loading="lazy"
          />

          <!-- Generated fallback cover (deterministic per book) -->
          <div
            v-else
            class="w-full h-full flex flex-col justify-between p-4 text-white"
            :style="{ backgroundImage: coverGradient(book) }"
          >
            <span class="text-xs font-semibold uppercase tracking-[0.2em] opacity-80">
              {{ book.category || 'Athar Al \'Ilm' }}
            </span>
            <span class="text-base font-semibold leading-tight line-clamp-4">
              {{ book.title }}
            </span>
            <span class="text-xs font-medium opacity-80 truncate">
              {{ book.author || '' }}
            </span>
          </div>

          <!-- Audio indicator (top-end) -->
          <div
            v-if="book.has_audio"
            class="absolute top-2.5 end-2.5 w-6 h-6 rounded-full flex items-center justify-center bg-brand shadow-md"
            title="Audiobook available"
          >
            <svg class="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 24 24">
              <path d="M3 18v-6a9 9 0 0 1 18 0v6"/>
              <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>
            </svg>
          </div>
        </div>

        <!-- Info -->
        <div class="pt-3 flex flex-col">
          <h3 class="text-gray-900 text-sm font-semibold leading-snug line-clamp-2 group-hover:text-brand transition-colors duration-200">
            {{ book.title }}
          </h3>
          <p class="text-gray-500 text-xs mt-1 truncate">{{ book.author || 'Unknown' }}</p>

          <p v-if="metaLine(book)" class="mt-1 text-xs text-gray-500">{{ metaLine(book) }}</p>
        </div>
      </RouterLink>
    </div>
  </PageShell>
</template>

<script setup>
import { ref, onMounted, onServerPrefetch } from 'vue'
import { libraryApi } from '@/api/library'
import { useSsrDataStore } from '@/stores/ssrData'
import { useSeo, SEO_ORIGIN } from '@/composables/useSeo'
import EmptyState from '@/components/common/EmptyState.vue'
import PageShell from '@/components/common/PageShell.vue'
import PageHeader from '@/components/common/PageHeader.vue'

const ssr            = useSsrDataStore()
const books          = ref(ssr.get('library:books') ?? [])

useSeo(() => {
  const url = `${SEO_ORIGIN}/library`
  const published = (books.value || []).filter((b) => b && b.slug && b.title)
  return {
    title: 'Islamic Library',
    description: 'Free Islamic books: read online, listen as audiobook, or download. Scholar-reviewed collection for every Muslim.',
    url,
    jsonLd: published.length
      ? {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: 'Athar Al \'Ilm Library',
          itemListElement: published.map((b, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: b.title,
            url: `${SEO_ORIGIN}/library/${b.slug}`,
          })),
        }
      : undefined,
  }
})
const categories     = ref([])
const loading        = ref(ssr.get('library:books') == null)
const error          = ref('')

// Prerender the default (unfiltered) book grid into the static HTML.
onServerPrefetch(async () => {
  try {
    books.value = await libraryApi.getBooks()
    ssr.set('library:books', books.value)
  } catch {
    /* leave empty; client surfaces the error */
  } finally {
    loading.value = false
  }
})
const searchQuery    = ref('')
const categoryFilter = ref('')
const langFilter     = ref('')

let debounceTimer = null

// Deterministic gradient for books without a cover, so they still look intentional.
const COVER_PALETTES = [
  ['#0B3D2E', '#072a20'],
  ['#0f766e', '#053b35'],
  ['#7c3aed', '#3b1278'],
  ['#b45309', '#5c2a06'],
  ['#be123c', '#5e0a1e'],
  ['#14532d', '#0b2e1f'],
  ['#0f5c4d', '#063a31'],
]
function coverGradient(book) {
  const key = book.slug || book.title || ''
  let hash = 0
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0
  const [from, to] = COVER_PALETTES[hash % COVER_PALETTES.length]
  return `linear-gradient(150deg, ${from} 0%, ${to} 100%)`
}

function metaLine(book) {
  const parts = []
  if (book.page_count) parts.push(`${book.page_count} pages`)
  if (book.volume_count > 1) parts.push(`${book.volume_count} volumes`)
  if (book.language && book.language !== 'en') parts.push(book.language.toUpperCase())
  return parts.join(' · ')
}

function debouncedSearch() {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(fetchBooks, 350)
}

async function fetchBooks() {
  error.value   = ''
  loading.value = true
  try {
    const params = {}
    if (searchQuery.value)    params.q        = searchQuery.value
    if (categoryFilter.value) params.category  = categoryFilter.value
    if (langFilter.value)     params.language  = langFilter.value
    books.value = await libraryApi.getBooks(params)
  } catch {
    error.value = 'Failed to load books. Please try again.'
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  searchQuery.value    = ''
  categoryFilter.value = ''
  langFilter.value     = ''
  fetchBooks()
}

onMounted(async () => {
  // Books are prerendered/hydrated; only fetch if we have none (avoids the
  // skeleton flash). Categories (filter chips) aren't prerendered — load them.
  if (!books.value.length) fetchBooks()
  try {
    categories.value = await libraryApi.getCategories()
  } catch {
    /* filter chips are non-critical */
  }
})
</script>
