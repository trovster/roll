import { Bone, BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, Skeleton, SphereGeometry, TubeGeometry, Uint16BufferAttribute, Uint32BufferAttribute, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { clamp, lerp } from '../sim/Noise.ts'

// The modelling helpers behind Peak Alpine Rush's skier. Shapes are built standing up straight and tied to one or two joints.

export type V3 = [number, number, number]
/** Each slot is one material, so choosing a colour never rebuilds anything. */
export const SLOTS = ['skin', 'hair', 'helmet', 'main', 'second', 'boots', 'wheels', 'plain', 'metal', 'eyes'] as const
export type Slot = typeof SLOTS[number]
/** A joint, or how a point is shared between two of them. */
export type Tie = string | ((x: number, y: number, z: number) => readonly [string, string, number])
/** Multiplies the slot's colour: a brightness, a colour, or either worked out from the position. */
export type Shade = number | string | V3 | ((x: number, y: number, z: number) => number | string | V3)
/** A point on something round: the angle (0 is the front, and it goes round to the skater's left), the height, and how far off the surface. */
export type Surface = (a: number, y: number, off?: number) => V3
export const TAU = Math.PI * 2
const { abs, cos, max, round, sign, sin } = Math
export const pow = (x: number, k: number) => sign(x) * abs(x) ** k
export const turned = (x = 0, y = 0, z = 0) => new Quaternion().setFromEuler(new Euler(x * TAU / 360, y * TAU / 360, z * TAU / 360, 'YXZ'))
const colours: Record<string, V3> = {}
const rgb = (c: number | string | V3): V3 => typeof c === 'number' ? [c, c, c] : typeof c === 'string' ? colours[c] ??= new Color(c).toArray() as V3 : c

/** Reads a table of [height, ...values] at a height. */
export function between(rows: readonly (readonly number[])[], y: number) {
  let j = 1
  while (j < rows.length - 1 && rows[j]![0]! < y) j++
  const a = rows[j - 1]!, b = rows[j]!, h = b[0] - a[0], t = clamp((y - a[0]) / h, 0, 1)
  // Monotone cubic sections keep the silhouette smooth through the control rings.
  const tangent = (m: number, n: number) => m * n <= 0 ? 0 : 2 * m * n / (m + n)
  return [1, 2, 3].map(i => {
    const prev = rows[j - 2], next = rows[j + 1], p = a[i] ?? 0, q = b[i] ?? 0, m = (q - p) / h
    const start = prev ? tangent((p - (prev[i] ?? 0)) / (a[0] - prev[0]), m) : m
    const end = next ? tangent(m, ((next[i] ?? 0) - q) / (next[0] - b[0])) : m
    return lerp(p, q, t * t * (3 - 2 * t)) + h * t * (1 - t) * lerp(start, -end, t)
  }) as V3
}
/** Cloth: a fine, uneven weave. */
export const cloth: Shade = (x, y, z) => 0.965 + 0.03 * sin(143 * x + 59 * y + 67 * z) + 0.02 * cos(457 * y - 67 * z)
export const rib: Shade = (_, y) => 0.93 + 0.07 * sin(y * 620)

export class Kit {
  private slots = Object.fromEntries(SLOTS.map(s => [s, { p: [] as number[], n: [] as number[], c: [] as number[], j: [] as number[], w: [] as number[], i: [] as number[] }])) as Record<Slot, Record<'p' | 'n' | 'c' | 'j' | 'w' | 'i', number[]>>
  private bones: { name: string; parent: string | null; at: V3 }[] = []
  private ids: Record<string, number> = {}

  bone(name: string, parent: string | null, ...at: V3) { this.ids[name] = this.bones.length; this.bones.push({ name, parent, at }) }

  add(slot: Slot, tie: Tie, shade: Shade, geometry: BufferGeometry) {
    if (!geometry.attributes.normal) geometry.computeVertexNormals()
    const g = this.slots[slot], start = g.p.length / 3, { position: p, normal: n } = geometry.attributes as Record<string, Float32BufferAttribute>
    for (let i = 0; i < p!.count; i++) {
      const x = p!.getX(i), y = p!.getY(i), z = p!.getZ(i), [a, b, t] = typeof tie === 'string' ? [tie, tie, 0] as const : tie(x, y, z)
      const ja = this.ids[a], jb = this.ids[b]
      if (ja === undefined || jb === undefined) throw new Error(`No joint ${a} or ${b}`)
      const nx = n!.getX(i), ny = n!.getY(i), nz = n!.getZ(i)
      g.p.push(x, y, z); if (nx * nx + ny * ny + nz * nz < 1e-3) g.n.push(0, 1, 0); else g.n.push(nx, ny, nz)
      g.c.push(...rgb(typeof shade === 'function' ? shade(x, y, z) : shade)); g.j.push(ja, jb, 0, 0); g.w.push(1 - t, t, 0, 0)
    }
    if (geometry.index) for (const i of geometry.index.array) g.i.push(i + start); else for (let i = 0; i < p!.count; i++) g.i.push(i + start)
  }
  ball(slot: Slot, tie: Tie, shade: Shade, at: V3, r: V3, turn = turned(), n = 14) {
    this.add(slot, tie, shade, new SphereGeometry(1, n, max(5, round(n * 0.65))).scale(...r).applyQuaternion(turn).translate(...at))
  }
  box(slot: Slot, tie: Tie, shade: Shade, at: V3, size: V3, corner = 0.003, turn = turned()) {
    this.add(slot, tie, shade, (corner ? new RoundedBoxGeometry(...size, 1, corner) : new BoxGeometry(...size)).applyQuaternion(turn).translate(...at))
  }
  line(slot: Slot, tie: Tie, shade: Shade, points: V3[], r: number, { n = 6, loop = false, steps = points.length * 2 } = {}) {
    this.add(slot, tie, shade, new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p)), loop), max(3, steps), r, n, loop))
  }
  /** A tapered sweep, with a radius at each control point. */
  sweep(slot: Slot, tie: Tie, shade: Shade, path: [number, number, number, number][], n = 8, steps = path.length * 3) {
    const curve = new CatmullRomCurve3(path.map(([x, y, z]) => new Vector3(x, y, z)))
    const { normals, binormals } = curve.computeFrenetFrames(steps, false)
    const rings = Array.from({ length: steps + 1 }, (_, i) => {
      const v = i / steps, t = curve.getUtoTmapping(v, 0) * (path.length - 1), j = Math.min(Math.floor(t), path.length - 2)
      return { point: curve.getPointAt(v), radius: lerp(path[j][3], path[j + 1][3], t - j) }
    })
    this.grid(slot, tie, shade, n, steps, (u, v) => {
      const i = round(v * steps), { point, radius } = rings[i]
      return point.clone().addScaledVector(normals[i], radius * cos(TAU * u)).addScaledVector(binormals[i], radius * sin(TAU * u)).toArray()
    }, { round: true })
  }
  rod(slot: Slot, tie: Tie, shade: Shade, from: V3, to: V3, r: number, R = r, n = 12) {
    const a = new Vector3(...from), b = new Vector3(...to), way = b.clone().sub(a), l = way.length()
    this.add(slot, tie, shade, new CylinderGeometry(R, r, l, n).applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.divideScalar(l))).translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2))
  }
  /** A sheet of nu × nv panels. `round` joins its sides together. */
  grid(slot: Slot, tie: Tie, shade: Shade, nu: number, nv: number, at: (u: number, v: number) => V3, { round: loop = false, flip = false } = {}) {
    const p: number[] = [], index: number[] = [], across = nu + (loop ? 0 : 1)
    for (let j = 0; j <= nv; j++) for (let i = 0; i < across; i++) {
      p.push(...at(i / nu, j / nv))
      if (i < nu && j < nv) { const a = j * across + i, b = j * across + (i + 1) % across; index.push(...(flip ? [a, a + across, b, b, a + across, b + across] : [a, b, a + across, b, b + across, a + across])) }
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals()
    this.add(slot, tie, shade, g)
  }
  /** Clothing: covers a surface from one height to another, `off` it, and tucks in at both ends so that you never see inside. The hem can vary with the angle. */
  wear(slot: Slot, tie: Tie, shade: Shade, on: Surface, y0: number | ((a: number) => number), y1: number, off: number | ((y: number, a: number) => number), { creases = 0, nu = 30, nv = max(3, round((y1 - (typeof y0 === 'number' ? y0 : y0(0))) / 0.021)), tuck = 0.8 } = {}) {
    const low = typeof y0 === 'number' ? () => y0 : y0
    if (!tuck) return this.grid(slot, tie, shade, nu, nv, (u, v) => on(u * TAU, lerp(low(u * TAU), y1, v), typeof off === 'number' ? off : off(lerp(low(u * TAU), y1, v), u * TAU)), { round: true })
    this.grid(slot, tie, shade, nu, nv + 2, (u, v) => {
      const k = v * (nv + 2), a = u * TAU, end = k < 0.5 || k > nv + 1.5, y = lerp(low(a), y1, clamp((k - 1) / nv, 0, 1)), o = typeof off === 'number' ? off : off(y, a)
      const fold = creases * (0.47 * sin(7 * a + y * 25) + 0.31 * cos(13 * a - y * 16) + 0.66 * sin(93 * y + 3 * cos(3 * a + 14 * y) + sin(7 * a)))
      return on(a, y, end ? o * (1 - tuck) : o + fold)
    }, { round: true })
  }
  /** A band that follows a surface part of the way round. */
  strip(slot: Slot, tie: Tie, shade: Shade, on: Surface, from: number, to: number, y: number | ((a: number) => number), tall: number, off: number, nu = 30, nv = 3) {
    this.grid(slot, tie, shade, nu, nv, (u, v) => { const a = lerp(from, to, u); return on(a, (typeof y === 'number' ? y : y(a)) + v * tall, off) })
  }

  /** One mesh, with a group for each slot, and the joints that move it. */
  build() {
    const p: number[] = [], n: number[] = [], c: number[] = [], j: number[] = [], w: number[] = [], index: number[] = [], geometry = new BufferGeometry()
    SLOTS.forEach((slot, material) => {
      const g = this.slots[slot], start = p.length / 3, first = index.length
      if (!g.i.length) return
      for (const [to, from] of [[p, g.p], [n, g.n], [c, g.c], [j, g.j], [w, g.w]] as const) for (const v of from) to.push(v)
      for (const i of g.i) index.push(i + start)
      geometry.addGroup(first, g.i.length, material)
    })
    geometry.setAttribute('position', new Float32BufferAttribute(p, 3)); geometry.setAttribute('normal', new Float32BufferAttribute(n, 3)); geometry.setAttribute('color', new Float32BufferAttribute(c, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(j, 4)); geometry.setAttribute('skinWeight', new Float32BufferAttribute(w, 4))
    geometry.setIndex(new Uint32BufferAttribute(index, 1))
    const bones: Record<string, Bone> = {}
    for (const { name, parent, at } of this.bones) {
      const bone = bones[name] = new Bone(), from = this.bones.find(b => b.name === parent)
      bone.name = name; bone.position.set(at[0] - (from?.at[0] ?? 0), at[1] - (from?.at[1] ?? 0), at[2] - (from?.at[2] ?? 0))
      if (parent) bones[parent]!.add(bone)
    }
    return { geometry, bones, skeleton: new Skeleton(Object.values(bones), this.bones.map(b => new Matrix4().makeTranslation(-b.at[0], -b.at[1], -b.at[2]))) }
  }
}
