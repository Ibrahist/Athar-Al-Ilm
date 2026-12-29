// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createPinia, setActivePinia } from 'pinia'
import en from '@/i18n/en.json'
import { usePlayerStore } from '@/stores/player'
import MiniPlayer from './MiniPlayer.vue'

const ITEM = { slug: 'lesson-1', title: 'Lesson One', url: 'https://cdn.example.test/one.mp3', speaker: 'Shaykh A' }

let wrapper

function mountBar(props = {}) {
  wrapper = mount(MiniPlayer, {
    props,
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } }), createPinia()],
      stubs: {
        RouterLink: { name: 'RouterLinkStub', props: ['to'], template: '<a><slot /></a>' },
      },
    },
  })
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
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.restoreAllMocks()
})

describe('MiniPlayer', () => {
  it('mounts exactly one audio element and shows no bar until something plays', () => {
    mountBar()
    expect(wrapper.findAll('audio')).toHaveLength(1)
    expect(wrapper.find('[role="region"]').exists()).toBe(false)
  })

  it('shows the loaded item in a bar and plays it on the shared element', async () => {
    mountBar()
    const player = usePlayerStore()
    player.playQueue([ITEM], 0)
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[role="region"]').text()).toContain('Lesson One')
    expect(wrapper.find('audio').element.src).toBe(ITEM.url)
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
  })

  it('hides the bar on routes that ask for it, but keeps the audio element mounted', async () => {
    mountBar({ barHidden: true })
    const player = usePlayerStore()
    player.playQueue([ITEM], 0)
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[role="region"]').exists()).toBe(false)
    expect(wrapper.find('audio').exists()).toBe(true)
  })
})
