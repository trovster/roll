import { BufferGeometry, CylinderGeometry, Float32BufferAttribute } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { lerp, smooth } from '../sim/Noise.ts'
import { HIP, TALL, figure, sideOf } from './Body.ts'
import type { BodyId } from './Body.ts'
import { TAU, between, pow, turned } from './Kit.ts'
import type { Kit, Tie, V3 } from './Kit.ts'

const { cos, sin } = Math
export const SKATE_IDS = ['inline', 'quad'] as const
export type SkateId = typeof SKATE_IDS[number]
/** How far the sole is off the ground, and where the wheels are, from the middle of the foot. */
export const SKATES: Record<SkateId, { name: string; lift: number; radius: number; width: number; wheels: V3[] }> = {
  inline: { name: 'Inline', lift: 0.104, radius: 0.0375, width: 0.024, wheels: [-0.117, -0.039, 0.039, 0.117].map(z => [0, -0.104 + 0.0375, z + 0.018] as V3) },
  quad: { name: 'Quads', lift: 0.096, radius: 0.031, width: 0.034, wheels: [[-1, -0.074], [1, -0.074], [-1, 0.108], [1, 0.108]].map(([s, z]) => [s! * 0.045, -0.096 + 0.031, z!] as V3) },
}
/** How high the top of each boot is, so socks and trousers know where to stop. */
export const CUFF: Record<SkateId, number> = { inline: 0.262, quad: 0.232 }

/** The shape of a boot's foot, along its length: half its width, and its height. */
const FOOT = [[-0.097, 0.0008, 0.045], [-0.094, 0.014, 0.06], [-0.085, 0.032, 0.088], [-0.055, 0.041, 0.112], [-0.01, 0.041, 0.112], [0.035, 0.044, 0.092], [0.085, 0.049, 0.068], [0.13, 0.046, 0.054], [0.163, 0.032, 0.043], [0.174, 0.016, 0.033], [0.178, 0.0008, 0.02]] as const

export function skates(kit: Kit, id: BodyId, kind: SkateId) {
  const leg = figure(id).leg(1)
  for (const side of [1, -1] as const) {
    const foot = 'Foot' + sideOf(side), x = side * HIP, quad = kind === 'quad', fat = quad ? 0 : 0.0045
    const sole = (t: number, a: number, off = 0): V3 => { const z = lerp(-0.097, 0.178, t), [w, h] = between(FOOT, z); return [x + (w + fat + off) * pow(sin(a), 0.72), Math.max(0, h / 2 + (h / 2 + fat + off) * pow(cos(a), 0.8)), z + (z > 0 ? off + fat : -off - fat)] }
    kit.grid('boots', foot, 1, 24, 22, (u, v) => sole(0.5 - Math.cos(v * Math.PI) / 2, u * TAU), { round: true, flip: true })
    // The cuff follows the shin and the foot follows the ankle, so that the boot flexes instead of poking through a trouser leg.
    const boot: Tie = (_, y) => [foot, 'Shin' + sideOf(side), smooth(0.09, 0.24, y)]
    const cuff = CUFF[kind], shaft = (a: number, y: number, off = 0): V3 => { const [px, , pz] = leg(a, y, 0), grow = quad ? 0.0145 : 0.016; const lean = quad ? 0 : (y - 0.1) * 0.09; return [side * HIP + (px - HIP) * 1 + (grow + off) * sin(a), y, pz * 1.02 + lean + (grow + off) * cos(a) - 0.004] }
    kit.wear('boots', boot, 1, shaft, 0.062, cuff - (quad ? 0 : 0.012), quad ? 0.001 : (_, a) => 0.001 + 0.004 * smooth(-0.2, -1, cos(a)), { nu: 26, tuck: 6 })
    kit.wear('plain', boot, '#23272f', shaft, cuff - 0.02, cuff + 0.012, quad ? 0.0032 : -0.003, { nu: 26, nv: 3, tuck: 3 })
    if (quad) {
      // Laces up the front, a stitched toe, a stacked heel, plates and trucks.
      const up = (t: number): V3 => { if (t < 0.45) { const p = sole(lerp(0.78, 0.44, t / 0.45), 0, 0.003); return p } const y = lerp(0.1, cuff - 0.02, (t - 0.45) / 0.55), p = shaft(0, y, 0.005); return p }
      for (let i = 0; i < 8; i++) for (const s of [1, -1]) { const a = up(i / 8), b = up((i + 0.9) / 8), w = 0.0155; kit.line('plain', boot, '#fff8ee', [[x + s * w, a[1] - 0.004, a[2] - 0.003], [x, (a[1] + b[1]) / 2 + 0.0015, (a[2] + b[2]) / 2 + 0.0022], [x - s * w, b[1] - 0.004, b[2] - 0.003]], 0.0026, { n: 5, steps: 6 }) }
      const bow = up(0.99)
      for (const s of [1, -1]) kit.line('plain', boot, '#fff8ee', [[x, bow[1], bow[2] + 0.004], [x + s * 0.024, bow[1] + 0.011, bow[2] + 0.012], [x + s * 0.034, bow[1] - 0.004, bow[2] + 0.012], [x, bow[1], bow[2] + 0.004]], 0.0024, { n: 5, steps: 12 })
      kit.box('plain', foot, '#4a3428', [x, -0.004, 0.042], [0.088, 0.013, 0.262], 0.005)
      kit.box('plain', foot, '#4a3428', [x, -0.022, -0.056], [0.07, 0.03, 0.068], 0.006)
      kit.box('metal', foot, '#c8ced6', [x, -0.022, 0.03], [0.044, 0.01, 0.22], 0.003)
      for (const z of [-0.074, 0.108]) { kit.rod('metal', foot, '#c8ced6', [x - 0.05, -0.065, z], [x + 0.05, -0.065, z], 0.0062); kit.box('metal', foot, '#aab2bd', [x, -0.045, z], [0.036, 0.034, 0.03], 0.006); kit.ball('wheels', foot, 0.92, [x, -0.036, z + (z > 0 ? -0.024 : 0.024)], [0.013, 0.013, 0.013], turned(), 10) }
      kit.rod('metal', foot, '#aab2bd', [x, -0.016, 0.158], [x, -0.04, 0.174], 0.008)
      kit.ball('wheels', foot, 1, [x, -0.047, 0.178], [0.023, 0.018, 0.021], turned(-24), 14)
    } else {
      // A moulded shell with a hinged cuff, a buckle, a strap over the instep, and a frame for four wheels in a row.
      kit.strip('boots', boot, 0.8, shaft, -2.2, 2.2, 0.15, 0.012, 0.0055, 26)
      for (const [y, tall] of [[0.212, 0.019], [0.118, 0.017]] as const) {
        kit.strip('plain', boot, '#23272f', shaft, -1.7, 1.7, y, tall, y > 0.15 ? 0.009 : 0.014, 26)
        kit.box('metal', boot, '#d5dae1', shaft(side * 1.05, y + tall / 2, y > 0.15 ? 0.0105 : 0.0155), [0.034, 0.02, 0.007], 0.002, turned(0, side * 58))
      }
      const [px, py, pz] = sole(0.5, 0, 0.004)
      kit.line('plain', foot, '#23272f', [[x - 0.047, 0.045, 0.036], [px - 0.028, py - 0.008, pz], [px, py, pz], [px + 0.028, py - 0.008, pz], [x + 0.047, 0.045, 0.036]], 0.0068, { n: 6, steps: 14 })
      for (const s of [1, -1]) kit.ball('metal', boot, '#d5dae1', shaft(s * Math.PI / 2, 0.105, 0.006), [0.004, 0.011, 0.011], turned(), 10)
      kit.box('plain', foot, '#2b3038', [x, -0.006, 0.035], [0.082, 0.014, 0.258], 0.006)
      for (const s of [1, -1]) kit.grid('metal', foot, '#e3e7ec', 14, 3, (u, v) => { const t = u * 2 - 1, z = 0.018 + t * lerp(0.118, 0.137, v), arch = 0.011 * (1 - t * t) ** 2; return [x + s * lerp(0.03, 0.0165, v ** 0.6), lerp(-0.012, -0.07 + arch, v), z] }, { flip: s > 0 })
      for (const z of SKATES.inline.wheels.map(w => w[2])) kit.rod('metal', foot, '#8f99a6', [x - 0.0195, -0.0665, z], [x + 0.0195, -0.0665, z], 0.0062, 0.0062, 8)
      kit.box('metal', foot, '#c2c9d2', [x, -0.02, 0.018], [0.05, 0.018, 0.215], 0.004)
    }
    // A pull tab at the back, in the second colour.
    kit.line('second', boot, 1, [shaft(Math.PI, cuff - 0.03, 0.003), shaft(Math.PI, cuff + 0.012, 0.011), shaft(Math.PI, cuff + 0.02, 0.002)], 0.0044, { n: 6, steps: 8 })
  }
}

/** One wheel, lying on its axle along x: a rounded tyre and a spoked hub, so that you can see it turn. */
export function wheel(kind: SkateId) {
  const { radius: r, width: w } = SKATES[kind], parts: BufferGeometry[] = []
  const paint = (g: BufferGeometry, v: number) => { g.setAttribute('color', new Float32BufferAttribute(new Float32Array(g.attributes.position!.count * 3).fill(v), 3)); g.deleteAttribute('uv'); parts.push(g.index ? g.toNonIndexed() : g) }
  const rounded = kind === 'inline' ? [[0.55, 1], [0.8, 0.98], [0.95, 0.72], [1, 0.28]] : [[0.5, 1], [0.86, 1], [0.97, 0.86], [1, 0.6]]
  const profile = [...rounded.map(([a, b]) => [a! * r, b! * w / 2]), ...rounded.toReversed().map(([a, b]) => [a! * r, -b! * w / 2])], p: number[] = [], n = 22
  for (let i = 0; i < n; i++) for (let j = 0; j < profile.length - 1; j++) {
    const at = (k: number, q: number) => { const [rad, x] = profile[q]!, a = k / n * TAU; return [x!, rad! * cos(a), rad! * sin(a)] }
    p.push(...at(i, j), ...at(i + 1, j), ...at(i, j + 1), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j + 1))
  }
  const tyre = new BufferGeometry(); tyre.setAttribute('position', new Float32BufferAttribute(p, 3)); tyre.computeVertexNormals(); paint(tyre, 1)
  paint(new CylinderGeometry(r * 0.56, r * 0.56, w * 0.82, 16).rotateZ(Math.PI / 2), 0.3)
  for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; paint(new CylinderGeometry(r * 0.085, r * 0.085, w * 0.94, 6).rotateZ(Math.PI / 2).translate(0, cos(a) * r * 0.36, sin(a) * r * 0.36), 1.5) }
  paint(new CylinderGeometry(r * 0.16, r * 0.16, w * 1.02, 10).rotateZ(Math.PI / 2), 1.2)
  return mergeGeometries(parts)
}
export const ANKLE = TALL.ankle
