/** True when running inside an installed PWA window rather than a browser tab. */
export function isStandalonePwa(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false
  try {
    if (win.navigator?.standalone === true) return true
    if (win.matchMedia?.('(display-mode: standalone)')?.matches) return true
    return new URL(win.location.href).searchParams.get('source') === 'pwa'
  } catch {
    return false
  }
}

/** Installed-app landing: learning dashboard when signed in, otherwise login (returning to it). */
export function pwaStartTarget(path, loggedIn) {
  if (path !== '/') return null
  return loggedIn ? '/dashboard' : { name: 'login', query: { redirect: '/dashboard' } }
}
