import { describe, it, expect } from 'vitest'
import { serializeJsonLd } from './useSeo.js'

describe('serializeJsonLd', () => {
  it('keeps "<" out of the script body so a string cannot close the tag', () => {
    const out = serializeJsonLd({ name: '</script><script>alert(1)</script>' })

    expect(out).not.toContain('<')
    expect(JSON.parse(out)).toEqual({ name: '</script><script>alert(1)</script>' })
  })
})
