import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { hands, seat, skin } from './Body.ts'
import type { Figure } from './Body.ts'
import { TAU, cloth, rib, turned } from './Kit.ts'
import type { Kit, Shade, Surface, V3, Tie } from './Kit.ts'
import { CUFF } from './Skates.ts'
import type { SkateId } from './Skates.ts'

const { PI, abs, cos, max, sin } = Math
export const OUTFIT_IDS = ['neon', 'derby', 'summer', 'winter', 'business', 'disco', 'raincoat'] as const
export type OutfitId = typeof OUTFIT_IDS[number]
export const OUTFITS: Record<OutfitId, { name: string; main: string; second: string; wear(kit: Kit, f: Figure, skates: SkateId): void }> = {
  neon: { name: '80s neon', main: '#ff3f8e', second: '#22d3c5', wear: neon },
  derby: { name: 'Roller derby', main: '#d92f3a', second: '#f7c52b', wear: derby },
  summer: { name: 'Summer', main: '#ffd15c', second: '#3f7fc4', wear: summer },
  winter: { name: 'Winter', main: '#e8703a', second: '#4c5a72', wear: winter },
  business: { name: 'Business', main: '#3d4c6e', second: '#e2503b', wear: business },
  disco: { name: '70s disco', main: '#b14ad0', second: '#f6e7c8', wear: disco },
  raincoat: { name: 'Raincoat', main: '#ffcb2e', second: '#2f6f8f', wear: raincoat },
}
const SIDES = [1, -1] as const

/** A top's body, to the base of the neck. */
function top(kit: Kit, f: Figure, slot: 'main' | 'second' | 'plain', shade: Shade, hem: number, off: number | ((y: number, a: number) => number), creases = 0.0014, y1 = 1.487) {
  kit.wear(slot, f.tie.torso, shade, f.torso, hem, y1, off, { creases, nu: 42, nv: 29 })
}
function sleeves(kit: Kit, f: Figure, slot: 'main' | 'second' | 'plain', shade: Shade, cuff: number, off: number | ((y: number, a: number) => number), creases = 0.0014) {
  for (const side of SIDES) kit.wear(slot, f.tie.arm(side), shade, f.arm(side), cuff, 1.4545, off, { creases, nu: 24 })
}
function legs(kit: Kit, f: Figure, slot: 'main' | 'second' | 'plain', shade: Shade, hem: number, y1: number, off: number | ((y: number, a: number) => number), creases = 0.0014) {
  for (const side of SIDES) kit.wear(slot, f.tie.leg(side), shade, f.leg(side), hem, y1, off, { creases, nu: 28 })
}
/** A vest: a top cut away at the shoulders, with bare skin where the cloth isn't. */
function vest(kit: Kit, f: Figure, shade: Shade, hem: number, off: number) {
  top(kit, f, 'main', shade, hem, off, 0.001, 1.415)
  kit.wear('skin', 'Chest', 1, f.torso, 1.33, 1.493, 0.0005, { nu: 40, tuck: 0 })
  // Straps, front to back over each shoulder.
  for (const side of SIDES) kit.grid('main', 'Chest', shade, 4, 18, (u, v) => { const a = lerp(0.62, PI - 0.62, v), w = (u - 0.5) * 0.05, y = lerp(1.4, 1.472, sin(v * PI) ** 0.7), [x, , z] = f.torso(side * a, y, 0.0065); return [x * 0.86 + w, y, z] })
  skin(kit, f, 'arm', 0.872, 1.4545)
}
/** A T-shirt. `loose` is how far it hangs off the body. */
function tee(kit: Kit, f: Figure, loose = 1) {
  top(kit, f, 'main', cloth, 0.905, (y, a) => 0.0085 + loose * (0.002 + 0.011 * smooth(1.2, 0.92, y) + 0.003 * sin(a * 5 + y * 9) * smooth(1.18, 0.95, y)), 0.0022)
  sleeves(kit, f, 'main', cloth, 1.262, y => 0.0085 + 0.0095 * smooth(1.4, 1.27, y), 0.0014)
  skin(kit, f, 'arm', 0.872, 1.29)
  kit.wear('main', 'Chest', 0.86, (a, y, o = 0) => { const [x, , z] = f.torso(a, y, o); return [x, y + 0.004 * cos(a), z] }, 1.472, 1.492, 0.0105, { nu: 36, nv: 3 })
}
/** A band round each sleeve of a T-shirt. */
function bands(kit: Kit, f: Figure) { for (const side of SIDES) kit.strip('second', f.tie.arm(side), 1, f.arm(side), 0, TAU, 1.268, 0.015, 0.0205, 24, 1) }
/** Knee, elbow and wrist pads. */
function pad(kit: Kit, f: Figure, part: 'arm' | 'leg', y: number, tall: number, off: number) {
  for (const side of SIDES) {
    const on = f[part](side), tie = f.tie[part](side), ahead = part === 'leg' ? 0 : PI
    kit.wear('plain', tie, '#23272f', on, y - tall / 2, y + tall / 2, off + 0.006, { nu: 22 })
    kit.grid('second', tie, (_, h) => 0.92 + 0.08 * cos((h - y) * 90), 12, 10, (u, v) => { const a = ahead + (u - 0.5) * 1.9, h = y + (v - 0.5) * tall * 0.74, edge = max(abs(u - 0.5), abs(v - 0.5)) * 2; return on(a, h, off + 0.009 + 0.013 * (1 - edge ** 4)) })
  }
}
/** Straight strokes over a surface, for numbers, zigzags and stripes. */
function strokes(kit: Kit, slot: 'second' | 'plain' | 'main', tie: Parameters<Kit['line']>[1], shade: Shade, on: Surface, points: readonly (readonly [a: number, y: number])[], width: number, off: number) {
  for (let i = 1; i < points.length; i++) {
    const [a0, y0] = points[i - 1]!, [a1, y1] = points[i]!
    kit.grid(slot, tie, shade, 8, 1, (u, v) => { const a = lerp(a0, a1, u), y = lerp(y0, y1, u), dy = (y1 - y0), da = (a1 - a0) * 0.16, l = Math.hypot(da, dy); return on(a + (v - 0.5) * width / 0.16 * dy / l, y - (v - 0.5) * width * da / l, off) }, { flip: true })
  }
}

function neon(kit: Kit, f: Figure, skates: SkateId) {
  // A leotard for her and a T-shirt for him, with the same zigzags.
  const him = f.id === 'man', over = him ? 0.0075 : 0
  if (him) { tee(kit, f, 0.6); bands(kit, f) } else vest(kit, f, cloth, 0.985, 0.0045)
  const on = f.torso, zig = (y: number, n: number, tall: number) => Array.from({ length: n * 2 + 1 }, (_, i) => [i / (n * 2) * TAU, y + (i % 2 ? tall : 0)] as const)
  strokes(kit, 'second', f.tie.torso, 1, on, zig(1.2, 7, 0.045), 0.015, 0.0075 + over)
  strokes(kit, 'plain', f.tie.torso, '#fff36b', on, zig(1.165, 7, 0.045), 0.011, 0.0072 + over)
  seat(kit, f, 'second', cloth, 0.955, 0.0045)
  legs(kit, f, 'second', cloth, CUFF[skates] - 0.018, 0.972, 0.0025, 0.0004)
  // It's cut high over the leggings.
  if (!him) kit.wear('main', f.tie.torso, cloth, (a, y, o = 0) => f.torso(a, y, o + 0.014 * smooth(1, 0.94, y)), a => 0.905 + 0.075 * abs(sin(a)) ** 2.5, 1.02, 0.0062, { nu: 48, nv: 7 })
  // Leg warmers fall over the top of a quad, and tuck into an inline skate.
  const flop = skates === 'quad' ? 0.01 : -0.003
  for (const side of SIDES) {
    kit.wear('main', f.tie.leg(side), (_, y) => 0.86 + 0.14 * sin(y * 420), f.leg(side), CUFF[skates] - (flop > 0 ? 0.035 : 0), 0.42, (y, a) => 0.0135 + 0.0055 * sin((y - 0.2) * 74 + sin(a * 2) * 0.6) + flop * smooth(0.31, 0.25, y), { nu: 26, nv: 26 })
    kit.wear('second', f.tie.arm(side), rib, f.arm(side), 0.925, 0.985, 0.008, { nu: 20 })
  }
  hands(kit, f.id)
}
function derby(kit: Kit, f: Figure, skates: SkateId) {
  const him = f.id === 'man'
  if (him) { tee(kit, f, 0.5); bands(kit, f) } else vest(kit, f, cloth, 0.95, 0.005)
  for (const [y, w] of [[0.965, 0.014], [0.989, 0.007]] as const) kit.strip('second', f.tie.torso, 1, f.torso, 0, TAU, y, w, him ? 0.0205 : 0.009, 44)
  // Number 8, front and back.
  for (const [mid, k] of [[PI, 1], [0, 0.72]] as const) for (const [y, r] of [[1.318, 0.031], [1.246, 0.037]] as const)
    kit.line('plain', f.tie.torso, '#fff8ee', Array.from({ length: 18 }, (_, i) => { const t = i / 18 * TAU; return f.torso(mid + sin(t) * r * k * 0.86 / 0.16, 1.28 + (y - 1.28) * k + cos(t) * r * k, him ? 0.0145 : 0.0072) }), 0.0068 * k, { n: 6, loop: true, steps: 40 })
  seat(kit, f, 'plain', '#262a38', 0.97, 0.006, 0.0012)
  legs(kit, f, 'plain', '#262a38', 0.745, 0.972, 0.007, 0.001)
  skin(kit, f, 'leg', 0.56, 0.76)
  for (const side of SIDES) {
    kit.wear('plain', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, 0.6, 0.0035, { nu: 26 })
    for (const y of [0.355, 0.385]) kit.strip('main', f.tie.leg(side), 1, f.leg(side), 0, TAU, y, 0.016, 0.0058, 26)
  }
  pad(kit, f, 'leg', 0.49, 0.15, 0.004); pad(kit, f, 'arm', 1.155, 0.12, 0.001)
  hands(kit, f.id, 'guards')
}
function summer(kit: Kit, f: Figure, skates: SkateId) {
  tee(kit, f)
  // Three stripes across the chest and back, as on the skier's jacket.
  for (const [i, c] of ['#fff8ee', '#ff8a4a', '#fff8ee'].entries()) kit.strip('plain', f.tie.torso, c, f.torso, 0, TAU, 1.262 + i * 0.0185, 0.0145, 0.0142, 48)
  seat(kit, f, 'second', cloth, 0.985, 0.0095, 0.0016)
  legs(kit, f, 'second', cloth, 0.6, 0.972, y => 0.011 + 0.0135 * smooth(0.86, 0.62, y), 0.0024)
  for (const side of SIDES) {
    kit.strip('second', f.tie.leg(side), 0.8, f.leg(side), 0, TAU, 0.612, 0.004, 0.027, 28, 1)
    kit.strip('plain', f.tie.leg(side), '#fff8ee', f.leg(side), side * 1.45, side * 1.45 + 0.24, 0.603, 0.27, 0.0275, 3, 14)
    kit.wear('plain', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, CUFF[skates] + 0.05, 0.005, { nu: 24 })
    kit.strip('main', f.tie.leg(side), 1, f.leg(side), 0, TAU, CUFF[skates] + 0.03, 0.009, 0.0066, 24, 1)
  }
  skin(kit, f, 'leg', CUFF[skates] + 0.03, 0.66)
  hands(kit, f.id)
}
function winter(kit: Kit, f: Figure, skates: SkateId) {
  top(kit, f, 'main', cloth, 0.92, (y, a) => 0.021 + 0.011 * Math.exp(-(((y - 0.98) / 0.05) ** 2)) + 0.003 * sin(a * 4 + y * 14), 0.0036)
  kit.wear('main', f.tie.torso, (x) => 0.84 + 0.1 * sin(x * 700), f.torso, 0.878, 0.932, 0.0185, { nu: 44 })
  sleeves(kit, f, 'main', cloth, 0.935, y => 0.0165 + 0.009 * Math.exp(-(((y - 1.0) / 0.04) ** 2)), 0.0034)
  for (const side of SIDES) kit.wear('main', f.tie.arm(side), (x, _, z) => 0.84 + 0.08 * sin((x + z) * 700), f.arm(side), 0.905, 0.945, 0.0115, { nu: 22 })
  // The hood, folded down the back, its drawstrings, and a pocket.
  kit.ball('main', 'Chest', 0.93, [0, 1.462, -0.098], [0.125, 0.066, 0.062], turned(24), 22)
  kit.ball('main', 'Chest', 0.72, [0, 1.497, -0.082], [0.085, 0.032, 0.036], turned(20), 18)
  for (const r of [0, 1]) kit.line('main', 'Chest', r ? 0.94 : 0.85, Array.from({ length: 22 }, (_, i): V3 => { const a = i / 22 * TAU; return [(0.083 + r * 0.013) * sin(a), 1.489 - r * 0.018 + 0.017 * -cos(a), 0.084 * cos(a) - 0.014 + r * 0.004 * cos(a)] }), 0.0185, { n: 9, loop: true, steps: 40 })
  for (const s of SIDES) { kit.line('plain', 'Chest', '#fff8ee', [f.torso(s * 0.3, 1.462, 0.026), f.torso(s * 0.3, 1.4, 0.029), f.torso(s * 0.26, 1.33, 0.027)], 0.0034, { n: 6, steps: 10 }); kit.ball('metal', 'Chest', '#d5dae1', f.torso(s * 0.26, 1.325, 0.028), [0.0045, 0.009, 0.0045], turned(), 8) }
  kit.grid('main', f.tie.torso, (x, y, z) => 0.9 * (cloth as (x: number, y: number, z: number) => number)(x, y, z), 20, 10, (u, v) => { const y = lerp(0.985, 1.11, v), a = (u - 0.5) * lerp(1.75, 1.15, smooth(0.35, 1, v)); return f.torso(a, y, 0.0335 - 0.007 * smooth(0.42, 0.5, abs(u - 0.5)) + 0.004) })
  seat(kit, f, 'second', cloth, 0.95, 0.0135, 0.002)
  legs(kit, f, 'second', cloth, CUFF[skates] + 0.002, 0.972, y => 0.0145 + 0.0065 * smooth(0.6, 0.36, y) - 0.012 * smooth(0.31, 0.25, y), 0.0042)
  for (const side of SIDES) { kit.wear('second', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, CUFF[skates] + 0.02, 0.0095, { nu: 24 }); kit.strip('plain', f.tie.leg(side), '#fff8ee', f.leg(side), side * 1.42, side * 1.42 + 0.2, 0.31, 0.58, 0.0245, 3, 30) }
  skin(kit, f, 'arm', 0.872, 1)
  hands(kit, f.id, 'gloves')
}
function business(kit: Kit, f: Figure, skates: SkateId) {
  // A suit jacket, open over a shirt and tie.
  const edge = (y: number) => lerp(0.07, 0.66, clamp((y - 1.07) / 0.38, 0, 1)) + 0.5 * smooth(1.05, 0.88, y) ** 1.6
  const hang = (y: number, a: number) => 0.0145 + 0.017 * smooth(1.04, 0.86, y) + 0.004 * smooth(1.36, 1.43, y) + 0.002 * sin(a * 3)
  kit.grid('main', f.tie.torso, cloth, 50, 34, (u, v) => {
    // Its front edges and hem turn under, so the cloth has some thickness.
    const y = lerp(0.845, 1.487, clamp((v * 34 - 1) / 33, 0, 1)), e = edge(y), a = lerp(e, TAU - e, clamp((u * 50 - 1) / 48, 0, 1)), under = u === 0 || u === 1 || v === 0 ? 0.0085 : 0
    return f.torso(a, y, hang(y, a) - under + 0.0011 * sin(7 * a + y * 25))
  })
  kit.wear('plain', f.tie.torso, '#fbfaf5', f.torso, 0.95, 1.488, 0.005, { creases: 0.001, nu: 34 })
  sleeves(kit, f, 'main', cloth, 0.945, 0.0125, 0.0014)
  for (const side of SIDES) {
    kit.wear('plain', f.tie.arm(side), '#fbfaf5', f.arm(side), 0.915, 0.96, 0.008, { nu: 20 })
    for (let i = 0; i < 2; i++) kit.ball('metal', f.tie.arm(side), '#c9a44c', f.arm(side)(PI + side * 0.7, 0.957 + i * 0.016, 0.0145), [0.0042, 0.0042, 0.0042], turned(), 8)
    // Lapels, collar and a pocket square.
    kit.grid('main', 'Chest', 0.84, 5, 14, (u, v) => { const y = lerp(1.1, 1.468, v), w = 0.34 * sin(clamp(v * 1.1, 0, 1) * PI) ** 0.6 + 0.12 * v; return f.torso(side * (edge(y) - 0.02 + u * w), y, 0.0215) }, { flip: side < 0 })
    kit.grid('plain', 'Chest', '#ffffff', 8, 3, (u, v) => { const a = side * lerp(0.1, PI, u), y = lerp(1.474, 1.512, v) - 0.016 * smooth(0.35, 0, u) * (1 - v); const [x, , z] = f.torso(a, 1.488, 0.012 - v * 0.01); return [x, y, z] }, { flip: side < 0 })
    kit.box('main', 'Pelvis', 0.84, f.torso(side * 1.25, 0.965, 0.033), [0.012, 0.018, 0.08], 0.003, turned(0, -side * 16))
  }
  kit.box('second', 'Chest', 1, f.torso(0.82, 1.335, 0.024), [0.032, 0.018, 0.006], 0.002, turned(0, 40, 14))
  kit.ball('metal', 'Spine', '#2a2f3b', f.torso(0.09, 1.065, 0.022), [0.007, 0.007, 0.004], turned(), 10)
  // The vent at the back.
  kit.line('main', 'Pelvis', 0.55, [f.torso(PI, 0.85, 0.0315), f.torso(PI, 0.93, 0.0275), f.torso(PI, 1, 0.02)], 0.0024, { n: 5, steps: 6 })
  // The tie has its own joints, so that it can flap in the wind.
  const knots: Tie = (_, y) => y > 1.29 ? ['Tie', 'Tie2', smooth(1.375, 1.315, y)] : ['Tie2', 'Tie3', smooth(1.26, 1.2, y)]
  kit.ball('second', 'Tie', 1, [0, 1.462, f.torso(0, 1.462, 0.012)[2]], [0.015, 0.017, 0.012])
  // Both sides, because it flies.
  for (const flip of [true, false]) kit.grid('second', knots, (_, y) => 0.88 + 0.14 * Number(sin(y * 170) > 0), 4, 20, (u, v) => { const y = lerp(1.455, 1.11, v), w = lerp(0.012, 0.03, smooth(0, 0.8, v)) * (1 - smooth(0.9, 1, v) * abs(u - 0.5) * 0.2), x = (u - 0.5) * 2 * w; return [x, y - 0.03 * smooth(0.86, 1, v) * (1 - abs(u - 0.5) * 2), f.torso(0, y, 0.013)[2] - abs(x) * 0.12] }, { flip })
  seat(kit, f, 'main', cloth, 0.99, 0.0085, 0.001)
  legs(kit, f, 'main', cloth, 0.345, 0.972, y => 0.0125 + 0.009 * smooth(0.6, 0.36, y), 0.0018)
  // Rolled up, with a turn-up and loud socks.
  for (const side of SIDES) {
    kit.wear('main', f.tie.leg(side), 0.82, f.leg(side), 0.332, 0.378, 0.0275, { nu: 28 })
    kit.wear('second', f.tie.leg(side), (_, y) => (sin(y * 190) > 0 ? '#fff8ee' : 1), f.leg(side), CUFF[skates] - 0.018, 0.36, 0.0035, { nu: 24, nv: 22 })
  }
  skin(kit, f, 'arm', 0.872, 1)
  hands(kit, f.id)
}
function disco(kit: Kit, f: Figure) {
  const glint: Shade = (x, y, z) => 0.86 + 0.32 * max(0, sin(x * 230) * sin(y * 230) * cos(z * 170))
  top(kit, f, 'main', glint, 0.93, (y) => 0.0065 + 0.005 * smooth(1.1, 0.94, y), 0.0012, 1.476)
  sleeves(kit, f, 'main', glint, 0.94, y => 0.0065 + 0.034 * smooth(1.1, 0.95, y) ** 1.4, 0.0014)
  for (const side of SIDES) {
    // The collar, which reaches the shoulders.
    kit.grid('second', 'Chest', 1, 6, 8, (u, v) => { const a = side * lerp(0.2, 1.5, u), y = lerp(1.496, 1.405 - 0.03 * sin(u * PI), v); return f.torso(a, y, 0.01 + 0.013 * v) }, { flip: side > 0 })
    kit.grid('second', 'Chest', 1, 10, 4, (u, v) => { const a = side * lerp(1.45, PI, u), y = lerp(1.5, 1.44, v); return f.torso(a, y, 0.01 + 0.01 * v) }, { flip: side > 0 })
  }
  kit.grid('skin', 'Chest', 1, 8, 10, (u, v) => { const y = lerp(1.33, 1.492, v); return f.torso((u - 0.5) * 1.05 * v, y, 0.0092) })
  kit.line('metal', 'Chest', '#e8b83e', [-1, -0.5, 0, 0.5, 1].map(t => f.torso(t * 0.42, 1.4 + 0.07 * t * t, 0.0125)), 0.0024, { n: 5, steps: 16 })
  kit.ball('metal', 'Chest', '#e8b83e', f.torso(0, 1.392, 0.014), [0.0095, 0.0095, 0.003], turned(), 12)
  kit.wear('metal', 'Pelvis', '#e8b83e', f.torso, 0.955, 0.985, 0.0165, { nu: 40 })
  seat(kit, f, 'second', cloth, 0.975, 0.0055, 0.0008)
  // Flares, wide enough to swallow the boots.
  legs(kit, f, 'second', cloth, 0.12, 0.972, y => 0.0055 + 0.056 * smooth(0.52, 0.13, y) ** 1.35, 0.0016)
  for (const side of SIDES) kit.strip('main', f.tie.leg(side), glint, (a, y, o = 0) => f.leg(side)(a, y, o + 0.0055 + 0.056 * smooth(0.52, 0.13, y) ** 1.35), side * 1.32, side * 1.82, 0.125, 0.8, 0.004, 5, 34)
  skin(kit, f, 'arm', 0.872, 1)
  hands(kit, f.id)
}
function raincoat(kit: Kit, f: Figure, skates: SkateId) {
  const coat: Surface = (a, y, o = 0) => { const [x, h, z] = f.torso(a, max(y, 0.86), o + 0.1 * smooth(1.05, 0.66, y)); return [x, h - max(0, 0.86 - y), z] }
  // Its skirt follows the thighs, most of all at the front.
  const tie: Tie = (x, y, z) => y < 0.9 ? ['Pelvis', 'Thigh' + (x > 0 ? '_L' : '_R'), lerp(0.42 * smooth(0.88, 0.67, y) * smooth(0, 0.13, abs(x)), 0.92 * smooth(0.9, 0.78, y), smooth(-0.06, 0.07, z))] : (f.tie.torso as (x: number, y: number, z: number) => [string, string, number])(x, y, z)
  kit.wear('main', tie, (_, y) => 0.98 + 0.03 * sin(y * 30), coat, 0.67, 1.484, (y, a) => 0.017 + 0.005 * sin(a * 6 + 0.6) * smooth(1, 0.7, y), { creases: 0.0012, nu: 52, nv: 40 })
  sleeves(kit, f, 'main', 1, 0.925, y => 0.0165 + 0.011 * smooth(1.2, 0.94, y), 0.0016)
  kit.ball('main', 'Chest', 0.94, [0, 1.455, -0.1], [0.115, 0.075, 0.055], turned(20), 22)
  kit.line('main', 'Chest', 0.9, Array.from({ length: 22 }, (_, i): V3 => { const a = i / 22 * TAU; return [0.08 * sin(a), 1.489 - 0.014 * cos(a), 0.078 * cos(a) - 0.012] }), 0.0155, { n: 9, loop: true, steps: 40 })
  kit.strip('main', tie, 0.86, coat, -0.13, 0.13, 0.7, 0.74, 0.0235, 4, 34)
  for (let i = 0; i < 5; i++) { const [x, y, z] = coat(0, 1.36 - i * 0.12, 0.026); kit.ball('plain', tie, '#fff8ee', [x, y, z], [0.0105, 0.0105, 0.0045], turned(), 12) }
  for (const side of SIDES) { kit.strip('main', 'Pelvis', 0.86, coat, side * 0.5, side * 1.05, 0.93, 0.03, 0.0275, 6, 2); kit.strip('plain', f.tie.arm(side), '#e9f1f2', f.arm(side), 0, TAU, 1.02, 0.02, 0.0285, 24, 2) }
  kit.strip('plain', f.tie.torso, '#e9f1f2', coat, 0, TAU, 1.09, 0.024, 0.0215, 52, 2)
  seat(kit, f, 'second', cloth, 0.95, 0.004)
  legs(kit, f, 'second', cloth, CUFF[skates] - 0.018, 0.972, 0.003, 0.0004)
  for (const side of SIDES) kit.wear('plain', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, CUFF[skates] + 0.07, 0.0085, { nu: 24 })
  skin(kit, f, 'arm', 0.872, 1)
  hands(kit, f.id)
}
