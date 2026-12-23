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

export function skates(kit: Kit, id: BodyId, kind: SkateId, covered = false) {
  const leg = figure(id).leg(1)
  for (const side of [1, -1] as const) {
    const foot = 'Foot' + sideOf(side),
      x = side * HIP,
      quad = kind === 'quad',
      fat = quad ? 0 : 0.0045
    // Last, toe bumper and layered sole all follow the same footprint.
    const sole = (t: number, a: number, off = 0): V3 => {
      const z = lerp(-0.097, 0.178, t),
        [w, h] = between(FOOT, z)
      const width = w * (1 + fat * 25) + off
      return [x + width * pow(sin(a), 0.78), 0.004 + (h + fat) * (0.5 + 0.5 * pow(cos(a), 0.84)) + off * cos(a), z]
    }
    kit.grid('boots', foot, 1, 28, 30, (u, v) => sole(0.001 + 0.998 * (0.5 - 0.5 * cos(v * Math.PI)), u * TAU), { round: true, flip: true })
    const outsole = (a: number, y: number, off = 0): V3 => {
      const t = 0.5 + 0.5 * cos(a),
        [w] = between(FOOT, lerp(-0.097, 0.178, t))
      const across = Math.abs(sin(a)) < 1e-5 ? 0 : Math.sign(sin(a)) * (w * (1 + fat * 25) + 0.001)
      return [x + across + off * sin(a), y, 0.04 + (0.1375 + off) * cos(a)]
    }
    kit.wear('plain', foot, quad ? '#543832' : '#212534', outsole, -0.009, 0.012, 0.004, { nu: 48, nv: 3, tuck: 7 })
    kit.strip('plain', foot, quad ? '#e0a56a' : '#454d5c', outsole, 0, TAU, 0.001, 0.003, 0.005, 48, 1)
    kit.grid(quad ? 'boots' : 'plain', foot, quad ? 0.86 : '#353b49', 24, 10, (u, v) => {
      const a = (u - 0.5) * 5.5
      return sole(lerp(0.84 - 0.05 * sin(a) ** 2, 1, v), a, 0.0035)
    })
    // Close the rounded toe and heel where the longitudinal sections meet.
    for (const t of [0, 1]) {
      const [, , z] = sole(t, 0)
      const h = sole(t, 0)[1]
      kit.ball(!quad ? 'plain' : 'boots', foot, !quad ? '#353b49' : 0.85, [x, h / 2, z], [t ? 0.01 : 0.007, h / 2 + 0.004, 0.003], turned(), 12)
    }
    // Padded tongue and cuff flex with the ankle. The collar turns in toward the sock.
    const boot: Tie = (_, y) => [foot, 'Shin' + sideOf(side), smooth(0.083, 0.208, y)]
    const cuff = CUFF[kind],
      shaft = (a: number, y: number, off = 0): V3 => {
        const [px, , pz] = leg(a, y)
        const grow = (quad ? 0.012 : 0.016) + 0.005 * smooth(0.16, 0.08, y)
        return [x + px - HIP + (grow + off) * sin(a), y, pz + (grow + off) * cos(a) - 0.006]
      }
    kit.wear('boots', boot, 1, shaft, 0.059, cuff - 0.012, 0.002, { nu: 28, tuck: 7 })
    kit.wear('plain', boot, '#272932', shaft, cuff - 0.029, cuff + 0.008, 0.004, { nu: 32, nv: 5, tuck: 6 })
    kit.wear('boots', boot, 0.81, shaft, cuff - 0.033, cuff - 0.021, 0.006, { nu: 32 })
    kit.strip('plain', boot, quad ? '#70433a' : '#343947', shaft, -0.43, 0.43, 0.088, cuff - 0.082, 0.005, 12, 12)
    // Pairs of eyelets either side of the tongue with crossing laces.
    const lace = (i: number, s: number): V3 => {
      if (i < 4) return sole(0.81 - 0.071 * i, 0.36 * s, 0.003)
      return shaft(0.345 * s, 0.109 + (i - 4) * 0.022, 0.007)
    }
    for (let i = 0; i < (quad ? (covered ? 7 : 9) : 5); i++)
      for (const s of [1, -1]) {
        const a = lace(i, s),
          b = lace(i + 1, -s)
        kit.ball('metal', boot, '#ccced4', a, [0.0045, 0.0045, 0.0045], turned(), 8)
        kit.line('plain', boot, quad ? '#fff9e9' : '#222632', [a, [x, (a[1] + b[1]) / 2 + 0.004, (a[2] + b[2]) / 2 + 0.003], b], 0.0026, {
          n: 5,
          steps: 5,
        })
      }
    if (quad) {
      // The bow sits just below the leg warmers on quads.
      const bow = lace(covered ? 7 : 9, 0)
      for (const s of [1, -1])
        kit.line(
          'plain',
          boot,
          '#fff8ee',
          [
            [x, bow[1], bow[2] + 0.004],
            [x + s * 0.024, bow[1] + 0.011, bow[2] + 0.012],
            [x + s * 0.034, bow[1] - 0.004, bow[2] + 0.012],
            [x, bow[1], bow[2] + 0.004],
          ],
          0.0024,
          { n: 5, steps: 12 },
        )
      kit.box('plain', foot, '#4a3428', [x, -0.022, -0.056], [0.07, 0.03, 0.068], 0.006)
      kit.box('metal', foot, '#c8ced6', [x, -0.022, 0.03], [0.044, 0.01, 0.22], 0.003)
      for (const z of [-0.074, 0.108]) {
        kit.rod('metal', foot, '#c8ced6', [x - 0.05, -0.065, z], [x + 0.05, -0.065, z], 0.0062)
        kit.box('metal', foot, '#aab2bd', [x, -0.045, z], [0.036, 0.034, 0.03], 0.006)
        kit.ball('wheels', foot, 0.92, [x, -0.036, z + (z > 0 ? -0.024 : 0.024)], [0.013, 0.013, 0.013], turned(), 10)
      }
      kit.rod('metal', foot, '#aab2bd', [x, -0.016, 0.158], [x, -0.04, 0.174], 0.008)
      kit.ball('wheels', foot, 1, [x, -0.047, 0.178], [0.023, 0.018, 0.021], turned(-24), 14)
    } else {
      // Heel counter, two articulated side wings and the pivot bolts.
      kit.strip('plain', boot, '#2c303a', shaft, 0.83, TAU - 0.83, 0.056, 0.063, 0.006, 30, 7)
      kit.grid('plain', foot, '#2c303a', 22, 8, (u, v) => {
        const a = lerp(0.91, TAU - 0.91, u)
        return sole(0.012 + 0.32 * v, a, 0.0025)
      })
      kit.strip('boots', boot, 0.74, shaft, 2.42, TAU - 2.42, 0.08, 0.112, 0.01, 10, 10)
      for (const s of [1, -1]) {
        kit.grid(
          'boots',
          boot,
          0.86,
          12,
          10,
          (u, v) => {
            const a = s * lerp(1.12, 2.86, u)
            return shaft(a, lerp(0.105 + 0.039 * u, 0.22 + 0.012 * u, v), 0.009)
          },
          { flip: s < 0 },
        )
        for (const [r, o, color] of [
          [0.019, 0.009, '#242733'],
          [0.012, 0.014, '#cdd2d6'],
          [0.005, 0.018, '#343746'],
        ] as const) {
          kit.rod('plain', boot, color, shaft(s * 1.58, 0.112, o - 0.005), shaft(s * 1.58, 0.112, o), r, r, 16)
        }
        kit.grid(
          'plain',
          foot,
          '#323646',
          16,
          4,
          (u, v) => {
            const a = s * lerp(0.91, 2.4, v)
            return sole(lerp(0.27, 0.865, u), a, 0.0028)
          },
          { flip: s > 0 },
        )
        kit.grid('boots', foot, 0.64, 14, 3, (u, v) => sole(lerp(0.29, 0.74, u), s * (1 + u * 0.7 + 0.36 * v), 0.004), { flip: s > 0 })
      }
      for (const upper of [true, false]) {
        const height = (a: number) => (upper ? 0.185 + 0.006 * cos(a) : 0.118 + 0.018 * cos(a))
        kit.wear('plain', boot, '#202430', (a, y, o = 0) => shaft(a, height(a) + y, o), 0, 0.029, 0.014, { nu: 36, nv: 3 })
        kit.strip('boots', boot, 0.73, shaft, -1.85, 1.85, a => height(a) + 0.005, 0.019, 0.015, 30)
        const at = shaft(side * 1.06, height(1.06) + 0.014, 0.019)
        kit.box('plain', boot, '#1a1e29', at, [0.041, 0.032, 0.011], 0.004, turned(0, side * 60))
        kit.box('metal', boot, '#dde2e5', shaft(side * 1.06, at[1], 0.026), [0.027, 0.02, 0.007], 0.003, turned(0, side * 60))
      }
      // Open alloy frame, with two trusses and a cap at each axle.
      kit.box('metal', foot, '#89919f', [x, -0.018, 0.018], [0.054, 0.02, 0.238], 0.004)
      for (const s of [1, -1]) {
        const rail = x + s * 0.0175
        for (const [i, [, y, z]] of SKATES.inline.wheels.entries()) {
          for (const d of [-1, 1]) {
            const out = (i === 0 && d === -1) || (i === 3 && d === 1)
            kit.rod('metal', foot, '#c6ccd7', [rail, y, z], [rail, -0.019, z + d * (out ? 0 : 0.039)], 0.008, 0.009, 8)
          }
          kit.rod('plain', foot, '#282d39', [rail, y, z], [rail + s * 0.009, y, z], 0.012, 0.012, 14)
          kit.rod('metal', foot, '#eff1f2', [rail + s * 0.009, y, z], [rail + s * 0.012, y, z], 0.007, 0.006, 10)
          if (i > 0) kit.rod('metal', foot, '#adb7c6', [rail, y + 0.004, z], [rail, y + 0.004, z - 0.078], 0.005, 0.005, 8)
        }
      }
    }
    // A pull tab at the back, in the second colour.
    if (!covered)
      kit.line(
        'second',
        boot,
        1,
        [shaft(Math.PI, cuff - 0.03, 0.003), shaft(Math.PI, cuff + 0.012, 0.011), shaft(Math.PI, cuff + 0.02, 0.002)],
        0.0044,
        { n: 6, steps: 8 },
      )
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
