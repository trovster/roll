import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { TAU, between, pow, turned } from './Kit.ts'
import type { Kit, Shade, Surface, Tie, V3 } from './Kit.ts'

const { abs, asin, cos, sin } = Math
export const BODY_IDS = ['woman', 'man'] as const
export type BodyId = typeof BODY_IDS[number]

/** Heights of the joints, standing barefoot. Both bodies share them, and so share every movement. */
export const TALL = { ankle: 0.085, knee: 0.49, hip: 0.9, pelvis: 0.95, spine: 1.04, chest: 1.22, wrist: 0.905, elbow: 1.155, shoulder: 1.425, neck: 1.5, head: 1.575 } as const
export const HIP = 0.09
export const SHOULDER: Record<BodyId, number> = { woman: 0.158, man: 0.19 }
export const SCALE: Record<BodyId, number> = { woman: 0.955, man: 1 }

/** Height, then half the width, half the depth, and how far forward. */
type Rows = readonly (readonly number[])[]
const TORSO: Record<BodyId, Rows> = {
  woman: [[0.8, 0.12, 0.092, -0.012], [0.86, 0.156, 0.112, -0.014], [0.92, 0.168, 0.118, -0.014], [1, 0.146, 0.1, -0.004], [1.08, 0.119, 0.086, 0.003], [1.17, 0.13, 0.092, 0.006], [1.27, 0.148, 0.114, 0.016], [1.35, 0.153, 0.102, 0.007], [1.4, 0.156, 0.088, -0.002], [1.435, 0.15, 0.076, -0.007], [1.462, 0.114, 0.064, -0.009], [1.485, 0.064, 0.053, -0.008], [1.5, 0.05, 0.05, -0.006]],
  man: [[0.8, 0.12, 0.09, -0.01], [0.86, 0.148, 0.106, -0.01], [0.92, 0.158, 0.114, -0.01], [1, 0.15, 0.106, -0.002], [1.08, 0.143, 0.1, 0.004], [1.17, 0.157, 0.106, 0.005], [1.27, 0.178, 0.118, 0.006], [1.35, 0.187, 0.115, 0.001], [1.4, 0.189, 0.1, -0.005], [1.435, 0.182, 0.087, -0.009], [1.462, 0.139, 0.074, -0.011], [1.485, 0.078, 0.062, -0.009], [1.5, 0.06, 0.058, -0.007]],
}
const LEG: Record<BodyId, Rows> = {
  woman: [[0.05, 0.034, 0.042], [0.1, 0.034, 0.041], [0.16, 0.036, 0.043, -0.002], [0.26, 0.048, 0.056, -0.008], [0.33, 0.051, 0.061, -0.009], [0.42, 0.046, 0.052, -0.003], [0.49, 0.048, 0.054, 0.005], [0.56, 0.054, 0.06, 0.003], [0.68, 0.069, 0.075, 0.001], [0.77, 0.079, 0.087, -0.003], [0.83, 0.083, 0.098, -0.013], [0.885, 0.083, 0.106, -0.022], [0.94, 0.074, 0.094, -0.022], [0.975, 0.04, 0.05, -0.02]],
  man: [[0.05, 0.037, 0.044], [0.1, 0.037, 0.043], [0.16, 0.039, 0.047, -0.002], [0.26, 0.054, 0.063, -0.009], [0.33, 0.057, 0.067, -0.01], [0.42, 0.051, 0.056, -0.003], [0.49, 0.053, 0.059, 0.005], [0.56, 0.059, 0.065, 0.003], [0.68, 0.072, 0.079, 0.001], [0.77, 0.079, 0.087, -0.002], [0.83, 0.081, 0.095, -0.01], [0.885, 0.081, 0.101, -0.017], [0.94, 0.072, 0.09, -0.017], [0.975, 0.04, 0.05, -0.015]],
}
const ARM: Rows = [[0.87, 0.021, 0.031], [0.9, 0.0235, 0.03], [0.93, 0.026, 0.031], [1.02, 0.036, 0.038], [1.1, 0.041, 0.042], [1.155, 0.039, 0.041], [1.22, 0.044, 0.046], [1.3, 0.049, 0.052], [1.36, 0.052, 0.057], [1.4, 0.05, 0.055], [1.426, 0.04, 0.045], [1.441, 0.022, 0.026], [1.447, 0.002, 0.003]]
const SKULL: Rows = [[1.556, 0.014, 0.016, 0.056], [1.565, 0.034, 0.034, 0.044], [1.585, 0.053, 0.056, 0.028], [1.61, 0.066, 0.075, 0.015], [1.645, 0.075, 0.09, 0.005], [1.69, 0.08, 0.095, 0.002], [1.73, 0.081, 0.097, -0.002], [1.765, 0.074, 0.088, -0.006], [1.79, 0.054, 0.064, -0.008], [1.805, 0.02, 0.025, -0.008], [1.807, 0.001, 0.001, -0.008]]

/** Everything clothes need to know about the body under them. */
export interface Figure {
  id: BodyId
  torso: Surface
  leg(side: 1 | -1): Surface
  arm(side: 1 | -1): Surface
  tie: { torso: Tie; leg(side: 1 | -1): Tie; arm(side: 1 | -1): Tie }
}
export const sideOf = (side: 1 | -1) => side > 0 ? '_L' : '_R'

export function figure(id: BodyId): Figure {
  const slim = id === 'woman' ? 0.85 : 1
  const round = (rows: Rows, x = 0, k = 1, wide = 1): Surface => (a, y, off = 0) => { const [rx, rz, oz] = between(rows, y); return [x + (rx * wide + off) * pow(sin(a), k), y, oz + (rz * wide + off) * pow(cos(a), k)] }
  return {
    id, torso: round(TORSO[id], 0, 0.9), leg: side => round(LEG[id], side * HIP), arm: side => round(ARM, side * SHOULDER[id], 1, slim),
    tie: {
      torso: (_, y) => y < 1.13 ? ['Pelvis', 'Spine', smooth(0.92, 1.1, y)] : ['Spine', 'Chest', smooth(1.13, 1.31, y)],
      leg: side => { const s = sideOf(side); return (_, y) => y > 0.8 ? ['Thigh' + s, 'Pelvis', 0.5 * smooth(0.82, 0.96, y)] : y > 0.25 ? ['Shin' + s, 'Thigh' + s, smooth(0.41, 0.57, y)] : ['Foot' + s, 'Shin' + s, smooth(0.05, 0.15, y)] },
      arm: side => { const s = sideOf(side); return (_, y) => y > 1.3 ? ['Arm' + s, 'Chest', 0.72 * smooth(1.34, 1.455, y)] : y > 1 ? ['Elbow' + s, 'Arm' + s, smooth(1.095, 1.215, y)] : ['Hand' + s, 'Elbow' + s, smooth(0.88, 0.93, y)] },
    },
  }
}

export function joints(kit: Kit, id: BodyId) {
  const T = TALL
  kit.bone('Root', null, 0, 0, 0); kit.bone('Pelvis', 'Root', 0, T.pelvis, 0); kit.bone('Spine', 'Pelvis', 0, T.spine, 0); kit.bone('Chest', 'Spine', 0, T.chest, 0)
  kit.bone('Neck', 'Chest', 0, T.neck, -0.004); kit.bone('Head', 'Neck', 0, T.head, 0.002)
  kit.bone('Eyes', 'Head', 0, 1.683, 0.088); kit.bone('Mouth', 'Head', 0, 1.615, 0.08); kit.bone('Hair', 'Head', 0, 1.665, -0.1); kit.bone('Tie', 'Chest', 0, 1.46, 0.09)
  for (const side of [1, -1] as const) {
    const s = sideOf(side), x = side * SHOULDER[id]
    kit.bone('Arm' + s, 'Chest', x, T.shoulder, 0); kit.bone('Elbow' + s, 'Arm' + s, x, T.elbow, 0); kit.bone('Hand' + s, 'Elbow' + s, x, T.wrist, 0)
    kit.bone('Thigh' + s, 'Pelvis', side * HIP, T.hip, 0); kit.bone('Shin' + s, 'Thigh' + s, side * HIP, T.knee, 0); kit.bone('Foot' + s, 'Shin' + s, side * HIP, T.ankle, 0)
  }
}

/** Bare skin between two heights. Skin under clothing is never built, so it can't poke through. */
export function skin(kit: Kit, f: Figure, part: 'arm' | 'leg', y0: number, y1: number) {
  for (const side of [1, -1] as const) kit.wear('skin', f.tie[part](side), 1, f[part](side), y0, y1, 0, { nu: 22, tuck: 0 })
}
/** The seat of anything worn below the waist. */
export function seat(kit: Kit, f: Figure, slot: 'main' | 'second' | 'plain', shade: Shade, top: number, off: number, creases = 0) {
  kit.wear(slot, f.tie.torso, shade, f.torso, 0.805, top, off, { creases, nu: 36 })
  kit.ball(slot, 'Pelvis', shade, [0, 0.83, -0.012], [0.105 + off, 0.06, 0.09 + off], turned(), 20)
  // Fills the small of the back and the crease between the legs.
  kit.ball(slot, 'Pelvis', shade, [0, 0.9, -0.045], [0.1 + off, 0.085, 0.077 + off], turned(), 20)
}

export function hands(kit: Kit, id: BodyId, gloves: 'none' | 'gloves' | 'guards' = 'none') {
  const k = id === 'woman' ? 0.88 : 1
  for (const side of [1, -1] as const) {
    const x = side * SHOULDER[id], hand = 'Hand' + sideOf(side), slot = gloves === 'gloves' ? 'second' : 'skin', fat = gloves === 'gloves' ? 1.14 : 1, shade: Shade = gloves === 'gloves' ? 0.8 : 1
    // Palms face in. The fingers curl a little, as they do when nothing is being held.
    kit.ball(slot, hand, shade, [x, 0.858, 0.004], [0.0175 * k * fat, 0.052 * k, 0.036 * k * fat], turned(), 16)
    for (let i = 0; i < 4; i++) {
      const z = (0.03 - i * 0.0175) * k, l = [0.066, 0.074, 0.069, 0.054][i]! * k
      kit.line(slot, hand, shade, [[x, 0.836, z], [x - side * 0.004, 0.836 - l * 0.55, z * 1.04], [x - side * 0.022, 0.836 - l, z]], 0.0092 * k * fat, { n: 7, steps: 5 })
      kit.ball(slot, hand, shade, [x - side * 0.022, 0.836 - l, z], [0.0092 * k * fat, 0.0092 * k * fat, 0.0092 * k * fat], turned(), 8)
    }
    kit.line(slot, hand, shade, [[x - side * 0.004, 0.884, 0.024], [x - side * 0.014, 0.862, 0.046], [x - side * 0.022, 0.836, 0.05]], 0.0108 * k * fat, { n: 7, steps: 5 })
    if (gloves === 'guards') {
      const arm = figure(id).arm(side)
      kit.wear('plain', hand, '#20242c', (a, y, o = 0) => { const [px, , pz] = arm(a, Math.max(y, 0.9), o); return [px, y, pz] }, 0.845, 0.955, 0.012, { nu: 18, nv: 5 })
      kit.box('plain', hand, '#3b414d', [x - side * 0.032, 0.862, 0.002], [0.009, 0.078, 0.042], 0.004)
    }
  }
}

/** Finds the point on the front of the face at a given height and distance to the side. */
const face: Surface = (() => { const skull: Surface = (a, y, off = 0) => { const [rx, rz, oz] = between(SKULL, y); return [(rx + off) * sin(a), y, oz + (rz + off) * cos(a)] }; return skull })()
const front = (x: number, y: number, off = 0): V3 => face(asin(clamp(x / between(SKULL, y)[0], -1, 1)), y, off)

export function head(kit: Kit, id: BodyId) {
  const her = id === 'woman', wide = her ? 0.95 : 1
  kit.wear('skin', 'Neck', 0.96, (a, y, o = 0) => { const r = lerp(her ? 0.05 : 0.062, her ? 0.042 : 0.054, smooth(1.46, 1.54, y)); return [(r + o) * sin(a), y, -0.006 + (r * 1.06 + o) * cos(a)] }, 1.455, 1.615, 0, { nu: 20, nv: 7, tuck: 0 })
  // Rosy cheeks, a shade warmer than the rest.
  const cheeks: Shade = (x, y, z) => { const c = z > 0 ? Math.exp(-(((abs(x) - 0.045) / 0.016) ** 2) - ((y - 1.64) / 0.014) ** 2) : 0; return [1, 1 - 0.13 * c, 1 - 0.12 * c] }
  kit.grid('skin', 'Head', cheeks, 36, 26, (u, v) => { const y = lerp(SKULL[0]![0], SKULL.at(-1)![0], v), [x, , z] = face(u * TAU, y); return [x * wide, y, z] }, { round: true })
  kit.ball('skin', 'Head', [1, 0.95, 0.94], [0, 1.652, 0.099], [her ? 0.0098 : 0.0118, 0.012, 0.0135])
  kit.line('skin', 'Head', 1, [front(0, 1.7, -0.002), front(0, 1.678, 0.003), [0, 1.656, 0.102]], her ? 0.0068 : 0.0082, { n: 8, steps: 6 })
  for (const s of [1, -1]) {
    kit.ball('skin', 'Head', 0.97, [s * 0.082 * wide, 1.664, -0.006], [0.011, 0.028, 0.018], turned(0, s * 18))
    kit.ball('skin', 'Head', [0.9, 0.78, 0.76], [s * 0.089 * wide, 1.666, -0.002], [0.0055, 0.018, 0.0105], turned(0, s * 18), 10)
    const [ex, ey, ez] = front(s * 0.0315, 1.683, 0.0005)
    kit.ball('eyes', 'Eyes', '#2a1b1c', [ex * wide, ey, ez], [0.0082, her ? 0.0128 : 0.0118, 0.0055], turned(0, s * 20), 12)
    kit.ball('eyes', 'Eyes', '#ffffff', [ex * wide + 0.0024, ey + 0.0048, ez + 0.005], [0.0021, 0.0026, 0.0014], turned(), 8)
    if (her) kit.line('eyes', 'Eyes', '#2a1b1c', [-0.3, 0.25, 1].map(t => { const p = front(s * (0.0315 + t * 0.0118), 1.6945 - 0.006 * t * t, 0.003); return [p[0] * wide, p[1], p[2]] }), 0.0015, { n: 5, steps: 6 })
    kit.line('hair', 'Head', 0.8, [-1, 0, 1].map(t => { const p = front(s * (0.0325 + t * 0.0135), 1.7095 + 0.0035 * (1 - t * t) - (her ? 0 : 0.0012) - 0.0015 * t, 0.0015); return [p[0] * wide, p[1], p[2]] }), her ? 0.0021 : 0.003, { n: 6, steps: 8 })
  }
  // A small smile, and a laugh hidden inside it: the Mouth joint makes it bigger.
  kit.line('plain', 'Head', '#8c3d3a', [-1, -0.6, 0, 0.6, 1].map(t => front(t * 0.0235, 1.6195 - 0.0062 * (1 - t * t), 0.0012)), 0.0017, { n: 6, steps: 14 })
  for (const s of [1, -1]) kit.ball('plain', 'Head', '#8c3d3a', front(s * 0.0242, 1.6202, 0.0008), [0.0021, 0.0021, 0.0016], turned(), 8)
  kit.ball('plain', 'Mouth', '#6d2328', front(0, 1.6125, -0.002), [0.021, 0.0145, 0.0085], turned(14), 16)
  kit.ball('plain', 'Mouth', '#fff8ee', front(0, 1.6205, 0.0015), [0.0155, 0.0042, 0.0062], turned(14), 12)
  kit.ball('plain', 'Mouth', '#d9626a', front(0, 1.604, 0.0018), [0.011, 0.0042, 0.0058], turned(14), 12)
  // Hair shows below the helmet, so that's all there is of it.
  const back = (from: number, to: number, low: (a: number) => number, off: number) => kit.grid('hair', 'Head', (x, y) => 0.86 + 0.14 * sin(x * 420 + y * 60), 34, 7, (u, v) => { const a = lerp(from, to, u), end = Math.min(u, 1 - u) * 9, y = lerp(low(a), 1.765, v), p = face(a, y, off * clamp(end + 0.15, 0, 1) * smooth(-0.12, 0.35, v)); return [p[0] * wide, p[1], p[2]] })
  if (her) {
    back(1.12, TAU - 1.12, a => 1.605 + 0.05 * abs(cos(a / 2)) ** 1.5, 0.013)
    const tail: V3[] = [[0, 1.668, -0.108], [0, 1.664, -0.142], [0, 1.628, -0.17], [0, 1.56, -0.176], [0, 1.49, -0.166], [0, 1.43, -0.17]]
    kit.ball('second', 'Hair', 1, [0, 1.668, -0.12], [0.02, 0.02, 0.011])
    const r = [0.012, 0.024, 0.031, 0.03, 0.022, 0.004]
    kit.grid('hair', 'Hair', (x, y) => 0.84 + 0.16 * sin(x * 380 + y * 40), 14, 20, (u, v) => {
      const k = v * (tail.length - 1), i = Math.min(tail.length - 2, Math.floor(k)), t = k - i, p = tail[i]!, q = tail[i + 1]!, w = lerp(r[i]!, r[i + 1]!, t * t * (3 - 2 * t)), a = u * TAU
      return [w * sin(a), lerp(p[1], q[1], t) + w * 0.3 * cos(a) * (1 - v), lerp(p[2], q[2], t) - w * 0.75 * cos(a)]
    }, { round: true, flip: true })
    for (const s of [1, -1]) kit.line('hair', 'Head', 0.95, [front(s * 0.052, 1.742, 0.006), front(s * 0.066, 1.7, 0.006), front(s * 0.0705, 1.652, 0.005), front(s * 0.0665, 1.622, 0.003)], 0.0055, { n: 6, steps: 10 })
  } else back(1.3, TAU - 1.3, a => 1.628 + 0.045 * abs(cos(a / 2)) ** 1.5, 0.0085)
}

/** A round skate helmet, lower at the back, with vents, a rim and a strap. */
export function helmet(kit: Kit, id: BodyId) {
  const wide = id === 'woman' ? 0.97 : 1
  const rim = (a: number) => 1.722 + 0.02 * cos(a) - 0.026 * smooth(0.5, -0.9, cos(a))
  const shell = (a: number, v: number, off = 0): V3 => {
    const y0 = rim(a), t = v * Math.PI / 2, k = cos(t) ** 0.8, up = sin(t)
    return [(0.106 + off) * wide * sin(a) * k, lerp(y0, 1.846 + off, up), -0.006 + (0.124 + off) * cos(a) * k]
  }
  kit.grid('helmet', 'Head', 1, 44, 18, (u, v) => shell(u * TAU, v), { round: true })
  kit.grid('plain', 'Head', '#1d2129', 44, 3, (u, v) => { const a = u * TAU, [x, y, z] = shell(a, 0, 0.0025 - 0.02 * v); return [x, y - 0.0025 + 0.003 * sin(v * Math.PI), z] }, { round: true, flip: true })
  kit.line('plain', 'Head', '#1d2129', Array.from({ length: 40 }, (_, i) => shell(i / 40 * TAU, 0, 0.0015)), 0.0038, { n: 6, loop: true, steps: 72 })
  // Two rows of vents over the top, and two holes at the back.
  for (const s of [1, -1]) for (const [a, v, l] of [[0.32, 0.5, 0.021], [0.4, 0.74, 0.017], [TAU / 2 - 0.4, 0.74, 0.017], [TAU / 2 - 0.32, 0.5, 0.021], [0.98, 0.42, 0.016], [TAU / 2 - 0.98, 0.42, 0.016]] as const) {
    const p = shell(s * a, v, -0.001), q = shell(s * a, v + 0.05, -0.001), tilt = Math.atan2(q[1] - p[1], Math.hypot(q[0] - p[0], q[2] - p[2])) * 360 / TAU
    kit.ball('plain', 'Head', '#171a20', p, [0.0072, l, 0.0042], turned(tilt - 90, s * a * 360 / TAU), 12)
  }
  for (const s of [1, -1]) {
    kit.line('plain', 'Head', '#272c36', [shell(s * 1.25, 0.02, -0.006), [s * 0.079 * wide, 1.655, 0.026], [s * 0.056, 1.592, 0.044], [0, 1.553, 0.054]], 0.0042, { n: 6, steps: 16 })
    kit.line('plain', 'Head', '#272c36', [shell(s * 2.0, 0.02, -0.006), [s * 0.084 * wide, 1.668, -0.012], [s * 0.074 * wide, 1.63, 0.032]], 0.0036, { n: 6, steps: 10 })
  }
}
