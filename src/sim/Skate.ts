import { clamp, lerp, smooth } from './Noise.ts'
import { WIDTH } from './Park.ts'
import type { Bump, Lane, Park, Spot, Where } from './Park.ts'
import type { Light, Season } from './Shade.ts'

export const STEP = 1 / 60
export const CRUISE = 5
export const TOP = 7.5
/** Below this, a coasting skater stands up and strides again. */
const IDLE = 3.5
/** How far either side of the middle you can carve, and how fast. */
export const SIDE = WIDTH / 2 - 0.55
const CARVE = 2.2
const GRAVITY = 9.81
/** Golden light starts when the glow is full, and lasts until it drops below this. */
const OFF = 0.6
/** Seconds without a touch before the skater drifts back to the middle. */
const HANDS_OFF = 3
/** Seconds before a junction when the skater looks the way they'll go. */
const LOOK = 3
/** Metres that a patch of frost slides you. */
const SLIDE = 8

export interface Hands { /** -1 left to 1 right. */ carve: number; crouch: boolean }
export type SpotKind = 'puddle' | 'daffodils' | 'cool' | 'sprinkler' | 'leaves' | 'scatter' | 'frost' | 'frosted'
/** What each season puts under the trees and on the lawns. */
export const SPOTS: Record<Season, Record<Spot['under'], SpotKind>> = {
  spring: { trees: 'puddle', lawn: 'daffodils' }, summer: { trees: 'cool', lawn: 'sprinkler' },
  autumn: { trees: 'leaves', lawn: 'scatter' }, winter: { trees: 'frost', lawn: 'frosted' },
}
export type Happening = { kind: 'push' | 'hop' | 'spin' | 'land' | 'bump' | 'golden' | 'faded' } | { kind: 'spot'; spot: Spot; what: SpotKind }

/** The skater: along the path by themselves, and across it by carving. */
export class Skate {
  readonly park: Park
  light: Light
  lane: Lane
  /** Metres along the lane, and across it: positive is right. */
  s: number
  across = 0
  speed = 0
  /** Sideways speed, which is also how far they lean. */
  drift = 0
  /** How deep in a crouch: 0 to 1. */
  crouch = 0
  /** Height above the path, and turns made in this hop. */
  air = 0
  rise = 0
  spin = 0
  spinning = false
  /** Counts strides: each whole number is one push with each leg. */
  stride = 0
  /** How much of the movement is striding rather than coasting. */
  striding = 1
  /** Seconds since a push, and since a bump. */
  pushed = 99
  bumped = 99
  /** Metres of slide left. */
  slide = 0
  glow = 0.5
  golden = false
  sun = 1
  /** Metres skated, and the total that unlocks things, where golden metres count twice. */
  distance = 0
  total = 0
  time = 0
  /** -1 or 1 when a junction is coming: the way they'll go. */
  way: -1 | 0 | 1 = 0
  /** Which junctions have been skated through, and when each path was last skated. */
  readonly seen = new Map<number, number>()
  happened: Happening[] = []
  private idle = 99
  private hopping?: { from: number }
  private hit?: Bump
  private touched?: Spot

  constructor(park: Park, light: Light, at?: { lane: number; s: number }) {
    this.park = park; this.light = light
    this.lane = park.lanes[at?.lane ?? park.data.start * 2]!; this.s = at?.s ?? 14
    this.seen.set(this.lane.path, 0)
  }

  push() {
    this.idle = 0
    if (this.air > 0) return
    this.speed = Math.min(Math.max(TOP, this.speed), this.speed + 0.8)
    this.pushed = 0
    this.happened.push({ kind: 'push' })
  }
  hop() {
    this.idle = 0
    if (this.air > 0 || this.hopping) return
    this.hopping = { from: this.crouch }
  }

  /** Metres per second squared from the slope underfoot. */
  private downhill() {
    const { x, z, heading } = this.where(), d = 1.5, sx = Math.sin(heading), sz = Math.cos(heading)
    return -GRAVITY * (this.park.height(x + sx * d, z + sz * d) - this.park.height(x - sx * d, z - sz * d)) / (2 * d)
  }

  step(hands: Hands, dt = STEP) {
    this.time += dt
    const steady = hands.carve === 0 && !hands.crouch
    this.idle = steady ? this.idle + dt : 0
    this.pushed += dt; this.bumped += dt

    // Up and down.
    const grounded = this.air === 0
    if (this.hopping && grounded) {
      this.spinning = this.hopping.from > 0.5
      this.rise = Math.sqrt(2 * GRAVITY * (this.spinning ? 0.55 : 0.35)); this.air = 1e-6; this.spin = 0; this.hopping = undefined
      this.happened.push({ kind: this.spinning ? 'spin' : 'hop' })
    }
    if (this.air > 0) {
      const whole = this.flight
      this.rise -= GRAVITY * dt; this.air += this.rise * dt
      if (this.spinning) this.spin = smooth(0, 1, (whole - this.rise / GRAVITY) / (2 * whole))
      if (this.air <= 0) { this.air = this.rise = this.spin = 0; this.spinning = false; this.happened.push({ kind: 'land' }) }
    }
    this.crouch += ((hands.crouch && this.air === 0 ? 1 : 0) - this.crouch) * (1 - Math.exp(-dt * 9))

    // Along. Crouching coasts; otherwise they stride to keep up a cruise, and ease back to it from anything faster.
    const low = this.crouch > 0.5, coasting = (low && this.speed > IDLE) || this.air > 0 || this.slide > 0
    const slope = this.air > 0 ? 0 : this.downhill()
    if (this.slide > 0) this.speed += slope * 0.5 * dt
    else if (coasting) this.speed += (slope - 0.08) * dt
    else this.speed += ((CRUISE - this.speed) * (this.speed < CRUISE ? 0.9 : 0.16) + slope * 0.45) * dt
    this.speed = clamp(this.speed, 0, TOP + 0.4)
    // They stop pushing when it's already quick, while carving hard, and in the air.
    const effort = coasting || low ? 0 : smooth(0.95, 0.35, Math.abs(this.drift) / CARVE) * (this.pushed < 0.9 ? 1 : smooth(TOP, CRUISE + 0.4, this.speed) * (0.55 + 0.45 * smooth(-0.35, 0.35, Math.sin(this.time * 0.43)) || 1))
    this.striding += (effort - this.striding) * (1 - Math.exp(-dt * 5))
    if (this.air === 0) this.stride += dt * lerp(0.42, 0.62, smooth(2, TOP, this.speed)) * lerp(0.35, 1, this.striding)

    // Across. Letting go drifts back to a lazy weave down the middle, round anything in the way.
    let want = hands.carve * CARVE
    if (this.idle > HANDS_OFF) want = clamp((this.home() - this.across) * 1.1, -0.75, 0.75)
    const room = want > 0 ? SIDE - this.across : this.across + SIDE
    want *= smooth(0, 0.75, room)
    const grip = (this.slide > 0 ? 3.2 : 6.5) * (this.air > 0 ? 0.15 : 1)
    this.drift += (want - this.drift) * (1 - Math.exp(-dt * grip))
    this.across = clamp(this.across + this.drift * dt * clamp(this.speed / 3, 0, 1), -SIDE - 0.1, SIDE + 0.1)

    this.travel(this.speed * dt)
    this.touch()
    this.feel(dt)
  }
  /** Half the length of this hop, in seconds. */
  private get flight() { return Math.sqrt(2 * (this.spinning ? 0.55 : 0.35) / GRAVITY) }

  /** Where to drift to with no hands: weaving, and clear of any bump ahead. */
  private home() {
    const weave = 0.65 * Math.sin(this.time * 0.55), { path, length } = this.lane
    if (path < 0) return this.across
    for (const b of this.park.bumps) if (b.path === path) {
      const ahead = this.along(b), side = this.side(b)
      if (ahead > this.s - 1 && ahead < this.s + 13 && ahead < length) { const gap = b.r + 1; return Math.abs(weave - side) < gap ? side + (side > 0 ? -gap : gap) : weave }
    }
    return weave
  }
  /** Everything beside a path is measured one way along it. These turn that round if you're going the other way. */
  private get back() { return this.lane.id % 2 === 1 }
  private along(p: { x: number; z: number; path: number } & { s?: number }) {
    // Worked out once for each thing, then kept.
    if (p.s === undefined) {
      const { points: q } = this.park.lanes[p.path * 2]!, { length } = this.park.lanes[p.path * 2]!
      let best = 0, d = 1e9
      for (let i = 0; i < q.length; i += 2) { const e = Math.hypot(q[i]! - p.x, q[i + 1]! - p.z); if (e < d) { d = e; best = i } }
      p.s = best / (q.length - 2) * length
    }
    return this.back ? this.lane.length - p.s : p.s
  }
  private side(p: { across: number }) { return this.back ? -p.across : p.across }

  private travel(step: number) {
    this.s += step; this.distance += step; this.total += step * (this.golden ? 2 : 1)
    if (this.lane.path >= 0) {
      const left = this.lane.length - this.s
      this.way = left < Math.max(12, this.speed * LOOK) ? this.choose() : 0
      if (left <= 0) { const way = this.choose(); this.s -= this.lane.length; this.lane = this.lane.next[way < 0 ? 0 : 1]! }
    } else if (this.s >= this.lane.length) {
      this.s -= this.lane.length; this.lane = this.lane.next[0]!; this.way = 0
      this.seen.set(this.lane.path, this.time)
    }
  }
  /** The side you're on is the way you go. In the middle, or if you let go a while ago, it's the path you've seen least recently. */
  private choose(): -1 | 1 {
    if (this.idle < HANDS_OFF * 2 && Math.abs(this.across) > 0.35) return this.across < 0 ? -1 : 1
    const [l, r] = this.lane.next.map(n => this.seen.get(n.next[0]!.path) ?? -1) as [number, number]
    return l === r ? (this.across < 0 ? -1 : 1) : l < r ? -1 : 1
  }

  private touch() {
    const { path } = this.lane
    if (path < 0) return
    if (this.air < 0.2) for (const b of this.park.bumps) if (b.path === path && b !== this.hit) {
      const ahead = this.along(b) - this.s, off = this.across - this.side(b)
      if (Math.abs(ahead) < b.r + 0.25 && Math.abs(off) < b.r + 0.28) {
        this.hit = b; this.bumped = 0; this.speed *= 0.65
        this.drift = (off < 0 ? -1 : 1) * 1.6
        this.happened.push({ kind: 'bump' })
      }
    }
    if (this.hit && (this.hit.path !== path || Math.abs(this.along(this.hit) - this.s) > 3)) this.hit = undefined
    if (this.air === 0) for (const spot of this.park.spots) if (spot.path === path && spot !== this.touched) {
      const what = SPOTS[this.light.season][spot.under], wide = what === 'sprinkler' ? 9 : what === 'frost' ? 1.5 : 1.15
      if (Math.abs(this.along(spot) - this.s) < 0.7 && Math.abs(this.across - this.side(spot)) < wide) {
        this.touched = spot
        if (what === 'frost') this.slide = SLIDE
        this.happened.push({ kind: 'spot', spot, what })
      }
    }
    if (this.touched && (this.touched.path !== path || Math.abs(this.along(this.touched) - this.s) > 3)) this.touched = undefined
  }

  private feel(dt: number) {
    const { x, z } = this.where()
    this.slide = Math.max(0, this.slide - this.speed * dt)
    this.sun = this.light.at(x, z)
    this.glow = clamp(this.glow + dt * (this.sun * this.light.fill - (1 - this.sun) * this.light.cool), 0, 1)
    if (!this.golden && this.glow >= 1) { this.golden = true; this.happened.push({ kind: 'golden' }) }
    else if (this.golden && this.glow < OFF) { this.golden = false; this.happened.push({ kind: 'faded' }) }
  }

  /** Where they are, `ahead` metres further on. It carries on through a junction the way they'll go. */
  where(ahead = 0, across = this.across): Where {
    let lane = this.lane, s = this.s + ahead
    for (let i = 0; i < 3 && s > lane.length; i++) { s -= lane.length; lane = lane.path < 0 ? lane.next[0]! : lane.next[(this.way || this.choose()) < 0 ? 0 : 1]! }
    const { x, z, heading } = this.park.at(lane, s)
    return { x: x - Math.cos(heading) * across, z: z + Math.sin(heading) * across, heading }
  }
}
