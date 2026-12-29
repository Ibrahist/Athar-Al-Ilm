import { ref } from 'vue'

const SAVED_KEY = 'athar-hadith-saved'
const LAST_KEY = 'athar-hadith-last'
const SIZE_KEY = 'athar-hadith-ar-size'
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null)
export const MAX_SAVED = 300

function read(key, fallback) {
  try {
    return JSON.parse(store()?.getItem(key) || '') ?? fallback
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    store()?.setItem(key, JSON.stringify(value))
  } catch {
    /* storage full or blocked: keep working in memory */
  }
}

export const savedList = ref(Array.isArray(read(SAVED_KEY, [])) ? read(SAVED_KEY, []) : [])
export const lastViewed = ref(read(LAST_KEY, null))
const initialSize = Number(store()?.getItem(SIZE_KEY))
export const arabicSize = ref(initialSize >= 0 && initialSize <= 2 ? initialSize : 1)

export const isSaved = id => savedList.value.some(row => String(row.id) === String(id))

export function toggleSaved(item) {
  if (isSaved(item.id)) savedList.value = savedList.value.filter(row => String(row.id) !== String(item.id))
  else savedList.value = [{ id: String(item.id), title: String(item.title || '') }, ...savedList.value].slice(0, MAX_SAVED)
  write(SAVED_KEY, savedList.value)
}

export function recordLast(item) {
  lastViewed.value = { id: String(item.id), title: String(item.title || '') }
  write(LAST_KEY, lastViewed.value)
}

export function stepArabicSize(delta) {
  arabicSize.value = Math.min(2, Math.max(0, arabicSize.value + delta))
  store()?.setItem(SIZE_KEY, String(arabicSize.value))
}
