// Stable, readable cover colours. The same seed always gets the same hue.
// Blue (200-250) is left out to match the brand rules.
const BLUE_START = 200
const BLUE_WIDTH = 50

function hash(seed) {
  let h = 2166136261
  for (const ch of String(seed || 'athar')) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
  return h >>> 0
}

/** `step` separates siblings (lessons in a subject, subjects in a course). */
export function coverHue(seed, step = 0) {
  const raw = (hash(seed) + step * 47) % (360 - BLUE_WIDTH)
  return raw < BLUE_START ? raw : raw + BLUE_WIDTH
}

// Lightness 26% keeps white text above 4.5:1 at every hue.
export const coverColor = (seed, step = 0) => `hsl(${coverHue(seed, step)} 48% 26%)`
