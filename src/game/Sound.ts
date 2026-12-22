import { clamp, lerp, smooth } from '../sim/Noise.ts'
import type { Season } from '../sim/Shade.ts'
import type { Happening, Skate } from '../sim/Skate.ts'
import { Music } from './Music.ts'

const KEY = 'roll:muted'
const LOUD = 0.95
export function readMuted() { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export function saveMuted(muted: boolean) { try { localStorage.setItem(KEY, muted ? '1' : '0') } catch { /* Storage may be disabled. */ } }

export interface Rolling {
  speed: number; stride: number; striding: number; air: boolean
  /** 0 to 1: how hard they're leaning. */
  carve: number
  /** On frost, which is nearly silent. */
  slide: boolean
  glow: number; gold: number; sun: number
  /** On the boards of a bridge. */
  deck: boolean
}
interface Burst { level: number; long: number; from: number; to?: number; q?: number; after?: number; attack?: number; type?: BiquadFilterType; wet?: number; pan?: number }
const between = (a: number, b: number) => a + Math.random() * (b - a)

/** Wheels, park and music, all synthesised. There are no recordings to download. */
export class Sound {
  readonly ctx: BaseAudioContext
  readonly music: Music
  private master: GainNode
  /** Everything but the music, and a filter that softens it all while you're paused. */
  private world: GainNode
  private soft: BiquadFilterNode
  private room: ConvolverNode
  private pink: AudioBuffer
  private wheels: { filter: BiquadFilterNode; gain: GainNode }
  private rumble: { filter: BiquadFilterNode; gain: GainNode }
  private edge: { filter: BiquadFilterNode; gain: GainNode }
  private wind: { filter: BiquadFilterNode; gain: GainNode }
  private leaves: { filter: BiquadFilterNode; gain: GainNode }
  private now: Season = 'summer'
  private next = { bird: 0, insect: 0, far: 0 }
  private stride = 0
  private gone = 0
  private last = 0

  /** Create this inside the first press: iOS only lets sound start from a touch. */
  constructor(muted = false, ctx: BaseAudioContext = new AudioContext()) {
    this.ctx = ctx
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : LOUD
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 5
    this.soft = ctx.createBiquadFilter(); this.soft.type = 'lowpass'; this.soft.frequency.value = 19000; this.soft.Q.value = 0.3
    this.master.connect(this.soft).connect(limit).connect(ctx.destination)
    this.world = ctx.createGain(); this.world.gain.value = 0; this.world.gain.setTargetAtTime(1, ctx.currentTime, 0.4)
    // Nothing down there but boom.
    const thin = ctx.createBiquadFilter(); thin.type = 'highpass'; thin.frequency.value = 85; this.world.connect(thin).connect(this.master)
    this.pink = this.pinkNoise()
    this.room = ctx.createConvolver(); this.room.buffer = this.outdoors()
    const back = ctx.createGain(); back.gain.value = 0.55; this.room.connect(back).connect(this.master)
    this.wheels = this.layer('bandpass', 700, 0.6); this.rumble = this.layer('lowpass', 150, 0.7, 0.71); this.edge = this.layer('bandpass', 2600, 0.9, 1.21); this.wind = this.layer('lowpass', 420, 0.3, 0.57); this.leaves = this.layer('bandpass', 4200, 0.5, 0.89)
    this.music = new Music(ctx, this.master, this.room, this.pink)
    const t = ctx.currentTime; this.next = { bird: t + 1.5, insect: t + 0.8, far: t + 5 }; this.last = t
  }

  private layer(type: BiquadFilterType, frequency: number, q: number, rate = 1) {
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.pink; source.loop = true; source.playbackRate.value = rate
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0
    source.connect(filter).connect(gain).connect(this.world); source.start(0, Math.random() * 4)
    return { filter, gain }
  }
  /** Paul Kellet's pink noise filter. */
  private pinkNoise() {
    const { ctx } = this, buffer = ctx.createBuffer(1, ctx.sampleRate * 7, ctx.sampleRate), data = buffer.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
      b6 = w * 0.115926
    }
    // Blend the end into the start, so the loop has no click.
    const fade = Math.floor(ctx.sampleRate / 4)
    for (let i = 0; i < fade; i++) data[data.length - fade + i] = lerp(data[data.length - fade + i]!, data[i]!, i / fade)
    return buffer
  }
  /** A long, soft echo with no walls in it. */
  private outdoors() {
    const { ctx } = this, rate = ctx.sampleRate, buffer = ctx.createBuffer(2, Math.floor(rate * 2.4), rate)
    for (let side = 0; side < 2; side++) {
      const data = buffer.getChannelData(side)
      let dull = 0
      for (let i = 0; i < data.length; i++) { const t = i / rate; dull += ((Math.random() * 2 - 1) - dull) * (0.1 + 0.5 * Math.exp(-t * 2)); data[i] = dull * Math.exp(-t * 2.3) * Math.min(1, t / 0.03) * 0.34 }
    }
    return buffer
  }
  private burst({ level, long, from, to = from, q = 0.8, after = 0, attack = 0.008, type = 'bandpass', wet = 0, pan = 0 }: Burst) {
    const { ctx } = this, t = ctx.currentTime + after, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), side = ctx.createStereoPanner(), send = ctx.createGain()
    source.buffer = this.pink; filter.type = type; filter.Q.value = q; side.pan.value = pan; send.gain.value = wet
    filter.frequency.setValueAtTime(from, t); filter.frequency.exponentialRampToValueAtTime(to, t + long)
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level * 2.6, t + attack); gain.gain.exponentialRampToValueAtTime(0.0008, t + long)
    source.connect(filter).connect(gain).connect(side).connect(this.world); if (wet) side.connect(send).connect(this.room)
    source.onended = () => { for (const n of [source, filter, gain, side, send]) n.disconnect() }
    source.start(t, Math.random() * 6); source.stop(t + long + 0.02)
  }
  private tone(from: number, to: number, long: number, level: number, { after = 0, type = 'sine' as OscillatorType, wet = 0.3, pan = 0, attack = 0.006 } = {}) {
    const { ctx } = this, t = ctx.currentTime + after, osc = ctx.createOscillator(), gain = ctx.createGain(), side = ctx.createStereoPanner(), send = ctx.createGain()
    osc.type = type; osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + long); side.pan.value = pan; send.gain.value = wet
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + Math.min(attack, long * 0.4)); gain.gain.exponentialRampToValueAtTime(0.0006, t + long)
    osc.connect(gain).connect(side).connect(this.world); side.connect(send).connect(this.room)
    osc.onended = () => { for (const n of [osc, gain, side, send]) n.disconnect() }
    osc.start(t); osc.stop(t + long + 0.02)
  }
  /** Lots of tiny crackles. */
  private rustle(count: number, over: number, level: number, low = 1600, high = 6500) { for (let i = 0; i < count; i++) this.burst({ level: level * between(0.3, 1), long: between(0.015, 0.07), from: between(low, high), q: 1.4, after: Math.random() ** 1.5 * over, attack: 0.002, pan: between(-0.5, 0.5) }) }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : LOUD, this.ctx.currentTime, 0.05) }
  /** Stops the clock too, so nothing piles up while the tab is hidden. */
  setActive(active: boolean) { if (this.ctx instanceof AudioContext) void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {}) }
  /** Paused: the wheels stop and the music carries on, as if from the next room. */
  hush(quiet: number) { const t = this.ctx.currentTime; this.world.gain.setTargetAtTime(quiet ? 0 : 1, t, 0.12); this.soft.frequency.setTargetAtTime(quiet ? 750 : 19000, t, quiet ? 0.15 : 0.4) }
  season(season: Season) { this.now = season; this.music.season(season) }

  tap() { this.tone(720, 540, 0.07, 0.07, { type: 'triangle', wet: 0.15 }) }
  click() { this.burst({ level: 0.5, long: 0.03, from: 3400, q: 1.4, attack: 0.001 }); this.burst({ level: 0.4, long: 0.04, from: 2100, q: 1.4, attack: 0.001, after: 0.075 }) }
  /** Two pulls on the laces. */
  lace() { for (const [after, up] of [[0.8, 1], [1.35, 1.15]] as const) { this.burst({ level: 0.5, long: 0.26, from: 900 * up, to: 3000 * up, q: 2.2, after, attack: 0.09 }); this.rustle(4, 0.2, 0.1) } }

  happen(h: Happening, skate: Skate) {
    const go = clamp(skate.speed / 6, 0.3, 1.2)
    if (h.kind === 'push') this.shush(1)
    else if (h.kind === 'hop' || h.kind === 'spin') { this.burst({ level: 0.45, long: 0.12, from: 1500, to: 800, q: 0.9 }); this.burst({ level: 0.16, long: h.kind === 'spin' ? 0.6 : 0.35, from: 350, to: 1100, q: 0.7, attack: 0.15, after: 0.04 }) }
    else if (h.kind === 'land') { this.tone(130, 62, 0.13, 0.32, { wet: 0.1 }); this.burst({ level: 0.6, long: 0.09, from: 1300, to: 700, q: 0.8 }); this.burst({ level: 0.35, long: 0.07, from: 2300, q: 1.6, after: 0.035 }) }
    else if (h.kind === 'bump') {
      this.tone(180, 90, 0.14, 0.3, { type: 'triangle', wet: 0.1 }); this.burst({ level: 0.4, long: 0.2, from: 1100, to: 500 }); this.rustle(5, 0.35, 0.2, 700, 2200)
      // The laugh: a run of notes tumbling down, twice.
      for (const [k, start] of [0.62, 1.22].entries()) [0, -2, -4, -7, -9].forEach((n, i) => this.tone(740 * 2 ** ((n - k * 2) / 12) * 1.03, 740 * 2 ** ((n - k * 2) / 12), 0.15, 0.085 - k * 0.02, { after: start + i * 0.085 + i * i * 0.004, type: 'triangle', wet: 0.5 }))
    } else if (h.kind === 'golden') [0, 4, 7, 11, 14].forEach((n, i) => this.tone(587 * 2 ** (n / 12), 587 * 2 ** (n / 12), 1.6, 0.05, { after: i * 0.1, wet: 0.9 }))
    else if (h.kind === 'spot') {
      if (h.what === 'puddle') { this.burst({ level: 0.75 * go, long: 0.5, from: 2600, to: 700, q: 0.6, attack: 0.02, wet: 0.2 }); for (let i = 0; i < 12; i++) this.tone(between(700, 1900), between(1500, 3000), 0.05, between(0.015, 0.05), { after: between(0.05, 0.6), pan: between(-0.6, 0.6) }) }
      else if (h.what === 'leaves') { this.burst({ level: 0.7 * go, long: 0.7, from: 2300, to: 1200, q: 0.5, attack: 0.04 }); this.rustle(44, 0.9, 0.5) }
      else if (h.what === 'scatter') this.rustle(16, 0.6, 0.3)
      else if (h.what === 'daffodils') this.rustle(5, 0.4, 0.1)
      else if (h.what === 'sprinkler') { this.burst({ level: 0.4, long: 0.9, from: 5200, to: 3600, q: 0.5, attack: 0.25, wet: 0.2 }); for (let i = 0; i < 7; i++) this.tone(between(1300, 2600), between(1900, 3200), 0.04, 0.02, { after: between(0.1, 0.8), pan: between(-0.7, 0.7) }) }
      else if (h.what === 'frost') { this.burst({ level: 0.2, long: 1.5, from: 7000, to: 4500, q: 1.8, attack: 0.3, wet: 0.4 }); for (let i = 0; i < 6; i++) this.tone(between(2400, 4200), between(2400, 4200), 0.5, 0.012, { after: i * 0.13, wet: 0.9 }) }
      else if (h.what === 'frosted') this.rustle(8, 0.5, 0.1, 5000, 9000)
    }
  }
  /** The long push of a skate against the path. */
  private shush(strength: number, pan = 0) { this.burst({ level: 0.3 * strength, long: 0.42, from: 1300, to: 2700, q: 0.75, attack: 0.13, pan: pan * 0.25 }) }

  update(r: Rolling) {
    const t = this.ctx.currentTime, dt = clamp(t - this.last, 0, 0.1), k = r.air ? 0 : clamp(r.speed / 7.5, 0, 1.1), quiet = r.slide ? 0.12 : 1, set = (p: AudioParam, v: number, slow = 0.08) => p.setTargetAtTime(v, t, slow)
    this.last = t
    set(this.wheels.gain.gain, 0.72 * k ** 1.2 * quiet, r.air ? 0.02 : 0.07); set(this.wheels.filter.frequency, (r.deck ? 420 : 640) + 900 * k)
    set(this.rumble.gain.gain, (r.deck ? 0.8 : 0.22) * k * quiet, r.air ? 0.02 : 0.07); set(this.rumble.filter.frequency, 110 + 90 * k)
    set(this.edge.gain.gain, 0.5 * k * smooth(0.3, 1, r.carve) * quiet)
    set(this.wind.gain.gain, 0.03 + 0.1 * clamp(r.speed / 7.5, 0, 1) ** 2, 0.4)
    // The trees whisper overhead in the shade. Dry leaves are louder, and there are none in winter.
    set(this.leaves.gain.gain, { spring: 0.08, summer: 0.12, autumn: 0.2, winter: 0.015 }[this.now] * (0.35 + 0.65 * (1 - r.sun)) * (1 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.23)), 0.5)
    // One shush for each leg, from its own side.
    const step = Math.floor(r.stride * 2 + 0.16)
    if (step !== this.stride && r.striding > 0.35 && !r.air && r.speed > 1) this.shush(0.34 * r.striding * (0.7 + 0.5 * k), step % 2 ? 1 : -1)
    this.stride = step
    // The joints between the slabs, front wheels then back.
    if (!r.air && (this.gone += r.speed * dt) > (r.deck ? 0.55 : 3.2)) { this.gone = 0; const level = (r.deck ? 0.2 : 0.1) * quiet * k; for (const after of [0, 0.2 / Math.max(r.speed, 2)]) this.burst({ level, long: 0.022, from: r.deck ? 700 : 1500, q: 2.5, attack: 0.001, after }) }
    this.music.glow = r.glow; this.music.gold = r.gold
    this.park(t)
  }

  // The park, by season

  private park(t: number) {
    const { next, now } = this
    if (t > next.bird) { next.bird = t + { spring: between(1.2, 5), summer: between(5, 13), autumn: between(8, 18), winter: between(7, 16) }[now]; if (now === 'winter') this.robin(); else if (now === 'autumn') this.crow(); else this.songbird(now === 'spring' ? 1 : 0.55) }
    if (t > next.insect) { next.insect = t + between(0.5, 1.7); if (now === 'summer') this.cricket(); if (now === 'autumn' && Math.random() < 0.3) this.rustle(5, 0.8, 0.05) }
    if (t > next.far) { next.far = t + between(24, 50); if (now === 'summer') this.mower() }
  }
  private perch() { return { pan: between(-0.85, 0.85), wet: between(0.3, 0.9), k: between(0.35, 1) } }
  private songbird(level: number) {
    const { pan, wet, k } = this.perch(), pitch = between(0.86, 1.16), kind = Math.random(), sing = (from: number, to: number, long: number, l: number, after: number) => this.tone(from * pitch, to * pitch, long, l * k * level, { after, pan, wet, attack: 0.02 })
    if (kind < 0.35) { let f = 3300; for (let i = 0, at = 0; i < between(8, 18); i++) { f = clamp(f * between(0.86, 1.17), 2500, 5000); const long = between(0.04, 0.08); sing(f, f * between(0.8, 1.25), long, between(0.02, 0.04), at); at += long + between(0.015, 0.05) } }
    else if (kind < 0.7) for (let i = 0; i < 3; i++) sing(2700 - i * 250, 2500 - i * 330, 0.2, 0.035, i * 0.27)
    else { const n = Math.floor(between(2, 5)); for (let i = 0; i < n; i++) { sing(3900, 3300, 0.08, 0.035, i * 0.26); sing(2900, 3000, 0.1, 0.03, i * 0.26 + 0.11) } }
  }
  /** Thin, clear and in no hurry. */
  private robin() { const { pan, k } = this.perch(); let at = 0; for (let i = 0; i < between(4, 9); i++) { const f = between(2600, 4700), long = between(0.07, 0.28); this.tone(f, f * between(0.72, 1.3), long, 0.03 * k, { after: at, pan, wet: 0.9, attack: 0.02 }); at += long + between(0.03, 0.16) } }
  private crow() { const { pan, k } = this.perch(), n = Math.floor(between(2, 4)); for (let i = 0; i < n; i++) { this.burst({ level: 0.16 * k, long: 0.3, from: 1250, to: 900, q: 3.5, attack: 0.04, after: i * 0.48, wet: 0.9, pan }); this.tone(610, 480, 0.28, 0.02 * k, { after: i * 0.48, type: 'sawtooth', wet: 0.9, pan, attack: 0.04 }) } }
  private cricket() { const pan = between(-0.9, 0.9), f = between(4300, 4800), level = between(0.004, 0.011); for (let i = 0; i < 3; i++) this.tone(f, f * 0.99, 0.034, level, { after: i * 0.05, pan, wet: 0.2 }) }
  /** Somebody else is busy, a long way off. */
  private mower() {
    const { ctx } = this, t = ctx.currentTime, long = between(9, 15), osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner()
    osc.type = 'sawtooth'; osc.frequency.setValueAtTime(82, t); osc.frequency.linearRampToValueAtTime(88, t + long * 0.5); osc.frequency.linearRampToValueAtTime(80, t + long)
    filter.type = 'lowpass'; filter.frequency.value = 330; pan.pan.setValueAtTime(-0.7, t); pan.pan.linearRampToValueAtTime(0.6, t + long)
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(0.022, t + long * 0.4); gain.gain.linearRampToValueAtTime(0, t + long)
    osc.connect(filter).connect(gain).connect(pan).connect(this.world); osc.onended = () => { for (const n of [osc, filter, gain, pan]) n.disconnect() }
    osc.start(t); osc.stop(t + long)
  }
  dispose() { this.music.dispose(); if (this.ctx instanceof AudioContext) void this.ctx.close() }
}
