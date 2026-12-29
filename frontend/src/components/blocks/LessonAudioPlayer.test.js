// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createPinia, setActivePinia } from 'pinia'
import en from '@/i18n/en.json'
import { usePlayerStore } from '@/stores/player'
import LessonAudioPlayer from './LessonAudioPlayer.vue'

const props = {
  url: 'https://cdn.example.test/lecture-1.mp3',
  speaker: 'Shaykh A',
  caption: 'Lecture one',
  lessonSlug: 'lesson-1',
  lessonTitle: 'Lesson one',
  trackSlug: 'track-a',
}

let wrapper
let player

function mountPlayer(extra = {}) {
  wrapper = mount(LessonAudioPlayer, {
    props: { ...props, ...extra },
    global: {
      plugins: [
        createPinia(),
        createI18n({ legacy: false, locale: 'en', messages: { en } }),
      ],
    },
  })
  player = usePlayerStore()
  return wrapper
}

beforeEach(() => {
  globalThis.localStorage = {
    data: new Map(),
    getItem(key) { return this.data.has(key) ? this.data.get(key) : null },
    setItem(key, value) { this.data.set(key, String(value)) },
    removeItem(key) { this.data.delete(key) },
  }
  setActivePinia(createPinia())
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('LessonAudioPlayer', () => {
  it('owns no audio element; the shared player plays the sound', () => {
    mountPlayer()
    expect(wrapper.find('audio').exists()).toBe(false)
  })

  it('starts this lesson on the shared player when it is not the current item', async () => {
    mountPlayer()
    const spy = vi.spyOn(player, 'playQueue').mockImplementation(() => {})

    await wrapper.find('button').trigger('click')

    expect(spy).toHaveBeenCalledWith([{
      slug: 'lesson-1',
      title: 'Lesson one',
      url: props.url,
      speaker: 'Shaykh A',
      trackSlug: 'track-a',
    }], 0)
  })

  it('toggles the shared player when this lecture is already loaded', async () => {
    mountPlayer()
    player.queue = [{ slug: 'lesson-1', title: 'Lesson one', url: props.url }]
    player.index = 0
    player.playing = true
    const toggle = vi.spyOn(player, 'toggle').mockImplementation(() => {})
    await wrapper.vm.$nextTick()

    expect(wrapper.find('button').attributes('aria-label')).toBe('Pause lecture')
    await wrapper.find('button').trigger('click')
    expect(toggle).toHaveBeenCalled()
  })

  it('ignores the shared player while another lecture is loaded', () => {
    mountPlayer()
    player.queue = [{ slug: 'other', title: 'Other', url: 'https://cdn.example.test/other.mp3' }]
    player.index = 0
    player.playing = true

    expect(wrapper.find('button').attributes('aria-label')).toBe('Play lecture')
    expect(wrapper.find('input[type="range"]').attributes('disabled')).toBeDefined()
  })

  it('gives the seek slider a 44px tall hit area', () => {
    mountPlayer()
    const slider = wrapper.find('input[type="range"]')

    expect(slider.classes()).toContain('h-11')
    expect(slider.attributes('aria-label')).toBe('Lecture position')
  })

  it('cycles the shared playback speed', async () => {
    mountPlayer()
    const before = player.speed
    await wrapper.findAll('button')[1].trigger('click')

    expect(player.speed).not.toBe(before)
  })
})
