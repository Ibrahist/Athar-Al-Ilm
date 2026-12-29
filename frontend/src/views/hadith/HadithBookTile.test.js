// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import en from '@/i18n/en.json'
import HadithBookTile from './HadithBookTile.vue'

const BOOK = { key: 'bukhari', name: 'Sahih al-Bukhari', arabic_name: 'صحيح البخاري' }

function mountTile(props = {}) {
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
  return mount(HadithBookTile, {
    props: { book: BOOK, step: 2, ...props },
    global: { plugins: [i18n] },
  })
}

describe('HadithBookTile', () => {
  it('shows the book cover lazily, contained, with the name as text under it', () => {
    const wrapper = mountTile()
    const img = wrapper.get('img')
    expect(img.attributes('src')).toBe('/covers/hadith/bukhari.jpg')
    expect(img.attributes('loading')).toBe('lazy')
    expect(img.classes()).toContain('object-contain')
    expect(wrapper.get('button').text()).toContain('Sahih al-Bukhari')
    expect(wrapper.get('button').attributes('type')).toBe('button')
  })

  it('marks the selected book for assistive tech and visually', () => {
    const wrapper = mountTile({ selected: true })
    expect(wrapper.get('button').attributes('aria-current')).toBe('true')
    expect(wrapper.get('span.ring-brand').exists()).toBe(true)
  })

  it('falls back to a branded cover with the name when the image fails', async () => {
    const wrapper = mountTile()
    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('[aria-hidden="true"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Sahih al-Bukhari')
  })

  it('emits the key when the tile is chosen', async () => {
    const wrapper = mountTile()
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['bukhari']])
  })
})
