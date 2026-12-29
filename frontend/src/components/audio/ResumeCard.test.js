// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createPinia, setActivePinia } from 'pinia'
import en from '@/i18n/en.json'
import { useAuthStore } from '@/stores/auth'
import { usePlayerStore } from '@/stores/player'
import { rememberLessonAudio } from '@/utils/lessonAudio'
import ResumeCard from './ResumeCard.vue'

const URL = 'https://cdn.example.test/resume.mp3'

let wrapper

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  }
}

function mountCard() {
  wrapper = mount(ResumeCard, {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: { RouterLink: { name: 'RouterLinkStub', props: ['to'], template: '<a><slot /></a>' } },
    },
  })
  return wrapper
}

function saveLast() {
  rememberLessonAudio({
    slug: 'lesson-9',
    title: 'Lesson Nine',
    url: URL,
    position: 185,
    speaker: 'Shaykh B',
    trackSlug: 'track-b',
    subjectSlug: 'subject-b',
  })
}

beforeEach(() => {
  globalThis.localStorage = memoryStorage()
  setActivePinia(createPinia())
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('ResumeCard', () => {
  it('renders nothing without a saved lesson', () => {
    useAuthStore().token = 'token'
    mountCard()
    expect(wrapper.html()).not.toContain('Continue listening')
  })

  it('renders nothing for a signed-out visitor even with a saved lesson', () => {
    saveLast()
    mountCard()
    expect(wrapper.html()).not.toContain('Continue listening')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('shows the saved lesson, its position and a link back to it for a signed-in learner', () => {
    useAuthStore().token = 'token'
    saveLast()
    mountCard()

    expect(wrapper.text()).toContain('Continue listening')
    expect(wrapper.text()).toContain('Lesson Nine')
    expect(wrapper.text()).toContain('Stopped at 3:05')
    expect(wrapper.findComponent({ name: 'RouterLinkStub' }).props('to')).toEqual({
      name: 'lesson',
      params: { lessonSlug: 'lesson-9' },
    })
  })

  it('plays the saved lesson through the shared player', async () => {
    useAuthStore().token = 'token'
    saveLast()
    mountCard()
    const player = usePlayerStore()
    const spy = vi.spyOn(player, 'playQueue').mockImplementation(() => {})

    await wrapper.find('button').trigger('click')

    expect(spy).toHaveBeenCalledWith([{
      slug: 'lesson-9',
      title: 'Lesson Nine',
      url: URL,
      speaker: 'Shaykh B',
      trackSlug: 'track-b',
      subjectSlug: 'subject-b',
    }], 0)
  })
})
