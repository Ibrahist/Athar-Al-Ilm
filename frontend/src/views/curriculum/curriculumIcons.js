// PrimeIcons class per track or subject, matched on slug/title keywords (EN + AR).
const RULES = [
  { icon: 'pi-clock', words: ['prayer', 'swala', 'salah', 'salat', 'صلاة'] },
  { icon: 'pi-wallet', words: ['zakat', 'zaka', 'zakah', 'زكاة'] },
  { icon: 'pi-heart', words: ['janaza', 'janazah', 'funeral', 'جنازة'] },
  { icon: 'pi-comment', words: ['dua', 'supplication', 'دعاء', 'أدعية'] },
  { icon: 'pi-users', words: ['manners', 'adab', 'etiquette', 'آداب', 'أدب'] },
  { icon: 'pi-moon', words: ['fasting', 'saum', 'swaum', 'sawm', 'siyam', 'ramadan', 'صيام', 'رمضان'] },
  { icon: 'pi-compass', words: ['seerah', 'sirah', 'سيرة'] },
  { icon: 'pi-shield', words: ['aqeedah', 'aqidah', 'creed', 'عقيدة'] },
  { icon: 'pi-bookmark', words: ['hadith', 'hadeeth', 'حديث'] },
  { icon: 'pi-book', words: ['quran', 'tafsir', 'قرآن'] },
  { icon: 'pi-file-edit', words: ['fiqh', 'فقه'] },
  { icon: 'pi-language', words: ['arabic', 'grammar', 'nahw', 'عربية', 'نحو'] },
]

const FALLBACK_ICON = 'pi-book'

export function iconForCurriculum(slug = '', title = '') {
  const haystack = `${slug} ${title}`.toLowerCase()
  const rule = RULES.find(r => r.words.some(w => haystack.includes(w)))
  return rule ? rule.icon : FALLBACK_ICON
}
