import { AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, OneFactor, OneMinusSrcAlphaFactor, Points, Quaternion, ShaderMaterial, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { clamp, lerp, mulberry32, smooth } from '../sim/Noise.ts'
import type { Park } from '../sim/Park.ts'
import type { Season } from '../sim/Shade.ts'
import { SPOTS } from '../sim/Skate.ts'
import type { Happening, Skate } from '../sim/Skate.ts'
import { UNIFORMS, treat } from './Daylight.ts'
import type { ParkView } from './ParkView.ts'
import { flower } from './Props.ts'
import type { Palette } from './Seasons.ts'

export const TRAIL_IDS = ['none', 'petals', 'rainbow'] as const
export type TrailId = typeof TRAIL_IDS[number]

const { PI, cos, floor, hypot, max, min, sin } = Math, TAU = PI * 2
const m = new Matrix4(), q = new Quaternion(), e = new Euler(), v = new Vector3(), s = new Vector3(), c = new Color(), NONE = new Matrix4().makeScale(0, 0, 0)
const random = mulberry32(8), between = (a: number, b: number) => a + random() * (b - a)

/** Soft dots: drops, sparkles, breath and pollen. */
const DOTS = 640
class Dots {
  readonly points: Points<BufferGeometry, ShaderMaterial>
  private at = new Float32Array(DOTS * 3)
  private tint = new Float32Array(DOTS * 4)
  private size = new Float32Array(DOTS)
  private go = new Float32Array(DOTS * 3)
  private life = new Float32Array(DOTS)
  private long = new Float32Array(DOTS).fill(1)
  private look = Array.from({ length: DOTS }, () => ({ fall: 0, drag: 0, grow: 0, size: 0, alpha: 0, glow: 0, floor: -99 }))
  private next = 0
  constructor() {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(this.at, 3).setUsage(DynamicDrawUsage)); g.setAttribute('tint', new BufferAttribute(this.tint, 4).setUsage(DynamicDrawUsage)); g.setAttribute('size', new BufferAttribute(this.size, 1).setUsage(DynamicDrawUsage))
    // Glowing dots leave the alpha at 0, which adds them to what's behind. The rest cover it.
    this.points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, uniforms: { scale: { value: 1 } },
      vertexShader: 'attribute vec4 tint; attribute float size; uniform float scale; varying vec4 t; void main() { t = tint; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; t.a *= smoothstep(.8, 1.8, -p.z); gl_PointSize = min(size * scale / -p.z, 120.); }',
      fragmentShader: 'varying vec4 t; void main() { float a = smoothstep(.5, .12, length(gl_PointCoord - .5)) * abs(t.a); gl_FragColor = linearToOutputTexel(vec4(t.rgb, 1.)); gl_FragColor = vec4(gl_FragColor.rgb * a, t.a > 0. ? a : 0.); }',
    }))
    this.points.frustumCulled = false; this.points.renderOrder = 5
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, colour: string, { size = 0.03, life = 0.8, fall = 9.8, drag = 0, grow = 0, alpha = 0.9, glow = false, floor = -99 } = {}) {
    const i = this.next = (this.next + 1) % DOTS
    this.at.set([x, y, z], i * 3); this.go.set([vx, vy, vz], i * 3); this.life[i] = this.long[i] = life; c.set(colour); this.tint.set([c.r, c.g, c.b, 0], i * 4)
    Object.assign(this.look[i]!, { fall, drag, grow, size, alpha, glow: glow ? -1 : 1, floor })
  }
  update(dt: number) {
    const { at, go, life, long, tint, size } = this, g = this.points.geometry
    for (let i = 0; i < DOTS; i++) {
      if (life[i]! <= 0) { size[i] = 0; continue }
      const k = this.look[i]!, slow = Math.exp(-k.drag * dt), t = 1 - (life[i]! -= dt) / long[i]!
      go[i * 3 + 1]! -= k.fall * dt
      for (let a = 0; a < 3; a++) { go[i * 3 + a]! *= slow; at[i * 3 + a]! += go[i * 3 + a]! * dt }
      if (at[i * 3 + 1]! < k.floor) life[i] = min(life[i]!, 0.02)
      size[i] = k.size + k.grow * t; tint[i * 4 + 3] = k.glow * k.alpha * smooth(0, 0.08, t) * smooth(1, 0.55, t)
    }
    for (const name of ['position', 'tint', 'size']) g.attributes[name]!.needsUpdate = true
  }
  clear() { this.life.fill(0) }
}

/** Petals and leaves, which flutter down and tumble when something stirs them. */
const FLAKES = 230
class Flakes {
  readonly mesh: InstancedMesh
  private flakes = Array.from({ length: FLAKES }, () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, spin: 1, phase: random() * TAU, size: 1, life: 0, floor: 0 }))
  private next = 0
  constructor() {
    this.mesh = new InstancedMesh(flower(true), treat(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), FLAKES)
    this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(DynamicDrawUsage); this.mesh.setColorAt(0, c.set('#fff'))
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, colour: string, size: number, life: number, floor: number) {
    const i = this.next = (this.next + 1) % FLAKES
    Object.assign(this.flakes[i]!, { x, y, z, vx, vy, vz, size, life, floor, spin: between(2, 6) })
    this.mesh.setColorAt(i, c.set(colour)); this.mesh.instanceColor!.needsUpdate = true
  }
  update(dt: number, time: number) {
    this.flakes.forEach((f, i) => {
      if (f.life <= 0) return this.mesh.setMatrixAt(i, NONE)
      f.life -= dt
      const down = f.y <= f.floor + 0.012, slow = Math.exp(-2.2 * dt)
      if (!down) {
        // They fall slowly, slipping from side to side.
        f.vx = f.vx * slow + sin(time * 1.6 + f.phase) * 0.9 * dt; f.vz = f.vz * slow + (cos(time * 1.3 + f.phase * 2) * 0.9 + 0.35) * dt; f.vy = lerp(-0.62, f.vy, slow)
        f.x += f.vx * dt; f.y = max(f.floor + 0.01, f.y + f.vy * dt); f.z += f.vz * dt; f.phase += f.spin * dt * 0.5
      }
      const k = f.size * smooth(0, 0.7, f.life)
      this.mesh.setMatrixAt(i, m.compose(v.set(f.x, f.y, f.z), q.setFromEuler(e.set(down ? 0 : sin(f.phase * 1.7) * 0.9, f.phase, down ? 0 : cos(f.phase * 1.3) * 0.8)), s.set(k, k, k)))
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
  clear() { for (const f of this.flakes) f.life = 0 }
}

/** A line left on the path: wet wheel tracks, scratches in the frost, or a rainbow. */
const LINKS = 110
class Ribbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>
  private at = new Float32Array(LINKS * 6)
  private ink = new Float32Array(LINKS * 4)
  private count = 0
  private last?: { x: number; z: number }
  private wide: number
  constructor(wide: number, rainbow: boolean, lasts: number) {
    this.wide = wide
    const g = new BufferGeometry(), index: number[] = []
    for (let i = 0; i + 1 < LINKS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setAttribute('position', new BufferAttribute(this.at, 3).setUsage(DynamicDrawUsage)); g.setAttribute('ink', new BufferAttribute(this.ink, 2).setUsage(DynamicDrawUsage)); g.setIndex(index)
    g.setAttribute('side', new BufferAttribute(Float32Array.from({ length: LINKS * 2 }, (_, i) => i % 2), 1))
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { colour: { value: new Color('#5c6b70') }, now: UNIFORMS.parkTime, lasts: { value: lasts } },
      vertexShader: 'attribute vec2 ink; attribute float side; varying vec2 i; varying float s; void main() { i = ink; s = side; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec3 colour; uniform float now, lasts; varying vec2 i; varying float s; void main() {
  float a = i.y * smoothstep(lasts, lasts * .25, now - i.x) * smoothstep(0., .18, s) * smoothstep(1., .82, s); vec3 c = colour;
  ${rainbow ? 'c = clamp(abs(fract(s * .8 + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.); c = mix(c, vec3(1.), .22);' : ''}
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}` }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2
  }
  /** Adds a point if they've moved far enough. Strength 0 leaves a gap. */
  draw(x: number, y: number, z: number, strength: number) {
    const { last, at, ink } = this
    if (last && hypot(x - last.x, z - last.z) < 0.14) return
    const dx = last ? x - last.x : 0, dz = last ? z - last.z : 1, l = hypot(dx, dz) || 1, w = this.wide / 2
    if (l > 2) this.count = 0
    this.last = { x, z }
    if (this.count === LINKS) { at.copyWithin(0, 6); ink.copyWithin(0, 4); this.count-- }
    const i = this.count++
    at.set([x + dz / l * w, y, z - dx / l * w, x - dz / l * w, y, z + dx / l * w], i * 6)
    const now = UNIFORMS.parkTime.value; ink.set([now, strength, now, strength], i * 4)
    this.mesh.geometry.setDrawRange(0, max(0, this.count - 1) * 6)
    this.mesh.geometry.attributes.position!.needsUpdate = this.mesh.geometry.attributes.ink!.needsUpdate = true
  }
  clear() { this.count = 0; this.last = undefined; this.mesh.geometry.setDrawRange(0, 0) }
}

/** Everything small that moves: what the season drops, and what the wheels stir up. */
export class Effects {
  readonly root = new Group()
  trail: TrailId = 'none'
  private dots = new Dots()
  private flakes = new Flakes()
  private tracks = [new Ribbon(0.032, false, 9), new Ribbon(0.032, false, 9)]
  private rainbow = new Ribbon(0.36, true, 2.6)
  private season: Season = 'summer'
  private palette!: Palette
  private park!: Park
  private view!: ParkView
  /** Metres of wet or frosty wheels left. */
  private wet = 0
  private owed: Record<string, number> = {}
  private time = 0

  constructor() { this.root.add(this.dots.points, this.flakes.mesh, ...this.tracks.map(t => t.mesh), this.rainbow.mesh) }
  set(season: Season, palette: Palette, park: Park, view: ParkView) {
    Object.assign(this, { season, palette, park, view }); this.clear()
    for (const t of this.tracks) t.mesh.material.uniforms.colour!.value.set(season === 'winter' ? '#7f97ad' : '#4d5b61')
  }
  clear() { this.dots.clear(); this.flakes.clear(); for (const t of [...this.tracks, this.rainbow]) t.clear(); this.wet = 0 }
  /** The numbers of the ones to make this frame, at so many a second. They keep counting up, so they can take turns between skates. */
  private due(what: string, rate: number, dt: number) { const was = this.owed[what] ?? 0, now = this.owed[what] = was + rate * dt; return Array.from({ length: floor(now) - floor(was) }, (_, i) => floor(was) + i) }

  happen(h: Happening, skate: Skate, skater: Vector3) {
    const { x, y, z } = skater, { heading } = skate.where(), fx = sin(heading), fz = cos(heading), { dots, flakes, palette: p } = this, go = skate.speed
    const out = (n: number, each: (side: number, i: number) => void) => { for (let i = 0; i < n; i++) each(i % 2 ? 1 : -1, i) }
    if (h.kind === 'land') out(8, k => dots.add(x + k * between(0.05, 0.15), y + 0.03, z, -fz * k * between(0.2, 0.9) + fx * go * 0.5, between(0.1, 0.5), fx * k * between(0.2, 0.9) + fz * go * 0.5, p.path, { size: 0.08, grow: 0.16, life: 0.5, fall: 0, drag: 3, alpha: 0.35 }))
    if (h.kind === 'golden') for (let i = 0; i < 42; i++) { const t = i / 42 * TAU; dots.add(x + cos(t) * 0.4, y + between(0.2, 1.6), z + sin(t) * 0.4, cos(t) * between(0.4, 1.4) + fx * go, between(0.3, 1.5), sin(t) * between(0.4, 1.4) + fz * go, '#ffcf6b', { size: between(0.03, 0.08), life: between(0.9, 1.8), fall: 0.5, drag: 1.4, glow: true }) }
    if (h.kind !== 'spot') return
    if (h.what === 'puddle') {
      out(46, k => { const w = between(0.5, 2.4); dots.add(x + fx * between(-0.3, 0.3), y + 0.03, z + fz * between(-0.3, 0.3), -fz * k * w + fx * go * between(0.2, 0.7), between(1, 3), fx * k * w + fz * go * between(0.2, 0.7), '#dff3fb', { size: between(0.025, 0.06), life: 0.8, floor: y }) })
      this.wet = 15
    }
    if (h.what === 'leaves' || h.what === 'scatter') {
      const many = h.what === 'leaves'
      out(many ? 74 : 20, k => { const w = between(0, many ? 2.6 : 1.3); flakes.add(x + fx * between(-0.6, 0.5), y + between(0.03, 0.2), z + fz * between(-0.6, 0.5), -fz * k * w + fx * go * between(0.1, 0.75), between(0.6, many ? 4.4 : 2.2), fx * k * w + fz * go * between(0.1, 0.75), p.litter[floor(random() * p.litter.length)]!, between(1, 1.7), between(4, 9), y) })
      if (many) this.view.burst(h.spot)
    }
    if (h.what === 'daffodils') out(10, k => flakes.add(x - fz * k * between(1.8, 2.9), y + between(0.25, 0.5), z + fx * k * between(1.8, 2.9), fx * 1.4 - fz * k * 0.3, between(0.3, 1.2), fz * 1.4 + fx * k * 0.3, '#ffe45c', 0.6, between(3, 5), y))
    if (h.what === 'frost' || h.what === 'frosted') { out(h.what === 'frost' ? 34 : 14, k => dots.add(x + fx * between(-0.5, 0.5), y + between(0.02, 0.3), z + fz * between(-0.5, 0.5), -fz * k * between(0.1, 1) + fx * go * 0.6, between(0.2, 1.3), fx * k * between(0.1, 1) + fz * go * 0.6, '#f2fbff', { size: between(0.02, 0.05), life: between(0.5, 1.3), fall: 1.2, drag: 1.4, glow: true })); if (h.what === 'frost') this.wet = 8 }
    if (h.what === 'sprinkler') out(20, k => dots.add(x + k * between(0, 0.5), y + between(0.4, 1.9), z + between(-0.5, 0.5), fx * go * 0.8, between(-0.2, 0.4), fz * go * 0.8, '#eefaff', { size: 0.12, grow: 0.2, life: between(0.5, 1.1), fall: 0.3, drag: 1, alpha: 0.18 }))
    if (h.what === 'cool') out(10, k => dots.add(x + fx * between(1, 5) - fz * k * between(0.4, 2), y + between(0.3, 2), z + fz * between(1, 5) + fx * k * between(0.4, 2), 0.1, 0.06, 0.1, '#e8ffd0', { size: 0.035, life: between(1.5, 3), fall: 0, glow: true, alpha: 0.6 }))
  }

  update(dt: number, skate: Skate, skater: Vector3, feet: Vector3[], mouth: Vector3, camera: PerspectiveCamera, pixels: number, rolling: boolean) {
    const { dots, flakes, season, palette: p, park } = this, gold = UNIFORMS.parkGold.value
    this.time += dt
    dots.points.material.uniforms.scale!.value = pixels / (2 * Math.tan(camera.fov * PI / 360))
    const { heading } = skate.where(), fx = sin(heading), fz = cos(heading), go = rolling ? skate.speed : 0, x = skater.x + fx * go * 1.6, z = skater.z + fz * go * 1.6
    const around = (reach: number) => { const t = random() * TAU, d = Math.sqrt(random()) * reach; return [x + cos(t) * d, z + sin(t) * d] as const }
    // What the trees let go of.
    if (season === 'spring' || season === 'autumn') for (const _ of this.due('fall', season === 'spring' ? 13 : 11, dt)) {
      const [px, pz] = around(13), ground = park.height(px, pz)
      if (park.trees.some(t => hypot(t.x - px, t.z - pz) < t.r + 3)) flakes.add(px, ground + between(2.2, 6), pz, between(-0.4, 0.4), -0.5, between(-0.4, 0.4), p.litter[floor(random() * p.litter.length)]!, season === 'spring' ? between(0.4, 0.65) : between(0.9, 1.5), 12, ground)
    }
    if (season === 'summer') for (const _ of this.due('pollen', 9, dt)) { const [px, pz] = around(9); dots.add(px, park.height(px, pz) + between(0.3, 2.8), pz, between(-0.15, 0.25), between(-0.03, 0.1), between(-0.15, 0.25), '#fff3b8', { size: between(0.014, 0.028), life: between(2.5, 5), fall: 0, glow: true, alpha: 0.6 }) }
    if (season === 'winter') {
      for (const _ of this.due('ice', 7, dt)) { const [px, pz] = around(9); dots.add(px, park.height(px, pz) + between(0.3, 3), pz, between(-0.1, 0.1), -0.12, between(-0.1, 0.1), '#ffffff', { size: between(0.014, 0.026), life: between(2, 4), fall: 0, glow: true, alpha: 0.7 }) }
      // Breath: a few puffs, then nothing while they breathe in.
      if (this.time % 2.6 < 0.7) for (const _ of this.due('breath', 22, dt)) dots.add(mouth.x, mouth.y, mouth.z, fx * (go * 0.86 + 0.5) + between(-0.1, 0.1), between(0.02, 0.2), fz * (go * 0.86 + 0.5) + between(-0.1, 0.1), '#ffffff', { size: 0.05, grow: 0.3, life: 1.1, fall: -0.15, drag: 0.7, alpha: 0.2 })
    }
    if (season === 'summer') for (const spot of park.spots) if (SPOTS.summer[spot.under] === 'sprinkler' && hypot(spot.x - x, spot.z - z) < 26) {
      const h = this.view.head(spot), y = park.height(h.x, h.z), round = this.time * 1.5 + spot.x
      for (const n of this.due(`jet${spot.x}`, 74, dt)) { const t = round + (n % 3) * TAU / 3 + between(-0.06, 0.06), k = between(2.6, 4.7); dots.add(h.x, y + 0.25, h.z, cos(t) * k, between(3.6, 4.4), sin(t) * k, '#f0fbff', { size: between(0.03, 0.055), life: 1.05, floor: y, alpha: 0.75 }) }
    }
    if (rolling && go > 0.5) {
      const grounded = skate.air === 0
      if (gold > 0.3 && grounded) for (const n of this.due('spark', 26 * gold, dt)) { const f = feet[n % 2]!; dots.add(f.x + between(-0.08, 0.08), skater.y + between(0.02, 0.12), f.z + between(-0.08, 0.08), fx * go * between(0.1, 0.4) + between(-0.4, 0.4), between(0.2, 1), fz * go * between(0.1, 0.4) + between(-0.4, 0.4), random() < 0.4 ? '#fff0b8' : '#ffbe4a', { size: between(0.03, 0.07), life: between(0.6, 1.5), fall: 0.35, drag: 1.2, glow: true }) }
      if (this.trail === 'petals' && grounded) for (const n of this.due('petals', 15 * min(1, go / 4), dt)) { const f = feet[n % 2]!; flakes.add(f.x, skater.y + between(0.03, 0.12), f.z, fx * go * 0.25 + between(-0.7, 0.7), between(0.4, 1.7), fz * go * 0.25 + between(-0.7, 0.7), ['#ffb7cf', '#ff8fb5', '#fff0f4', '#ffd3a8'][floor(random() * 4)]!, between(0.7, 1.1), between(3, 5), skater.y) }
      feet.forEach((f, i) => this.tracks[i]!.draw(f.x, skater.y + 0.014, f.z, grounded ? clamp(this.wet / 9, 0, 1) * 0.55 : 0))
      this.wet = max(0, this.wet - go * dt)
    }
    this.rainbow.mesh.visible = this.trail === 'rainbow'
    if (this.trail === 'rainbow' && rolling) this.rainbow.draw(skater.x - fx * 0.12, skater.y + 0.018 + skate.air * 0.9, skater.z - fz * 0.12, 0.8)
    dots.update(dt); flakes.update(dt, this.time)
  }
}
