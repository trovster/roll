import { mulberry32, smooth } from '../sim/Noise.ts'
import type { Season } from '../sim/Shade.ts'

const BEAT = 60 / 76, BAR = BEAT * 4
/** Seconds of music written ahead of time. */
const AHEAD = 0.6
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** Four chords for each season, two bars each: a bass note, then the notes above it. Then the notes that sound well over all of them. */
const TUNES: Record<Season, { chords: [bass: number, ...notes: number[]][]; scale: number[] }> = {
  // G, bright and open.
  spring: { chords: [[43, 59, 62, 66, 69], [40, 59, 62, 66, 71], [48, 59, 64, 67, 71], [50, 57, 64, 66, 71]], scale: [74, 76, 78, 81, 83, 86, 88] },
  // D, slow and warm.
  summer: { chords: [[38, 57, 61, 64, 66], [47, 57, 62, 66, 73], [43, 59, 62, 66, 69], [45, 59, 62, 64, 71]], scale: [74, 76, 78, 81, 83, 86, 90] },
  // A minor, a little wistful.
  autumn: { chords: [[45, 60, 64, 67, 71], [41, 57, 60, 64, 67], [48, 59, 62, 64, 67], [43, 59, 62, 64, 69]], scale: [72, 74, 76, 79, 81, 84, 86] },
  // E flat, wide and still.
  winter: { chords: [[39, 58, 62, 65, 67], [48, 58, 62, 63, 67], [44, 60, 63, 67, 70], [46, 60, 63, 65, 72]], scale: [75, 77, 79, 82, 84, 87, 89] },
}

/** Slow, generative music in four layers. Chords always play. Electric piano and then bass join as the glow rises; golden light adds brushes and a sparkling line. */
export class Music {
  glow = 0
  gold = 0
  private ctx: BaseAudioContext
  private out: GainNode
  private layers: Record<'pad' | 'keys' | 'bass' | 'gold', GainNode>
  private room: AudioNode
  private noise: AudioBuffer
  private tune = TUNES.summer
  private next: number
  private step = 0
  private random = mulberry32(Math.floor(Math.random() * 1e9))
  private melody = 2
  private timer?: ReturnType<typeof setInterval>

  constructor(ctx: BaseAudioContext, to: AudioNode, room: AudioNode, noise: AudioBuffer) {
    this.ctx = ctx; this.room = room; this.noise = noise
    this.out = ctx.createGain(); this.out.gain.value = 0; this.out.gain.setTargetAtTime(1, ctx.currentTime, 2); this.out.connect(to)
    const layer = (level: number) => { const g = ctx.createGain(); g.gain.value = level; g.connect(this.out); return g }
    this.layers = { pad: layer(1), keys: layer(0), bass: layer(0), gold: layer(0) }
    this.next = ctx.currentTime + 0.3
    if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) this.timer = setInterval(() => this.write(ctx.currentTime + AHEAD), 120)
  }
  season(season: Season) { this.tune = TUNES[season] }
  /** Writes everything up to this moment, an eighth note at a time. */
  write(until: number) {
    const { ctx, layers } = this, t = ctx.currentTime
    // After a pause or a sleep, carry on from now rather than catching up.
    if (this.next < t) this.next = t + 0.05
    layers.keys.gain.setTargetAtTime(smooth(0.22, 0.6, this.glow), t, 1.4); layers.bass.gain.setTargetAtTime(smooth(0.48, 0.85, this.glow), t, 1.4); layers.gold.gain.setTargetAtTime(this.gold, t, 0.9)
    while (this.next < until) { this.eighth(this.step, this.next); this.step++; this.next += BEAT / 2 }
  }
  private eighth(step: number, t: number) {
    const { random, tune } = this, bar = Math.floor(step / 8), chord = tune.chords[Math.floor(bar / 2) % 4]!, [bass, ...notes] = chord, beat = step % 8, first = bar % 2 === 0
    // Eighths swing a little, and nothing is exactly on time.
    t += (beat % 2 ? BEAT * 0.07 : 0) + random() * 0.012
    if (first && beat === 0) for (const [i, n] of notes.entries()) this.pad(n, t + i * 0.09, BAR * 2)
    // Electric piano: the chord, spread out, then a few notes wandering about in it.
    if (first && beat === 0) notes.forEach((n, i) => this.key(n, t + i * 0.028, 0.5 - i * 0.05, 3.2))
    else if (random() < (beat % 2 ? 0.26 : 0.34)) { const n = notes[Math.floor(random() * notes.length)]!; this.key(n + (random() < 0.35 ? 12 : 0), t, 0.2 + random() * 0.2, 2) }
    if (beat === 0) this.low(first ? bass : bass + (random() < 0.4 ? 7 : 0), t, BEAT * 1.7)
    else if (beat === 5 && random() < 0.6) this.low(bass, t, BEAT * 0.8, 0.6)
    else if (beat === 7 && !first) this.low(tune.chords[(Math.floor(bar / 2) + 1) % 4]![0] - 2, t, BEAT * 0.4, 0.45)
    if (this.gold < 0.02) return
    if (beat === 2 || beat === 6) this.brush(t, 0.26, 0.085); else this.brush(t, 0.07, beat % 2 ? 0.03 : 0.018)
    if (beat === 0 || beat === 5) this.thump(t, beat ? 0.12 : 0.2)
    if (random() < (beat % 2 ? 0.42 : 0.62)) {
      this.melody = Math.max(0, Math.min(tune.scale.length - 1, this.melody + Math.round((random() - 0.5) * 3.4)))
      this.bell(tune.scale[this.melody]!, t, 0.06 + random() * 0.04)
    }
  }

  private voice(to: AudioNode, wet = 0) {
    const g = this.ctx.createGain(); g.gain.value = 0; g.connect(to)
    let send: GainNode | undefined
    if (wet) { send = this.ctx.createGain(); send.gain.value = wet; g.connect(send).connect(this.room) }
    return { g, stop: () => { g.disconnect(); send?.disconnect() } }
  }
  private osc(type: OscillatorType, f: number, to: AudioNode, t: number, end: number, detune = 0, done?: () => void) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(to); o.start(t); o.stop(end)
    o.onended = () => { o.disconnect(); done?.() }
    return o
  }
  private pad(note: number, t: number, long: number) {
    const { ctx } = this, { g, stop } = this.voice(this.layers.pad, 0.5), filter = ctx.createBiquadFilter(), end = t + long + 2.6
    filter.type = 'lowpass'; filter.frequency.setValueAtTime(380, t); filter.frequency.linearRampToValueAtTime(1050 + this.gold * 900, t + long * 0.5); filter.frequency.linearRampToValueAtTime(420, end); filter.connect(g)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.032, t + 1.7); g.gain.setValueAtTime(0.032, t + long - 0.6); g.gain.linearRampToValueAtTime(0, end)
    this.osc('sawtooth', hz(note), filter, t, end, -6); this.osc('triangle', hz(note), filter, t, end, 5, () => { stop(); filter.disconnect() })
  }
  private key(note: number, t: number, level: number, long: number) {
    const { ctx } = this, { g, stop } = this.voice(this.layers.keys, 0.4), f = hz(note), tine = ctx.createGain(), end = t + long
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level * 0.15, t + 0.007); g.gain.exponentialRampToValueAtTime(level * 0.05, t + long * 0.35); g.gain.exponentialRampToValueAtTime(0.0004, end)
    // A little of the metal bar's ring at the start of each note.
    tine.gain.setValueAtTime(f * 1.5 * level, t); tine.gain.exponentialRampToValueAtTime(1, t + 0.5)
    const body = this.osc('sine', f, g, t, end, 3, () => { stop(); tine.disconnect() }); tine.connect(body.frequency)
    this.osc('sine', f * 2, tine, t, end)
  }
  private low(note: number, t: number, long: number, level = 1) {
    const { g, stop } = this.voice(this.layers.bass), end = t + long + 0.25
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.17 * level, t + 0.03); g.gain.exponentialRampToValueAtTime(0.07 * level, t + long); g.gain.linearRampToValueAtTime(0, end)
    this.osc('sine', hz(note), g, t, end); const top = this.ctx.createGain(); top.gain.value = 0.2; top.connect(g); this.osc('triangle', hz(note + 12), top, t, end, 0, () => { stop(); top.disconnect() })
  }
  private bell(note: number, t: number, level: number) {
    const { g, stop } = this.voice(this.layers.gold, 0.9), end = t + 1.9
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0003, end)
    const high = this.ctx.createGain(); high.gain.setValueAtTime(0.3, t); high.gain.exponentialRampToValueAtTime(0.002, t + 0.45); high.connect(g)
    this.osc('sine', hz(note), g, t, end); this.osc('sine', hz(note) * 3.01, high, t, end, 0, () => { stop(); high.disconnect() })
  }
  private brush(t: number, long: number, level: number) {
    const { ctx } = this, { g, stop } = this.voice(this.layers.gold, 0.15), source = ctx.createBufferSource(), filter = ctx.createBiquadFilter()
    source.buffer = this.noise; filter.type = 'highpass'; filter.frequency.value = 3400; source.connect(filter).connect(g)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level * 1.6, t + long * 0.25); g.gain.exponentialRampToValueAtTime(0.0004, t + long)
    source.onended = () => { source.disconnect(); filter.disconnect(); stop() }
    source.start(t, this.random() * 3); source.stop(t + long + 0.02)
  }
  private thump(t: number, level: number) {
    const { g, stop } = this.voice(this.layers.gold), o = this.osc('sine', 92, g, t, t + 0.3, 0, stop)
    o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.12)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0006, t + 0.28)
  }
  dispose() { clearInterval(this.timer) }
}
