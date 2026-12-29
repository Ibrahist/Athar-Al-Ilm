/**
 * Maps source rows to what the hadith card shows. Text is only ever passed through
 * (trimmed); nothing is translated, paraphrased or generated. C-SRC.
 */
export const COLLAPSE_AFTER = 320

const ARABIC = 'ar'

export function topicContent(row, lang) {
  if (!row) return null
  const arabic = String(row.hadeeth_ar || (lang === ARABIC ? row.hadeeth : '') || '').trim()
  const text = String(row.hadeeth || '').trim()
  const offered = !Array.isArray(row.translations) || row.translations.includes(lang)

  let translation = ''
  let translationMissing = false
  if (lang !== ARABIC) {
    if (offered && text && text !== arabic) translation = text
    else translationMissing = true
  }

  const explanation = String(row.explanation || '').trim()

  return {
    arabic,
    translation,
    translationMissing,
    explanation,
    explanationMissing: !explanation,
    grade: String(row.grade || '').trim(),
    source: String(row.attribution || '').trim(),
  }
}

export function bookContent(item) {
  if (!item) return null
  const english = String(item.english || '')
  const grade = String(item.grade || '').trim()
  return {
    arabic: String(item.arabic || '').trim(),
    translation: stripNarrator(english).trim(),
    narrator: extractNarrator(english),
    grade: grade && grade.toLowerCase() !== 'none' ? grade : '',
  }
}

export function extractNarrator(english) {
  const m = String(english || '').match(/^Narrated\s+([^:]+):/i)
  return m ? m[1].trim() : ''
}

export function stripNarrator(english) {
  return String(english || '').replace(/^Narrated\s+[^:]+:\s*/i, '')
}

export function isLong(text) {
  return String(text || '').length > COLLAPSE_AFTER
}
