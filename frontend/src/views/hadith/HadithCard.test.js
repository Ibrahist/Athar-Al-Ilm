// @vitest-environment jsdom
import { describe, expect, it, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import en from '@/i18n/en.json'
import HadithCard from './HadithCard.vue'

const ARABIC = 'عَنْ عُمَرَ بْنِ الْخَطَّابِ'
const TRANSLATION = 'From Umar ibn al-Khattab'
const EXPLANATION = 'Explanation text in the reader language'

function mountCard(props = {}) {
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
  return mount(HadithCard, {
    props: { lang: 'en', ...props },
    global: { plugins: [i18n] },
  })
}

const originalIO = globalThis.IntersectionObserver

afterEach(() => {
  globalThis.IntersectionObserver = originalIO
})

describe('HadithCard', () => {
  it('shows Arabic first, then the translation, the explanation, then grade and source once', () => {
    const wrapper = mountCard({
      arabic: ARABIC,
      translation: TRANSLATION,
      explanation: EXPLANATION,
      gradeText: 'Grade: Sahih',
      sourceText: 'Source: Al-Hujjah',
    })
    const ar = wrapper.find('[lang="ar"]').element
    const tr = wrapper.get('p.text-base').element
    const ex = wrapper.get('p.text-sm.text-gray-700').element
    const grade = wrapper.findAll('footer p').find(p => p.text() === 'Grade: Sahih')
    expect(ar.getAttribute('dir')).toBe('rtl')
    expect(ar.classList.contains('font-arabic')).toBe(true)
    expect(ar.compareDocumentPosition(tr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(tr.compareDocumentPosition(ex) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(grade).toBeTruthy()
    expect(wrapper.text().split('Grade: Sahih').length - 1).toBe(1)
    expect(wrapper.text().split('Source: Al-Hujjah').length - 1).toBe(1)
  })

  it('says plainly when a translation is missing, and keeps the Arabic text', () => {
    const wrapper = mountCard({
      arabic: ARABIC,
      translationNote: 'No Kiswahili translation for this narration. The Arabic text is shown.',
      explanationNote: 'No Kiswahili explanation for this narration yet.',
    })
    expect(wrapper.find('[lang="ar"]').text()).toBe(ARABIC)
    expect(wrapper.text()).toContain('No Kiswahili translation for this narration.')
    expect(wrapper.text()).toContain('No Kiswahili explanation for this narration yet.')
  })

  it('hides the explanation section for book hadith that have no explanation', () => {
    const wrapper = mountCard({ arabic: ARABIC, translation: TRANSLATION, showExplanation: false })
    expect(wrapper.text()).not.toContain(en.hadith.explanation)
  })

  it('shows a skeleton, not missing text, while loading', () => {
    const wrapper = mountCard({ loading: true })
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.find('[lang="ar"]').exists()).toBe(false)
  })

  it('collapses long explanations behind Read more when collapsible', async () => {
    const long = 'x'.repeat(400)
    const wrapper = mountCard({ collapsible: true, explanation: long })
    const explanation = () => wrapper.findAll('p').find(p => p.text() === long)
    expect(explanation().classes()).toContain('line-clamp-4')
    const toggle = wrapper.findAll('button').find(b => b.text() === en.hadith.readMore)
    await toggle.trigger('click')
    expect(explanation().classes()).not.toContain('line-clamp-4')
    expect(wrapper.findAll('button').find(b => b.text() === en.hadith.readLess)).toBeTruthy()
  })

  it('emits visible when the card scrolls into view', async () => {
    let trigger
    globalThis.IntersectionObserver = class {
      constructor(cb) {
        trigger = cb
      }

      observe() {}

      disconnect() {}
    }
    const wrapper = mountCard({ arabic: ARABIC, loading: true })
    expect(wrapper.emitted('visible')).toBeUndefined()
    trigger([{ isIntersecting: true }])
    await nextTick()
    expect(wrapper.emitted('visible')).toHaveLength(1)
  })

  it('emits visible at once when IntersectionObserver is unavailable', async () => {
    globalThis.IntersectionObserver = undefined
    const wrapper = mountCard({ loading: true })
    await nextTick()
    expect(wrapper.emitted('visible')).toHaveLength(1)
  })

  it('emits visible again when the language changes', async () => {
    globalThis.IntersectionObserver = undefined
    const wrapper = mountCard({ loading: true, lang: 'en' })
    await nextTick()
    await wrapper.setProps({ lang: 'sw' })
    expect(wrapper.emitted('visible')).toHaveLength(2)
  })
})
