import './style.css'
import { Game } from './game/Game.ts'
import { PARK_IDS } from './sim/Parks.ts'
import { SEASON_IDS } from './sim/Shade.ts'
import { HELMET_IDS } from './skater/Helmets.ts'
import { OUTFIT_IDS } from './skater/Outfits.ts'

declare global {
  interface Window {
    /** Draws the lace on the loading screen, 0 to 1. Both are in index.html. */
    loaded(part: number): void
    failed(text: string): void
  }
}

// iOS home-screen apps under the translucent status bar can lay out one status bar short of the screen, leaving a strip at the
// bottom, and report it inconsistently. A full-screen app is the size of the screen, so when the window is full width, size the
// game from the screen (--app-h) instead of the viewport.
if ((navigator as Navigator & { standalone?: boolean }).standalone) {
  const root = document.documentElement
  root.classList.add('standalone')
  const fit = () => {
    const short = Math.min(screen.width, screen.height), long = Math.max(screen.width, screen.height), w = root.clientWidth
    root.style.setProperty('--app-h', w === short ? `${long}px` : w === long ? `${short}px` : '100%')
  }
  new ResizeObserver(fit).observe(root)
  addEventListener('load', fit)
}

// ?season=, ?park=, ?helmet= and ?outfit= choose for you, ?at=pond|tunnel|woods|bandstand skips the wardrobe, ?glow=1 is always golden,
// ?touch shows the touch wording and ?stats the numbers.
const params = new URLSearchParams(location.search), app = document.getElementById('app')!
const pick = <T extends string>(key: string, from: readonly T[]) => from.find(id => id === params.get(key))
try {
  const game = new Game(app, { season: pick('season', SEASON_IDS), park: pick('park', PARK_IDS), outfit: pick('outfit', OUTFIT_IDS), helmetStyle: pick('helmet', HELMET_IDS), at: params.get('at') ?? undefined, golden: params.get('glow') === '1', stats: params.has('stats') })
  if (import.meta.env.DEV) Object.assign(window, { game })
  if (import.meta.hot) import.meta.hot.dispose(() => game.dispose())
} catch (error) {
  app.dataset.state = 'failed'
  window.failed('Roll needs WebGL. Turn on graphics acceleration and reload to lace up.')
  console.error(error)
}

// Offline: sw.js (emitted by the build) precaches the whole game. Needs https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
