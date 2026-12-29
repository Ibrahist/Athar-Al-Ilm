import { stripSiteBrand } from '@/utils/stripSiteBrand'

// A summary that only names the speaker is short; anything longer says more and stays.
const SHORT_SUMMARY_MAX = 80
const PLACEHOLDER = /^Sikiliza somo la (.+)\. Mhutubu: ([^.]+)\.$/

// The lesson's speaker: from its audio block, else from the importer's line for this same title.
export function lessonSpeaker(blocks, title) {
  const audio = (blocks || []).find(b => b.type === 'audio' && b.body?.speaker)
  if (audio) return String(audio.body.speaker).trim()
  for (const block of blocks || []) {
    const match = block.type === 'text' && PLACEHOLDER.exec(stripSiteBrand(block.body?.text).trim())
    if (match && match[1] === title) return match[2]
  }
  return ''
}

// The importer's placeholder line, exactly, for this title and speaker.
export function isSpeakerPlaceholder(text, title, speaker) {
  if (!title || !speaker) return false
  return stripSiteBrand(text).trim() === `Sikiliza somo la ${title}. Mhutubu: ${speaker}.`
}

// A short summary such as "Muhadhara wa Kiswahili — Sheikh Abu Hashim." that only repeats the speaker.
export function summaryNamesSpeaker(summary, speaker) {
  const text = stripSiteBrand(summary).trim()
  return !!speaker && text.length > 0 && text.length <= SHORT_SUMMARY_MAX && text.includes(speaker)
}
