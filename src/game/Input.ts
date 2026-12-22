import { clamp } from '../sim/Noise.ts'
import type { Hands } from '../sim/Skate.ts'

/** Seconds before a press counts as a hold, and pixels before it counts as a drag. Long enough that a slow tap is still a push. */
const HOLD = 0.35
const STILL = 10
/** Pixels for the deepest lean, and pulled down to slow down. */
const DEEP = 80
const PULL = 55
/** Seconds between pushes while the key is held. */
const AGAIN = 0.7
/** A flick upwards: this many pixels in this many seconds. */
const FLICK = 40
const QUICK = 0.15
/** Seconds that a swipe goes on carving after the finger has gone. */
const SWIPE = 0.45

/** One finger or the mouse, read as taps, holds, drags and flicks. Positions are in pixels and times in seconds. */
export class Gesture {
  carve = 0
  crouch = false
  brake = false
  private down?: { x: number; y: number; t: number; from: number; top: number; moved: boolean; flicked: boolean }
  private trail: { x: number; y: number; t: number }[] = []
  private linger = 0
  private act: (what: 'push' | 'hop') => void
  constructor(act: (what: 'push' | 'hop') => void) { this.act = act }

  press(x: number, y: number, t: number) { this.down = { x, y, t, from: x, top: y, moved: false, flicked: false }; this.trail = [{ x, y, t }]; this.linger = 0; this.carve = 0 }
  move(x: number, y: number, t: number) {
    const { down, trail } = this
    if (!down) return
    this.wait(t)
    if (Math.hypot(x - down.x, y - down.y) > STILL) down.moved = true
    while (trail.length && t - trail[0]!.t > QUICK) trail.shift()
    trail.push({ x, y, t })
    if (!down.flicked && trail.some(p => p.y - y > FLICK && p.y - y > Math.abs(x - p.x))) { down.flicked = true; this.act('hop') }
    // Another flick needs the finger to come back down or stop first.
    else if (down.flicked && trail.every(p => p.y - y < STILL)) down.flicked = false
    // Past the deepest lean, the middle comes along, so that turning back is felt at once.
    down.from = clamp(down.from, x - DEEP, x + DEEP)
    down.top = Math.max(down.top, y - PULL - 30)
    const off = x - down.from
    this.brake = y - down.top > PULL && y - down.top > Math.abs(off)
    this.carve = Math.abs(off) > STILL ? clamp(off / DEEP, -1, 1) : 0
  }
  release(t: number) {
    const { down } = this
    if (!down) return
    this.wait(t)
    if (!down.moved && t - down.t < HOLD) this.act('push')
    if (this.carve && t - down.t < 0.35 && !down.flicked) { this.linger = t + SWIPE; this.carve = Math.sign(this.carve) } else this.carve = 0
    this.down = undefined; this.crouch = this.brake = false
  }
  cancel() { this.down = undefined; this.carve = 0; this.crouch = this.brake = false; this.linger = 0 }
  /** Time passes, whether or not the finger moves. */
  wait(t: number) {
    const { down } = this
    if (down && !down.moved && t - down.t >= HOLD) this.crouch = true
    if (this.linger && t > this.linger) { this.linger = 0; this.carve = 0 }
  }
}

const LEFT = ['ArrowLeft', 'KeyA'], RIGHT = ['ArrowRight', 'KeyD'], AHEAD = ['ArrowUp', 'KeyW'], BACK = ['ArrowDown', 'KeyS']
export interface Actions { push(): void; hop(): void; photo(): void; pause(): void; mute(): void; /** Whether a press belongs to the skating, rather than to a button or a panel. */ rolling(): boolean }

export class Input {
  private gesture: Gesture
  private actions: Actions
  private keys = new Set<string>()
  /** When the last push was. */
  private pushed = 0
  private pointer?: number
  private controller = new AbortController()

  constructor(canvas: HTMLElement, actions: Actions) {
    this.actions = actions
    const { signal } = this.controller, gesture = this.gesture = new Gesture(what => actions[what]()), now = (e: Event) => e.timeStamp / 1000
    canvas.addEventListener('pointerdown', e => { if (!actions.rolling() || this.pointer !== undefined || e.button) return; this.pointer = e.pointerId; try { canvas.setPointerCapture(e.pointerId) } catch { /* It has already gone. */ } gesture.press(e.clientX, e.clientY, now(e)) }, { signal })
    canvas.addEventListener('pointermove', e => { if (e.pointerId === this.pointer) for (const p of e.getCoalescedEvents?.().concat(e) ?? [e]) gesture.move(p.clientX, p.clientY, now(p)) }, { signal })
    canvas.addEventListener('pointerup', e => { if (e.pointerId === this.pointer) { this.pointer = undefined; gesture.release(now(e)) } }, { signal })
    canvas.addEventListener('pointercancel', () => this.release(), { signal }); canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal })
    for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, e => e.preventDefault(), { signal, passive: false })
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return
      if (!e.repeat) { if (e.code === 'KeyF') actions.photo(); if (e.code === 'KeyP' || e.code === 'Escape') actions.pause(); if (e.code === 'KeyM') actions.mute() }
      // Space presses a button that has the focus.
      if (!actions.rolling() || (e.code === 'Space' && e.target instanceof HTMLElement && e.target.closest('button'))) return
      if ([...LEFT, ...RIGHT, ...AHEAD, ...BACK, 'Space'].includes(e.code)) e.preventDefault()
      if (e.repeat) return
      this.keys.add(e.code)
      if (e.code === 'Space') actions.hop()
      if (AHEAD.includes(e.code)) { this.pushed = now(e); actions.push() }
    }, { signal })
    addEventListener('keyup', e => { this.keys.delete(e.code) }, { signal })
    addEventListener('blur', () => this.release(), { signal })
  }
  /** What the hands are doing now. */
  read(): Hands {
    const t = performance.now() / 1000, held = (codes: string[]) => codes.some(c => this.keys.has(c)), { gesture } = this
    gesture.wait(t)
    if (held(AHEAD) && t - this.pushed > AGAIN) { this.pushed = t; this.actions.push() }
    const keys = Number(held(RIGHT)) - Number(held(LEFT))
    return { carve: keys || gesture.carve, crouch: this.keys.has('KeyC') || gesture.crouch, brake: held(BACK) || gesture.brake }
  }
  release() { this.keys.clear(); this.pointer = undefined; this.gesture.cancel() }
  dispose() { this.controller.abort() }
}
