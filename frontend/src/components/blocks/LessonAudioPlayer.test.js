// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import en from '@/i18n/en.json'
import LessonAudioPlayer from './LessonAudioPlayer.vue'

const props = {
  url: 'https://cdn.example.test/lecture-1.mp3',
  speaker: 'Shaykh A',
  caption: 'Lecture one',
  lessonSlug: 'lesson-1',
  lessonTitle: 'Lesson one',
}

let session
let wrapper

function mountPlayer() {
  wrapper = mount(LessonAudioPlayer, {
    props,
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  })
  return wrapper
}

function handler(action) {
  const call = session.setActionHandler.mock.calls.filter(([name]) => name === action).at(-1)
  return call?.[1]
}

beforeEach(() => {
  session = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: vi.fn(),
  }
  Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true })
  globalThis.MediaMetadata = class {
    constructor(init) { Object.assign(this, init) }
  }
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  delete navigator.mediaSession
  delete globalThis.MediaMetadata
})

describe('LessonAudioPlayer Media Session', () => {
  it('publishes lecture metadata and registers transport handlers when playback starts', async () => {
    mountPlayer()
    await wrapper.find('audio').trigger('play')

    expect(session.metadata).toMatchObject({
      title: 'Lecture one',
      artist: 'Shaykh A',
      album: 'Lesson one',
    })
    expect(session.playbackState).toBe('playing')
    for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto']) {
      expect(handler(action)).toBeTypeOf('function')
    }
  })

  it('pauses and reports the paused state from the pause handler', async () => {
    mountPlayer()
    const audio = wrapper.find('audio').element
    const pause = vi.spyOn(audio, 'pause').mockImplementation(() => {})
    await wrapper.find('audio').trigger('play')

    handler('pause')()

    expect(pause).toHaveBeenCalled()
    await wrapper.find('audio').trigger('pause')
    expect(session.playbackState).toBe('paused')
  })

  it('seeks to the requested time, clamped to the lecture length', async () => {
    mountPlayer()
    const audio = wrapper.find('audio').element
    Object.defineProperty(audio, 'duration', { value: 100, configurable: true })
    await wrapper.find('audio').trigger('loadedmetadata')
    await wrapper.find('audio').trigger('play')

    handler('seekto')({ seekTime: 30 })
    expect(audio.currentTime).toBe(30)

    handler('seekto')({ seekTime: 500 })
    expect(audio.currentTime).toBe(100)
  })

  it('clears the handlers and metadata on unmount', async () => {
    mountPlayer()
    await wrapper.find('audio').trigger('play')
    wrapper.unmount()
    wrapper = null

    expect(session.setActionHandler).toHaveBeenCalledWith('play', null)
    expect(session.setActionHandler).toHaveBeenCalledWith('seekto', null)
    expect(session.metadata).toBeNull()
  })
})

describe('LessonAudioPlayer touch target', () => {
  it('gives the seek slider a 44px tall hit area', () => {
    mountPlayer()
    const slider = wrapper.find('input[type="range"]')

    expect(slider.classes()).toContain('h-11')
    expect(slider.attributes('aria-label')).toBe('Lecture position')
  })
})
