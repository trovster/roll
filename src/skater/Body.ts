import { smooth } from '../sim/Noise.ts'
import { between, pow, turned } from './Kit.ts'
import type { Kit, Shade, Surface, Tie } from './Kit.ts'

const { cos, sin } = Math
export const BODY_IDS = ['woman', 'man'] as const
export type BodyId = typeof BODY_IDS[number]

/** Heights of the joints, standing barefoot. Both bodies share them, and so share every movement. */
export const TALL = { ankle: 0.085, knee: 0.49, hip: 0.9, pelvis: 0.95, spine: 1.04, chest: 1.22, wrist: 0.905, elbow: 1.155, shoulder: 1.425, neck: 1.5, head: 1.575, eye: 1.683 } as const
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
const ARM: Rows = [[0.87, 0.021, 0.031], [0.9, 0.0235, 0.03], [0.93, 0.026, 0.031], [1.02, 0.036, 0.038], [1.1, 0.041, 0.042], [1.155, 0.039, 0.041], [1.22, 0.044, 0.046], [1.3, 0.049, 0.052], [1.36, 0.052, 0.058], [1.4, 0.055, 0.062], [1.426, 0.047, 0.055], [1.442, 0.032, 0.039], [1.454, 0.005, 0.007]]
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
    id, torso: round(TORSO[id], 0, 0.9), leg: side => round(LEG[id], side * HIP), arm: side => (a, y, off) => {
      const [x, h, z] = round(ARM, side * SHOULDER[id], 1, slim)(a, y, off)
      return [x - side * .024 * smooth(1.4, 1.455, y), h, z - .005 * smooth(1.32, 1.43, y)]
    },
    tie: {
      torso: (_, y) => y < 1.13 ? ['Pelvis', 'Spine', smooth(0.92, 1.1, y)] : ['Spine', 'Chest', smooth(1.13, 1.31, y)],
      leg: side => {
        const s = sideOf(side)
        return (x, y) => {
          if (y <= .25) return ['Foot'+s, 'Shin'+s, smooth(.05,.15,y)]
          if (y <= .76) return ['Shin'+s, 'Thigh'+s, smooth(.41,.57,y)]
          // Both legs give the centre seam entirely to the pelvis.
          const hip = smooth(.76,.92,y)
          return ['Thigh'+s, 'Pelvis', hip + (1-hip)*smooth(.045,0,Math.abs(x))*smooth(.76,.818,y)]
        }
      },
      arm: side => { const s = sideOf(side); return (_, y) => y > 1.3 ? ['Arm' + s, 'Chest', 0.72 * smooth(1.34, 1.455, y)] : y > 1 ? ['Elbow' + s, 'Arm' + s, smooth(1.095, 1.215, y)] : ['Hand' + s, 'Elbow' + s, smooth(0.88, 0.93, y)] },
    },
  }
}

export function joints(kit: Kit, id: BodyId) {
  const T = TALL
  kit.bone('Root', null, 0, 0, 0); kit.bone('Pelvis', 'Root', 0, T.pelvis, 0); kit.bone('Spine', 'Pelvis', 0, T.spine, 0); kit.bone('Chest', 'Spine', 0, T.chest, 0)
  kit.bone('Neck', 'Chest', 0, T.neck, -0.004); kit.bone('Head', 'Neck', 0, T.head, 0.002)
  kit.bone('Eyes', 'Head', 0, T.eye, 0.088); kit.bone('Mouth', 'Head', 0, 1.615, 0.08); kit.bone('Hair', 'Head', 0, 1.649, -0.1)
  // A tie bends in three places. Each lies on the shirt.
  for (const [name, parent, y] of [['Tie', 'Chest', 1.46], ['Tie2', 'Tie', 1.345], ['Tie3', 'Tie2', 1.23]] as const) kit.bone(name, parent, 0, y, figure(id).torso(0, y, 0.013)[2])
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
export function hands(kit: Kit, id: BodyId, gloves: 'none' | 'gloves' | 'guards' = 'none') {
  const k = id === 'woman' ? 0.88 : 1
  for (const side of [1, -1] as const) {
    const x = side * SHOULDER[id],
      hand = 'Hand' + sideOf(side),
      slot = gloves === 'gloves' ? 'second' : 'skin',
      fat = gloves === 'gloves' ? 1.14 : 1,
      shade: Shade = gloves === 'gloves' ? 0.8 : 1
    // Palms face in. The fingers curl a little, as they do when nothing is being held.
    for (let i = 0; i < 4; i++) {
      const z = (0.033 - i * 0.0185) * k,
        l = [0.07, 0.077, 0.071, 0.057][i] * k
      const r = (0.0097 - i * 0.00055) * k * fat,
        curl = 0.015 + i * 0.003
      kit.sweep(
        slot,
        hand,
        shade,
        [
          [x, 0.847, z * 0.78, r * 1.1],
          [x, 0.822, z, r],
          [x - side * curl * 0.3, 0.833 - l * 0.6, z, r * 0.92],
          [x - side * curl, 0.833 - l, z, r * 0.76],
          [x - side * (curl + 0.004), 0.829 - l, z, 0.0005],
        ],
        8,
        10,
      )
    }
    kit.sweep(slot, hand, shade, [
      [x, 0.911, 0, 0.022 * k * fat],
      [x, 0.879, 0.006, 0.027 * k * fat],
      [x, 0.849, 0.006, 0.031 * k * fat],
      [x, 0.828, 0.006, 0.018 * k * fat],
    ])
    kit.ball(slot, hand, shade, [x, 0.852, 0.005], [0.019 * k * fat, 0.039 * k, 0.04 * k * fat], turned(), 14)
    kit.sweep(slot, hand, shade, [
      [x, 0.884, 0.017, 0.016 * k * fat],
      [x - side * 0.011, 0.858, 0.044, 0.013 * k * fat],
      [x - side * 0.023, 0.831, 0.054, 0.009 * k * fat],
      [x - side * 0.026, 0.824, 0.055, 0.001],
    ])
    if (gloves === 'guards') {
      const arm = figure(id).arm(side)
      kit.wear(
        'plain',
        hand,
        '#20242c',
        (a, y, o = 0) => {
          const [px, , pz] = arm(a, Math.max(y, 0.9), o)
          return [px, y, pz]
        },
        0.845,
        0.955,
        0.012,
        { nu: 18, nv: 5 },
      )
      kit.box('plain', hand, '#3b414d', [x - side * 0.032, 0.862, 0.002], [0.009, 0.078, 0.042], 0.004)
    }
  }
}
