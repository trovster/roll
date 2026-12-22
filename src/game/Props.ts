import { BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three'
import { hash, lerp, mulberry32, noise } from '../sim/Noise.ts'

const { PI, abs, cos, hypot, max, min, sin } = Math, TAU = PI * 2
export type V3 = readonly [number, number, number]
type Paint = string | ((x: number, y: number, z: number) => string | Color)
const m = new Matrix4(), q = new Quaternion(), e = new Euler(), colour = new Color(), a = new Vector3(), b = new Vector3(), UP = new Vector3(0, 1, 0)

/** Puts simple shapes together into one flat-shaded shape. */
export class Build {
  private p: number[] = []
  private c: number[] = []
  /** Everything added next is moved by this. */
  base = new Matrix4()
  private vary: number
  constructor(vary = 0.05) { this.vary = vary }
  add(g: BufferGeometry, paint: Paint, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 | number = 1) {
    const flat = g.index ? g.toNonIndexed() : g, s = typeof size === 'number' ? [size, size, size] as const : size
    flat.applyMatrix4(m.compose(a.set(...at), q.setFromEuler(e.set(...turn, 'YXZ')), b.set(...s))).applyMatrix4(this.base)
    return this.take(flat, paint)
  }
  private take(flat: BufferGeometry, paint: Paint) {
    const { array: p } = flat.attributes.position!
    for (let i = 0; i < p.length; i += 9) {
      const x = (p[i]! + p[i + 3]! + p[i + 6]!) / 3, y = (p[i + 1]! + p[i + 4]! + p[i + 7]!) / 3, z = (p[i + 2]! + p[i + 5]! + p[i + 8]!) / 3
      const to = typeof paint === 'string' ? paint : paint(x, y, z), k = 1 + (hash(Math.round(x * 90), Math.round(z * 90 + y * 170), 3) - 0.5) * 2 * this.vary
      if (typeof to === 'string') colour.set(to); else colour.copy(to)
      for (let j = 0; j < 9; j++) this.p.push(p[i + j]!)
      for (let j = 0; j < 3; j++) this.c.push(colour.r * k, colour.g * k, colour.b * k)
    }
    flat.dispose()
    return this
  }
  box(paint: Paint, at: V3, size: V3, turn?: V3) { return this.add(new BoxGeometry(...size), paint, at, turn) }
  ball(paint: Paint, at: V3, r: V3 | number, detail = 1, turn?: V3) { return this.add(new IcosahedronGeometry(1, detail), paint, at, turn, r) }
  tube(paint: Paint, at: V3, r: number, R: number, tall: number, n = 8, turn?: V3) { return this.add(new CylinderGeometry(R, r, tall, n), paint, at, turn) }
  cone(paint: Paint, at: V3, r: number, tall: number, n = 8, turn?: V3) { return this.add(new ConeGeometry(r, tall, n), paint, at, turn) }
  /** A round bar from one point to another. */
  bar(paint: Paint, from: V3, to: V3, r: number, R = r, n = 5) {
    a.set(...to).sub(b.set(...from)); const long = a.length(), g = new CylinderGeometry(R, r, long, n, 1, n > 5)
    g.applyMatrix4(m.makeRotationFromQuaternion(q.setFromUnitVectors(UP, a.divideScalar(long))).setPosition((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2)).applyMatrix4(this.base)
    return this.take(g.toNonIndexed(), paint)
  }
  /** Flat shapes, seen from both sides. */
  tri(paint: Paint, ...corners: V3[]) {
    const g = new BufferGeometry(), p: number[] = []
    for (let i = 1; i + 1 < corners.length; i++) p.push(...corners[0]!, ...corners[i]!, ...corners[i + 1]!)
    g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.applyMatrix4(this.base)
    return this.take(g, paint)
  }
  done() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new Float32BufferAttribute(this.c, 3)); g.computeVertexNormals()
    return g
  }
}

/** A lumpy ball of leaves. */
function clump(detail: number, seed: number, rough = 0.16) {
  const g = new IcosahedronGeometry(1, detail), p = g.attributes.position!
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + rough * (noise(x * 1.9 + seed * 7.1, y * 1.9 + z * 1.3 + seed, seed) + 0.5 * noise(z * 3.7 + seed, x * 3.7 - y * 2.9, seed + 4))
    p.setXYZ(i, x * k, y * k, z * k)
  }
  return g
}
/** Lighter at the top, because the colour is multiplied by each tree's own. */
const leafy = (_x: number, y: number) => colour.setScalar(lerp(0.72, 1.08, min(1, max(0, y * 0.45 + 0.52))))

/** Crowns are one unit across from the middle, so they can be any size. `far` ones are simpler. */
export function crown(look: number, far = false) {
  const build = new Build(0.07), random = mulberry32(look * 31 + 7)
  if (far) return build.add(clump(1, look, 0.22), leafy, [0, 0.02, 0], [0, 0, 0], [0.98, 0.9, 0.98]).done()
  build.add(clump(2, look), leafy, [0, 0.1, 0], [0, 0, 0], [0.76, 0.74, 0.76])
  const n = 5
  for (let i = 0; i < n; i++) {
    const t = (i + random() * 0.5) / n * TAU, r = 0.42 + random() * 0.12, y = -0.22 + random() * 0.4, d = 0.5 + random() * 0.12
    build.add(clump(1, look * 9 + i), leafy, [cos(t) * d, y, sin(t) * d], [0, random() * 6, 0], [r, r * 0.86, r])
  }
  return build.done()
}
export function fir(far = false) {
  const build = new Build(0.07), tiers = far ? 5 : 8
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), y = lerp(-1.2, 1.3, t), r = lerp(1, 0.26, t ** 0.85), tall = lerp(0.8, 0.66, t) * (far ? 1.25 : 1), g = new ConeGeometry(r, tall, far ? 7 : 13, 1, true), p = g.attributes.position!
    // Droop every other tip.
    if (!far) for (let k = 0; k < p.count; k++) if (p.getY(k) < 0) { const d = k % 2 ? 0.86 : 1.06; p.setXYZ(k, p.getX(k) * d, p.getY(k) + (k % 2 ? 0.08 : -0.03), p.getZ(k) * d) }
    build.add(g, (_x, h) => colour.setScalar(lerp(0.74, 1.1, (h + 1.7) / 3.4)), [0, y, 0], [0, i * 0.9, 0])
  }
  return build.done()
}
/** Bare branches, filling the same ball that the leaves would. */
export function bare(look: number, far = false) {
  const build = new Build(0.08), random = mulberry32(look * 77 + 3)
  const grow = (from: V3, way: V3, long: number, r: number, deep: number) => {
    const to: V3 = [from[0] + way[0] * long, from[1] + way[1] * long, from[2] + way[2] * long]
    build.bar(() => colour.setScalar(lerp(0.8, 1.35, (to[1] + 1) / 2)), from, to, r, r * 0.62, deep > 1 ? 5 : 3)
    if (!deep) return
    for (let i = 0; i < (deep > 1 ? 3 : 2); i++) {
      const t = random() * TAU, k = 0.52 + random() * 0.3, w: V3 = [way[0] + cos(t) * k, way[1] * 0.92 + 0.16 + (random() - 0.5) * 0.25, way[2] + sin(t) * k], l = hypot(...w)
      grow(to, [w[0] / l, w[1] / l, w[2] / l], long * (0.66 + random() * 0.14), r * 0.6, deep - 1)
    }
  }
  const arms = far ? 5 : 8
  for (let i = 0; i < arms; i++) { const t = (i + random() * 0.6) / arms * TAU, k = i / (arms - 1), up = 0.45 + k * 1.5 + random() * 0.3, l = hypot(1, up); grow([0, lerp(-0.92, 0.05, k), 0], [cos(t) / l, up / l, sin(t) / l], lerp(0.62, 0.42, k), lerp(0.04, 0.024, k), far ? 1 : 2) }
  return build.bar(() => colour.setScalar(0.9), [0, -1, 0], [0.03, 0.62, 0.02], 0.052, 0.012, 6).done()
}
/** From the ground up to the middle of the crown: one unit tall and one across. */
export function trunk() {
  const build = new Build(0.08), grey = () => colour.setScalar(1)
  build.add(new CylinderGeometry(0.62, 1, 1, 7, 3, true), grey, [0, 0.5, 0])
  for (let i = 0; i < 3; i++) build.cone(grey, [cos(i * 2.1) * 0.75, 0.035, sin(i * 2.1) * 0.75], 0.62, 0.13, 4)
  return build.done()
}
export const shrub = () => { const b = new Build(0.08); b.add(clump(1, 50), leafy, [0, 0.42, 0], [0, 0, 0], [0.62, 0.5, 0.62]); for (let i = 0; i < 8; i++) { const r = 0.27 + (i * 3 % 4) * 0.045; b.add(clump(1, i + 51, 0.2), leafy, [cos(i * 2.4) * 0.52, 0.26 + (i * 5 % 4) * 0.16, sin(i * 2.4) * 0.52], [0, i, 0], r) }; return b.done() }

/** Three or four blades, coloured from the root up. */
export function tuft() {
  const build = new Build(0)
  for (let i = 0; i < 6; i++) {
    const t = i * 2.4, r = 0.045 + (i % 3) * 0.02, x = cos(t) * r, z = sin(t) * r, tall = 0.12 + (i * 37 % 5) * 0.017, lean = 0.045, w = 0.011
    build.tri((_x, y) => colour.setScalar(0.96 + y * 1.5), [x - sin(t) * w, 0, z + cos(t) * w], [x + sin(t) * w, 0, z - cos(t) * w], [x + cos(t) * lean, tall, z + sin(t) * lean])
  }
  return up(build.done())
}
/** Lit like the ground they grow from, so they don't flicker as you pass. */
function up(g: BufferGeometry) { const n = g.attributes.normal!; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); return g }
export function flower(leafOnly = false) {
  const build = new Build(0.03)
  if (leafOnly) return up(build.tri(() => colour.setScalar(1), [-0.055, 0.012, 0], [0, 0.012, 0.036], [0.065, 0.03, 0.004], [0, 0.02, -0.035]).done())
  build.tri('#5f9a3e', [-0.004, 0, 0], [0.004, 0, 0], [0, 0.15, 0])
  for (let i = 0; i < 5; i++) { const t = i / 5 * TAU, s = (i + 0.86) / 5 * TAU, r = 0.036; build.tri(() => colour.setScalar(1), [0, 0.148, 0], [cos(t) * r, 0.158, sin(t) * r], [cos((t + s) / 2) * r * 1.25, 0.16, sin((t + s) / 2) * r * 1.25], [cos(s) * r, 0.158, sin(s) * r]) }
  build.tri('#ffcf4a', ...[0, 1, 2, 3, 4].map((i): V3 => [cos(i / 5 * TAU) * 0.012, 0.163, sin(i / 5 * TAU) * 0.012]))
  return up(build.done())
}
/** A daffodil, looking up a little. */
export function daffodil() {
  const build = new Build(0.04)
  for (const t of [0.4, 2.3, 4.4]) build.tri('#5d9c49', [cos(t) * 0.02 - 0.008, 0, sin(t) * 0.02], [cos(t) * 0.02 + 0.008, 0, sin(t) * 0.02], [cos(t) * 0.075, 0.2, sin(t) * 0.075])
  build.tri('#6fae52', [-0.006, 0, 0], [0.006, 0, 0], [0, 0.29, 0.012])
  build.base.makeRotationX(0.95).setPosition(0, 0.29, 0.016)
  for (let i = 0; i < 6; i++) { const t = i / 6 * TAU, r = 0.062; build.tri('#ffe45c', [0, 0, 0], [cos(t - 0.42) * r * 0.7, 0.006, sin(t - 0.42) * r * 0.7], [cos(t) * r, 0.012, sin(t) * r], [cos(t + 0.42) * r * 0.7, 0.006, sin(t + 0.42) * r * 0.7]) }
  build.tube('#ff9f2e', [0, 0.024, 0], 0.014, 0.024, 0.042, 6)
  return build.done()
}

const WOOD = '#a8774d', IRON = '#2f4a47', STONE = '#cfc7b8'
/** Faces +z. */
export function bench() {
  const build = new Build(0.07)
  for (let i = 0; i < 4; i++) build.box(WOOD, [0, 0.44 + (i === 0 ? -0.006 : 0), 0.19 - i * 0.115], [1.7, 0.032, 0.095])
  for (let i = 0; i < 3; i++) build.box(WOOD, [0, 0.58 + i * 0.115, -0.235 - i * 0.03], [1.7, 0.09, 0.03], [-0.25, 0, 0])
  for (const x of [-0.72, 0.72]) build.bar(IRON, [x, 0, 0.21], [x, 0.43, 0.17], 0.02).bar(IRON, [x, 0, -0.27], [x, 0.43, -0.18], 0.02).bar(IRON, [x, 0.42, -0.2], [x, 0.87, -0.32], 0.018).bar(IRON, [x, 0.42, 0.2], [x, 0.41, -0.22], 0.018)
    .bar(IRON, [x, 0.62, 0.19], [x, 0.64, -0.24], 0.022).bar(IRON, [x, 0.43, 0.17], [x, 0.62, 0.19], 0.016)
  return build.done()
}
export function lamp() {
  const build = new Build(0.03)
  build.tube(IRON, [0, 0.16, 0], 0.13, 0.085, 0.32, 8).tube(IRON, [0, 1.75, 0], 0.045, 0.034, 2.9, 7).tube(IRON, [0, 3.2, 0], 0.03, 0.1, 0.1, 8)
  build.tube('#fff0c9', [0, 3.42, 0], 0.095, 0.155, 0.36, 6).cone(IRON, [0, 3.68, 0], 0.2, 0.18, 6).ball(IRON, [0, 3.8, 0], 0.032, 0)
  for (const s of [-1, 1]) build.bar(IRON, [0, 2.95, 0], [s * 0.3, 2.95, 0], 0.014)
  return build.done()
}
/** A post at a junction, with a finger towards each way. */
export function signpost(ways: number[]) {
  const build = new Build(0.03)
  build.tube('#f4ead4', [0, 1.2, 0], 0.05, 0.042, 2.4, 8).ball('#d8432f', [0, 2.46, 0], 0.07, 1)
  ways.forEach((t, i) => {
    build.base.makeRotationY(-t).setPosition(0, 2.18 - i * 0.2, 0)
    build.box(['#2f6f62', '#d8432f', '#2d5f94'][i % 3]!, [0.4, 0, 0], [0.62, 0.145, 0.03]).add(new ConeGeometry(0.103, 0.12, 4, 1), ['#2f6f62', '#d8432f', '#2d5f94'][i % 3]!, [0.77, 0, 0], [0, 0, -PI / 2], [1, 1, 0.2])
    for (const z of [-0.017, 0.017]) build.box('#fff6e6', [0.36, 0, z], [0.42, 0.028, 0.003])
  })
  return build.done()
}
export function planter() {
  const build = new Build(0.05)
  build.tube('#c96f4c', [0, 0.2, 0], 0.29, 0.4, 0.4, 10).tube('#d98260', [0, 0.4, 0], 0.435, 0.435, 0.07, 10).tube('#5a4334', [0, 0.43, 0], 0.37, 0.37, 0.03, 10)
  for (let i = 0; i < 7; i++) build.ball('#5b9c4c', [cos(i * 2.4) * 0.2, 0.53, sin(i * 2.4) * 0.2], [0.17, 0.13, 0.17], 0)
  for (let i = 0; i < 16; i++) { const r = 0.09 + (i * 7 % 5) * 0.06, t = i * 2.39; build.ball(['#ff6f91', '#ffd84d', '#ffffff', '#b57bea'][i % 4]!, [cos(t) * r, 0.65 + (i * 3 % 4) * 0.025, sin(t) * r], 0.05, 0) }
  return build.done()
}
export function football() {
  const spots = new IcosahedronGeometry(1, 0).attributes.position!, build = new Build(0.02), tops: V3[] = []
  for (let i = 0; i < spots.count; i++) tops.push([spots.getX(i), spots.getY(i), spots.getZ(i)])
  return build.add(new SphereGeometry(0.115, 14, 10), (x, y, z) => { const r = hypot(x, y - 0.115, z); return tops.some(t => (t[0] * x + t[1] * (y - 0.115) + t[2] * z) / r > 0.93) ? '#2a2f3a' : '#fffdf6' }, [0, 0.115, 0]).done()
}
export function branch() {
  const build = new Build(0.08), bark = '#7a5a45'
  build.bar(bark, [-0.62, 0.05, 0.05], [0.05, 0.075, -0.04], 0.055, 0.045, 6).bar(bark, [0.05, 0.075, -0.04], [0.66, 0.12, 0.09], 0.045, 0.018, 6).bar(bark, [-0.12, 0.07, -0.02], [0.22, 0.24, -0.34], 0.026, 0.009).bar(bark, [0.2, 0.08, 0], [0.42, 0.28, 0.24], 0.022, 0.008).bar(bark, [-0.36, 0.06, 0.02], [-0.3, 0.2, 0.3], 0.02, 0.008)
  return build.done()
}

/** Octagonal, with steps, and bunting between the columns. */
export function bandstand() {
  const build = new Build(0.04), at = (i: number, r: number): [number, number] => [cos((i + 0.5) / 8 * TAU) * r, sin((i + 0.5) / 8 * TAU) * r], green = '#2f6f62', cream = '#fff3dc', red = '#d8432f'
  build.tube(STONE, [0, 0.35, 0], 4.5, 4.4, 0.7, 8, [0, PI / 8, 0]).tube(WOOD, [0, 0.72, 0], 4.3, 4.3, 0.06, 8, [0, PI / 8, 0])
  for (let i = 0; i < 3; i++) build.box(STONE, [-4.35 - i * 0.34, 0.6 - i * 0.22 - 0.1, 0], [0.5, 0.24, 2.2])
  for (let i = 0; i < 8; i++) {
    const [x, z] = at(i, 3.95), [u, w] = at(i + 1, 3.95)
    build.tube(cream, [x, 2.1, z], 0.085, 0.07, 2.8, 7).tube(green, [x, 0.95, z], 0.13, 0.11, 0.45, 7).ball(green, [x, 3.42, z], [0.15, 0.1, 0.15], 0)
    build.bar(cream, [x, 3.5, z], [u, 3.5, w], 0.09)
    if (i !== 3) { for (const h of [1.05, 1.62]) build.bar(green, [x, h, z], [u, h, w], 0.028); for (let k = 1; k < 9; k++) build.bar(green, [lerp(x, u, k / 9), 1.05, lerp(z, w, k / 9)], [lerp(x, u, k / 9), 1.62, lerp(z, w, k / 9)], 0.013, 0.013, 3) }
    for (let k = 0; k < 6; k++) {
      const t = (k + 0.5) / 6, dip = (v: number) => 3.36 - 0.24 * (1 - (v * 2 - 1) ** 2), p = t - 0.07, r = t + 0.07
      build.tri(['#ffc65c', red, '#4fb4cf', cream][k % 4]!, [lerp(x, u, p), dip(p), lerp(z, w, p)], [lerp(x, u, t), dip(t) - 0.25, lerp(z, w, t)], [lerp(x, u, r), dip(r), lerp(z, w, r)])
      build.tri(['#ffc65c', red, '#4fb4cf', cream][k % 4]!, [lerp(x, u, r), dip(r), lerp(z, w, r)], [lerp(x, u, t), dip(t) - 0.25, lerp(z, w, t)], [lerp(x, u, p), dip(p), lerp(z, w, p)])
    }
  }
  // The roof is striped, like a parasol.
  for (let i = 0; i < 8; i++) for (const [r0, y0, r1, y1] of [[4.75, 3.5, 2.3, 4.55], [2.3, 4.55, 0.3, 5.9]] as const) {
    const [ax, az] = at(i, r0), [bx, bz] = at(i + 1, r0), [cx, cz] = at(i + 1, r1), [dx, dz] = at(i, r1), c = i % 2 ? red : cream
    build.tri(c, [ax, y0, az], [dx, y1, dz], [cx, y1, cz], [bx, y0, bz]); build.tri('#e9d7b8', [ax, y0, az], [bx, y0, bz], [cx, y1, cz], [dx, y1, dz])
  }
  return build.tube(green, [0, 6.02, 0], 0.3, 0.16, 0.34, 8).ball('#ffc65c', [0, 6.32, 0], 0.17, 1).done()
}
const boat = (build: Build, hull: string) => {
  const rim: V3[] = [], keel: V3[] = []
  for (let i = 0; i <= 8; i++) { const t = i / 8, w = 0.58 * sin(min(1, t * 1.25 + 0.2) * PI * 0.5) * (1 - max(0, t - 0.55) ** 2 * 4.6); rim.push([max(0.02, w), 0.42 + 0.14 * abs(t - 0.4) ** 1.5, t * 3 - 1.4]); keel.push([max(0.01, w * 0.5), 0.02 + 0.2 * max(0, t - 0.75), t * 2.8 - 1.32]) }
  for (let i = 0; i < 8; i++) for (const s of [1, -1]) {
    const f = (p: V3, k = 1): V3 => [p[0] * s * k, p[1], p[2]], [p, r, u, w] = [rim[i]!, rim[i + 1]!, keel[i + 1]!, keel[i]!]
    const face = s > 0 ? [f(p), f(r), f(u), f(w)] : [f(w), f(u), f(r), f(p)]
    build.tri(hull, ...face); build.tri('#c99564', ...face.map((v): V3 => [v[0] * 0.93, v[1] + 0.012, v[2]]).reverse())
    build.tri('#c99564', ...(s > 0 ? [f(w), f(u), [0, u[1], u[2]] as V3, [0, w[1], w[2]] as V3] : [[0, w[1], w[2]] as V3, [0, u[1], u[2]] as V3, f(u), f(w)]).reverse())
    build.bar('#fff3dc', f(p), f(r), 0.024, 0.024, 4)
  }
  build.tri(hull, [-rim[0]![0], rim[0]![1], -1.4], [-keel[0]![0], 0.02, -1.32], [keel[0]![0], 0.02, -1.32], [rim[0]![0], rim[0]![1], -1.4])
  for (const z of [-0.7, 0.25]) build.box('#dba974', [0, 0.32, z], [0.98, 0.03, 0.24])
  return build
}
/** Reaches out along +z, from the bank. */
export function jetty() {
  const build = new Build(0.09)
  for (let i = 0; i < 26; i++) build.box('#b98d62', [0, 0.06, -1.2 + i * 0.36], [2.3, 0.06, 0.33])
  for (const x of [-1.1, 1.1]) for (let i = 0; i < 4; i++) build.tube('#8a6748', [x, -0.25 + (i ? 0.1 : 0), 0.4 + i * 2.5], 0.09, 0.085, 1.9, 7)
  build.base.makeRotationY(0.14).setPosition(2.15, -0.52, 5.6); boat(build, '#d8432f')
  build.base.makeRotationY(-0.22).setPosition(-2.3, -0.52, 6.4); return boat(build, '#2f6f9c').done()
}
/** Faces the water, towards +z. */
export function boathouse() {
  const build = new Build(0.05), white = '#fff3dc', blue = '#3f7f9e', roof = '#b4533c'
  build.box(STONE, [0, 0.1, -1], [9.4, 0.4, 7]).box(blue, [0, 1.7, -1.6], [8, 2.9, 5])
  for (let i = 0; i < 20; i++) build.box(white, [-3.9 + i * 0.41, 1.7, 0.91], [0.05, 2.85, 0.03])
  for (const s of [1, -1]) build.box(roof, [0, 4.02, -1.3 + s * 1.72], [9.4, 0.14, 4.25], [s * 0.52, 0, 0])
  for (const x of [-4, 4]) for (const s of [1, -1] as const) build.tri(blue, ...(s * x > 0 ? [[x, 3.15, -4.1], [x, 4.7, -1.6], [x, 3.15, 0.9]] as V3[] : [[x, 3.15, 0.9], [x, 4.7, -1.6], [x, 3.15, -4.1]] as V3[]))
  for (const x of [-2.5, 0, 2.5]) build.box(x ? white : '#d8432f', [x, x ? 1.95 : 1.4, 0.93], x ? [1.5, 1.15, 0.08] : [1.2, 2.2, 0.08]).box(x ? '#8fc6d6' : '#b8351f', [x, x ? 1.95 : 1.4, 0.96], x ? [1.26, 0.92, 0.08] : [0.9, 1.9, 0.08])
  for (const x of [-2.4, 2.4]) build.box(white, [x, 1.95, -4.13], [1.5, 1.15, 0.08]).box('#8fc6d6', [x, 1.95, -4.16], [1.26, 0.92, 0.08])
  for (const s of [-1, 1]) build.box(white, [s * 4.03, 1.95, -1.6], [0.08, 1.15, 1.5]).box('#8fc6d6', [s * 4.06, 1.95, -1.6], [0.08, 0.92, 1.26])
  for (const x of [-4.4, -1.6, 1.6, 4.4]) build.tube(white, [x, 1.55, 2.2], 0.07, 0.06, 2.6, 7)
  build.box(white, [0, 2.85, 2.2], [9.2, 0.16, 0.12])
  for (const [x, c, t] of [[-6.2, '#d8432f', 0.3], [6.1, '#ffc65c', -0.2], [8, '#2f6f62', 0.1]] as const) { build.base.makeRotationY(t).setPosition(x, -0.52, 6.6); boat(build, c) }
  build.base.identity()
  return build.done()
}
export function fountain() {
  const build = new Build(0.05)
  build.tube(STONE, [0, 0.22, 0], 3.1, 3, 0.44, 14).tube('#e0d9cb', [0, 0.48, 0], 3.14, 3.14, 0.1, 14).tube('#62b4cc', [0, 0.52, 0], 2.72, 2.72, 0.05, 14)
  build.tube(STONE, [0, 0.95, 0], 0.42, 0.24, 1, 8).tube('#e0d9cb', [0, 1.5, 0], 0.4, 1.15, 0.26, 12).tube('#62b4cc', [0, 1.62, 0], 1, 1, 0.04, 12).tube(STONE, [0, 1.95, 0], 0.16, 0.11, 0.6, 8)
  return build.tube('#e0d9cb', [0, 2.3, 0], 0.16, 0.5, 0.16, 10).done()
}
/** The frame, the floor and the plants. The panes are separate, because you can see through them. */
export function glasshouse() {
  const frame = new Build(0.02), panes = new Build(0.03), white = '#f8fbf4', wide = 6, long = 12, n = 8, bays = 10
  const arch = (i: number, k = 1): [number, number] => { const t = i / n * PI; return [-cos(t) * wide * k, 1.6 + sin(t) * 4.4 * k] }
  frame.box(STONE, [0, 0.25, 0], [wide * 2 + 0.5, 0.5, long * 2 + 0.5])
  for (let b = 0; b <= bays; b++) {
    const z = lerp(-long, long, b / bays)
    for (const s of [-1, 1]) frame.bar(white, [s * wide, 0.4, z], [s * wide, 1.6, z], 0.07)
    for (let i = 0; i < n; i++) { const [x, y] = arch(i), [u, v] = arch(i + 1); frame.bar(white, [x, y, z], [u, v, z], b % 5 ? 0.05 : 0.09); if (b < bays) panes.tri('#dff3f0', [x, y, z], [x, y, z + long * 2 / bays], [u, v, z + long * 2 / bays], [u, v, z]) }
    if (b < bays) for (const s of [-1, 1]) panes.tri('#dff3f0', [s * wide, 0.4, z], [s * wide, 0.4, z + long * 2 / bays], [s * wide, 1.6, z + long * 2 / bays], [s * wide, 1.6, z])
  }
  for (let i = 0; i <= n; i++) { const [x, y] = arch(i); frame.bar(white, [x, y, -long], [x, y, long], i % 4 ? 0.035 : 0.06) }
  for (const z of [-long, long]) {
    for (let i = 1; i < n; i++) { const [x, y] = arch(i); frame.bar(white, [x, 0.4, z], [x, y, z], 0.04) }
    panes.tri('#dff3f0', [-wide, 0.4, z], ...Array.from({ length: n + 1 }, (_, i): V3 => [...arch(i), z]), [wide, 0.4, z])
    frame.box('#2f6f62', [0, 1.45, z + Math.sign(z) * 0.06], [1.9, 2.2, 0.1])
  }
  // A lantern along the ridge, and a dome in the middle.
  frame.box(white, [0, 6.15, 0], [1.4, 0.3, long * 1.7])
  for (let i = 0; i < 10; i++) { const t = i / 10 * TAU, s = (i + 1) / 10 * TAU, r = 2.1; frame.bar(white, [cos(t) * r, 6.3, sin(t) * r], [cos(t) * r * 0.72, 7.7, sin(t) * r * 0.72], 0.045).bar(white, [cos(t) * r * 0.72, 7.7, sin(t) * r * 0.72], [0, 8.4, 0], 0.04); panes.tri('#dff3f0', [cos(t) * r, 6.3, sin(t) * r], [cos(t) * r * 0.72, 7.7, sin(t) * r * 0.72], [cos(s) * r * 0.72, 7.7, sin(s) * r * 0.72], [cos(s) * r, 6.3, sin(s) * r]) }
  frame.ball('#ffc65c', [0, 8.55, 0], 0.2, 1)
  const random = mulberry32(12)
  for (let i = 0; i < 22; i++) { const x = (random() < 0.5 ? -1 : 1) * (1.6 + random() * 3.3), z = (random() - 0.5) * long * 1.85, s = 0.6 + random() * 0.9; frame.ball(['#4f9a48', '#2f7f5a', '#7ab84f'][i % 3]!, [x, 0.5 + s * 0.8, z], [s, s, s], 1); if (i % 3 === 0) frame.ball(['#ff6f91', '#ffb13d', '#ffffff'][i % 9 / 3]!, [x * 0.86, 0.9 + s, z + 0.4], 0.24, 0) }
  for (const z of [-5, 5]) { frame.bar('#8a6748', [0.6, 0.4, z], [0, 3.7, z], 0.13, 0.09); for (let i = 0; i < 9; i++) { const t = i / 9 * TAU; for (const s of [1, -1]) frame.tri('#3f9455', ...(s > 0 ? [[0, 3.7, z], [cos(t - 0.2) * 1, 4.1, z + sin(t - 0.2)], [cos(t) * 2, 3.3, z + sin(t) * 2], [cos(t + 0.2), 4.1, z + sin(t + 0.2)]] as V3[] : [[cos(t + 0.2), 4.1, z + sin(t + 0.2)], [cos(t) * 2, 3.3, z + sin(t) * 2], [cos(t - 0.2) * 1, 4.1, z + sin(t - 0.2)], [0, 3.7, z]] as V3[])) } }
  return { frame: frame.done(), panes: panes.done() }
}
export function duck() {
  const build = new Build(0.03)
  build.ball('#b8a68c', [0, 0.07, 0], [0.12, 0.095, 0.2], 1).ball('#8d7a63', [0, 0.11, -0.05], [0.1, 0.06, 0.16], 1).cone('#5f5244', [0, 0.11, -0.22], 0.05, 0.13, 5, [-1.2, 0, 0])
  return build.tube('#2f7a58', [0, 0.19, 0.15], 0.045, 0.038, 0.14, 6, [0.25, 0, 0]).ball('#2f7a58', [0, 0.27, 0.18], [0.058, 0.056, 0.066], 1).box('#f0b03c', [0, 0.258, 0.255], [0.045, 0.018, 0.075]).tube('#fffaf0', [0, 0.155, 0.14], 0.05, 0.047, 0.018, 6, [0.25, 0, 0]).done()
}
/** The wings are flat, and bent in the shader. */
export function pigeon() {
  const build = new Build(0.04)
  build.ball('#8b95a6', [0, 0.12, 0], [0.062, 0.065, 0.12], 1).ball('#5d7a7c', [0, 0.185, 0.085], [0.036, 0.05, 0.04], 1).cone('#d9c7a8', [0, 0.185, 0.14], 0.012, 0.04, 4, [PI / 2, 0, 0]).box('#6e7888', [0, 0.115, -0.15], [0.06, 0.012, 0.12])
  for (const s of [1, -1] as const) { const w: V3[] = [[s * 0.03, 0.15, 0.07], [s * 0.2, 0.15, 0.05], [s * 0.3, 0.15, -0.05], [s * 0.03, 0.15, -0.09]]; build.tri('#a9b3c2', ...w).tri('#a9b3c2', ...w.reverse()) }
  for (const s of [1, -1]) build.bar('#d9705c', [s * 0.022, 0, 0.01], [s * 0.022, 0.07, 0.01], 0.006, 0.006, 3)
  return build.done()
}
/** Two flat wings. */
export function butterfly() {
  const build = new Build(0.02)
  for (const s of [1, -1] as const) { const w: V3[] = [[0, 0, 0.012], [s * 0.05, 0, 0.045], [s * 0.056, 0, 0.004], [s * 0.036, 0, -0.042], [0, 0, -0.016]]; build.tri(() => colour.setScalar(1), ...w).tri(() => colour.setScalar(1), ...w.reverse()) }
  return build.done()
}
export function sprinkler() { return new Build(0.02).tube('#d8432f', [0, 0.06, 0], 0.07, 0.05, 0.12, 8).tube('#e8edf0', [0, 0.17, 0], 0.018, 0.018, 0.12, 6).box('#e8edf0', [0, 0.235, 0], [0.3, 0.025, 0.03]).done() }
/** A bridge's deck and railings follow the path, so they are made from points along it: position, heading, and how far over the water. */
export function bridge(points: { x: number; y: number; z: number; heading: number }[], wide: number) {
  const build = new Build(0.06), half = wide / 2 + 0.22, side = (p: typeof points[number], d: number, y: number): V3 => [p.x - cos(p.heading) * d, p.y + y, p.z + sin(p.heading) * d]
  points.forEach((p, i) => {
    const n = points[i + 1]
    if (!n) return
    for (const s of [1, -1]) {
      build.bar('#fff3dc', side(p, s * half, 0.92), side(n, s * half, 0.92), 0.045).bar('#fff3dc', side(p, s * half, 0.5), side(n, s * half, 0.5), 0.028).bar('#c9b394', side(p, s * half, -0.02), side(n, s * half, -0.02), 0.13)
      if (i % 2 === 0) build.bar('#fff3dc', side(p, s * half, 0), side(p, s * half, 1.02), 0.055).ball('#d8432f', side(p, s * half, 1.06), 0.075, 0)
      if (i % 8 === 4) build.bar('#a8957a', side(p, s * (half - 0.5), -2), side(p, s * (half - 0.5), -0.05), 0.2, 0.16, 6)
    }
    build.tri('#b7a184', side(p, half, -0.12), side(n, half, -0.12), side(n, -half, -0.12), side(p, -half, -0.12))
  })
  return build.done()
}
