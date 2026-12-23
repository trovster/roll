import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { hands, skin } from './Body.ts'
import type { Figure } from './Body.ts'
import { TAU, cloth, rib, turned } from './Kit.ts'
import type { Kit, Shade, Surface, V3, Tie } from './Kit.ts'
import { tee, trousers, vest } from './Tailoring.ts'
import { CUFF } from './Skates.ts'
import type { SkateId } from './Skates.ts'

const { PI, abs, cos, max, sin } = Math
export const OUTFIT_IDS = ['training', 'street', 'neon', 'derby', 'summer', 'winter', 'business', 'disco', 'raincoat'] as const
export type OutfitId = typeof OUTFIT_IDS[number]
export const OUTFITS: Record<OutfitId, { name: string; main: string; second: string; wear(kit: Kit, f: Figure, skates: SkateId): void }> = {
  training: { name: 'Training', main: '#fbf4e6', second: '#2b2f3d', wear: training },
  street: { name: 'Street', main: '#2b2f3d', second: '#858359', wear: street },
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
/** A band round each sleeve of a T-shirt. */
function bands(kit: Kit, f: Figure) { for (const side of SIDES) kit.strip('second', f.tie.arm(side), 1, f.arm(side), 0, TAU, 1.278, 0.015, 0.0245, 24, 1) }
/** Knee, elbow and wrist pads. */
function pad(kit: Kit, f: Figure, part: 'arm' | 'leg', y: number, tall: number, off: number) {
  for (const side of SIDES) {
    const on = f[part](side), tie = f.tie[part](side), ahead = part === 'leg' ? 0 : PI
    kit.wear('plain', tie, '#23272f', on, y - tall / 2, y + tall / 2, off + 0.006, { nu: 22 })
    for (const sign of SIDES) {
      kit.strip('plain', tie, '#3c4050', on, 0, TAU, y + sign*tall*.33-.008, .016, off+.008, 24)
      kit.ball('metal', tie, '#dddddf', on(ahead + sign*.78, y + tall*.25, off+.02), [.0045,.0045,.0045], turned(), 8)
    }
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
  const him = f.id === 'man', on = him ? tee(kit, f, .6) : f.torso
  if (him) bands(kit, f)
  else vest(kit, f, 0.985, 0.0045)
  const zig = (y: number, n: number, tall: number) => Array.from({ length: n * 2 + 1 }, (_, i) => [i / (n * 2) * TAU, y + (i % 2 ? tall : 0)] as const)
  strokes(kit, 'second', f.tie.torso, 1, on, zig(1.2, 7, 0.045), 0.015, him ? .002 : .0075)
  strokes(kit, 'plain', f.tie.torso, '#fff36b', on, zig(1.165, 7, 0.045), 0.011, him ? .002 : .0072)
  trousers(kit, f, 'second', cloth, CUFF[skates] - 0.018, 0.955, 0.0025, 0.0045, 0.0004)
  // It's cut high over the leggings.
  if (!him) kit.wear('main', f.tie.torso, cloth, (a, y, o = 0) => f.torso(a, y, o + 0.014 * smooth(1, 0.94, y)), a => 0.905 + 0.075 * abs(sin(a)) ** 2.5, 1.02, 0.0062, { nu: 48, nv: 7 })
  // Leg warmers fall over the top of a quad, and tuck into an inline skate.
  const flop = skates === 'quad' ? 0.01 : -0.003
  for (const side of SIDES) {
    kit.wear('main', f.tie.leg(side), (_, y) => 0.86 + 0.14 * sin(y * 420), f.leg(side), CUFF[skates] - (flop > 0 ? 0.035 : 0), 0.42, (y, a) => 0.0135 + 0.0055 * sin((y - 0.2) * 74 + sin(a * 2) * 0.6) + flop * smooth(0.31, 0.25, y), { nu: 26, nv: 26 })
    for (const y of [.382,.4]) kit.strip('plain',f.tie.leg(side),'#fff36b',f.leg(side),0,TAU,y,.008,.02,28)
    kit.wear('second', f.tie.arm(side), rib, f.arm(side), 0.925, 0.985, 0.008, { nu: 20 })
  }
  hands(kit, f.id)
}
function derby(kit: Kit, f: Figure, skates: SkateId) {
  const him = f.id === 'man'
  const on = him ? tee(kit, f, .5) : f.torso
  if (him) bands(kit, f)
  else vest(kit, f, 0.95, 0.005)
  for (const [y, w] of [[0.965, 0.014], [0.989, 0.007]] as const) kit.strip('second', f.tie.torso, 1, on, 0, TAU, y, w, him ? 0.002 : 0.009, 44)
  // Number 8, front and back.
  for (const [mid, k] of [[PI, 1], [0, 0.72]] as const) for (const [y, r] of [[1.318, 0.031], [1.246, 0.037]] as const)
    kit.line('plain', f.tie.torso, '#fff8ee', Array.from({ length: 18 }, (_, i) => { const t = i / 18 * TAU; return on(mid + sin(t) * r * k * 0.86 / 0.16, 1.28 + (y - 1.28) * k + cos(t) * r * k, him ? 0.002 : 0.0072) }), 0.009 * k, { n: 6, loop: true, steps: 40 })
  const shorts = trousers(kit, f, 'plain', '#262a38', 0.745, 0.97, 0.007, 0.006, 0.001)
  skin(kit, f, 'leg', 0.56, 0.76)
  for (const side of SIDES) {
    kit.strip('main',f.tie.leg(side),1,shorts(side),0,TAU,.75,.018,.002,32)
    kit.wear('plain', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, 0.6, 0.0035, { nu: 26 })
    for (const y of [0.355, 0.385]) kit.strip('main', f.tie.leg(side), 1, f.leg(side), 0, TAU, y, 0.016, 0.0058, 26)
  }
  pad(kit, f, 'leg', 0.49, 0.15, 0.004); pad(kit, f, 'arm', 1.155, 0.12, 0.001)
  hands(kit, f.id, 'guards')
}
function summer(kit: Kit, f: Figure, skates: SkateId) {
  const on = tee(kit, f)
  // Three stripes across the chest and back, as on the skier's jacket.
  for (const [i, c] of ['#fff8ee', '#ff8a4a', '#fff8ee'].entries()) kit.strip('plain', f.tie.torso, c, on, 0, TAU, 1.262 + i * 0.0185, 0.0145, 0.002, 48)
  const shorts = trousers(kit, f, 'second', cloth, 0.6, 0.985, y => 0.011 + 0.0135 * smooth(0.86, 0.62, y), 0.0095, 0.0024)
  for (const side of SIDES) {
    kit.strip('second', f.tie.leg(side), .83, shorts(side), side*2.68-.46, side*2.68+.46, .73, .12, .003, 12, 10)
    kit.strip('second', f.tie.leg(side), .63, shorts(side), side*2.68-.46, side*2.68+.46, .838, .009, .004, 12)
    kit.strip('second', f.tie.leg(side), 0.8, shorts(side), 0, TAU, 0.612, 0.004, 0.002, 28, 1)
    kit.strip('plain', f.tie.leg(side), '#fff8ee', shorts(side), side * 1.45 - .12, side * 1.45 + .12, 0.603, 0.3, 0.0025, 4, 26)
    kit.wear('plain', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, CUFF[skates] + 0.05, 0.005, { nu: 24 })
    kit.strip('main', f.tie.leg(side), 1, f.leg(side), 0, TAU, CUFF[skates] + 0.03, 0.009, 0.0066, 24, 1)
  }
  skin(kit, f, 'leg', CUFF[skates] + 0.03, 0.66)
  hands(kit, f.id)
}
/** Rolled front edge, gathered fabric and a stitched centre seam. */
function hood(kit: Kit, rain: boolean) {
  const fold = (a: number, t: number): V3 => {
    const r = 0.054 + 0.066 * sin(t * PI) ** 0.6 + 0.024 * t
    const z = -0.093 - 0.031 * sin(t * PI) + (0.026 + 0.015 * t) * cos(a)
    return [r * sin(a), 1.306 + 0.181 * t + 0.066 * sin(a) ** 2 * (1 - t) + 0.009 * cos(2 * a) * t, z + 0.005 * sin(5 * a + 7 * t)]
  }
  kit.grid(
    'main',
    'Chest',
    (_, y, z) => 0.69 + 0.27 * smooth(-0.09, -0.161, z) + 0.03 * cos(68 * y),
    36,
    16,
    (u, v) => fold(TAU * u, v),
    { round: true },
  )
  kit.line(
    'main',
    'Chest',
    0.63,
    Array.from({ length: 16 }, (_, i) => fold(PI, i / 15)),
    0.002,
  )
  kit.line(
    'main',
    'Chest',
    0.86,
    Array.from({ length: 32 }, (_, i) => fold((TAU * i) / 32, 0)),
    0.008,
    { loop: true },
  )
  kit.line(
    'main',
    'Chest',
    0.92,
    Array.from({ length: 32 }, (_, i): V3 => {
      const a = (TAU * i) / 32
      return [0.087 * sin(a), 1.483 - 0.018 * cos(a), 0.094 * cos(a) - 0.018]
    }),
    rain ? 0.016 : 0.021,
    { n: 10, loop: true },
  )
  kit.ball('main', 'Chest', 0.52, [0, 1.473, -0.105], [0.081, 0.021, 0.047], turned(), 18)
}

function winter(kit: Kit, f: Figure, skates: SkateId) {
  top(kit, f, 'main', cloth, 0.92, (y, a) => 0.021 + 0.011 * Math.exp(-(((y - 0.98) / 0.05) ** 2)) + 0.003 * sin(a * 4 + y * 14), 0.0036)
  kit.wear('main', f.tie.torso, (x) => 0.84 + 0.1 * sin(x * 700), f.torso, 0.878, 0.932, 0.0185, { nu: 44 })
  sleeves(kit, f, 'main', cloth, 0.935, y => 0.0165 + 0.009 * Math.exp(-(((y - 1.0) / 0.04) ** 2)), 0.0034)
  for (const side of SIDES) kit.wear('main', f.tie.arm(side), (x, _, z) => 0.84 + 0.08 * sin((x + z) * 700), f.arm(side), 0.905, 0.945, 0.0115, { nu: 22 })
  // The hood, folded down the back, its drawstrings, and a pocket.
  hood(kit, false)
  for (const s of SIDES) {
    const tie = f.tie.arm(s)
    for (const y of [1.237,1.264]) kit.strip('plain',tie,'#fff1d9',f.arm(s),0,TAU,y,.012,.022,28)
    kit.line('main',f.tie.torso,.54,[f.torso(s*.86,1.007,.035),f.torso(s*.81,1.05,.033),f.torso(s*.59,1.11,.034)],.0035)
  }
  for (const s of SIDES) { kit.line('plain', 'Chest', '#fff8ee', [f.torso(s * 0.3, 1.462, 0.026), f.torso(s * 0.3, 1.4, 0.029), f.torso(s * 0.26, 1.33, 0.027)], 0.0034, { n: 6, steps: 10 }); kit.ball('metal', 'Chest', '#d5dae1', f.torso(s * 0.26, 1.325, 0.028), [0.0045, 0.009, 0.0045], turned(), 8) }
  kit.grid('main', f.tie.torso, (x, y, z) => 0.9 * (cloth as (x: number, y: number, z: number) => number)(x, y, z), 20, 10, (u, v) => { const y = lerp(0.985, 1.11, v), a = (u - 0.5) * lerp(1.75, 1.15, smooth(0.35, 1, v)); return f.torso(a, y, 0.0335 - 0.007 * smooth(0.42, 0.5, abs(u - 0.5)) + 0.004) })
  const joggers = trousers(kit, f, 'second', cloth, CUFF[skates] + 0.002, 0.95, y => 0.0145 + 0.0065 * smooth(0.6, 0.36, y) - 0.012 * smooth(0.31, 0.25, y), 0.0135, 0.0032)
  for (const side of SIDES) { kit.wear('second', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, CUFF[skates] + 0.02, 0.0095, { nu: 24 }); kit.strip('plain', f.tie.leg(side), '#fff8ee', joggers(side), side * 1.52 - .1, side * 1.52 + .1, 0.31, 0.58, 0.003, 4, 48) }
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
    kit.grid('main', f.tie.torso, 0.61, 6, 24, (u, v) => { const y = lerp(1.1, 1.468, v), w = (v < .75 ? .52*v : .32*(1-v)+.16) + .06*v; return f.torso(side * (edge(y) - 0.02 + u * w), y, 0.0245) }, { flip: side < 0 })
    kit.grid('plain', 'Chest', '#ffffff', 8, 3, (u, v) => { const a = side * lerp(0.1, PI, u), y = lerp(1.474, 1.512, v) - 0.016 * smooth(0.35, 0, u) * (1 - v); const [x, , z] = f.torso(a, 1.488, 0.012 - v * 0.01); return [x, y, z] }, { flip: side < 0 })
    kit.strip('main', f.tie.torso, .72, f.torso, side*.96-.32, side*.96+.32, .958, .018, .028, 10)
  }
  kit.strip('main', 'Chest', .56, f.torso, .68, 1.04, 1.312, .012, .023, 8)
  kit.box('second', 'Chest', 1, f.torso(0.82, 1.335, 0.024), [0.032, 0.018, 0.006], 0.002, turned(0, 40, 14))
  kit.ball('metal', 'Spine', '#2a2f3b', f.torso(0.09, 1.065, 0.022), [0.007, 0.007, 0.004], turned(), 10)
  // The vent at the back.
  kit.line('main', 'Pelvis', 0.55, [f.torso(PI, 0.85, 0.0315), f.torso(PI, 0.93, 0.0275), f.torso(PI, 1, 0.02)], 0.0024, { n: 5, steps: 6 })
  // The tie has its own joints, so that it can flap in the wind.
  const knots: Tie = (_, y) => y > 1.29 ? ['Tie', 'Tie2', smooth(1.375, 1.315, y)] : ['Tie2', 'Tie3', smooth(1.26, 1.2, y)]
  kit.ball('second', 'Tie', 1, [0, 1.462, f.torso(0, 1.462, 0.012)[2]], [0.015, 0.017, 0.012])
  // Both sides, because it flies.
  for (const flip of [true, false]) kit.grid('second', knots, (_, y) => 0.88 + 0.14 * Number(sin(y * 170) > 0), 4, 20, (u, v) => { const y = lerp(1.455, 1.11, v), w = lerp(0.012, 0.03, smooth(0, 0.8, v)) * (1 - smooth(0.9, 1, v) * abs(u - 0.5) * 0.2), x = (u - 0.5) * 2 * w; return [x, y - 0.03 * smooth(0.86, 1, v) * (1 - abs(u - 0.5) * 2), f.torso(0, y, 0.013)[2] - abs(x) * 0.12] }, { flip })
  trousers(kit, f, 'main', cloth, 0.345, 0.99, y => 0.0125 + 0.009 * smooth(0.6, 0.36, y), 0.0085, 0.0018)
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
  kit.box('metal','Pelvis','#f3c750',f.torso(0,.97,.018),[.058,.042,.008],.004)
  for (let i=0;i<5;i++) kit.ball('metal',f.tie.torso,'#f8d16e',f.torso(0,1.04+.059*i,.013),[.0055,.0055,.004],turned(),8)
  for (const s of SIDES) {
    kit.strip('second',f.tie.arm(s),1,f.arm(s),0,TAU,.945,.022,.043,28)
    kit.strip('main',f.tie.torso,.79,f.torso,s*.87-.025,s*.87+.025,.996,.39,.012,2,22)
  }
  // Flares, wide enough to swallow the boots.
  const flares = trousers(kit, f, 'second', cloth, 0.12, 0.975, y => 0.0055 + 0.056 * smooth(0.52, 0.13, y) ** 1.35, .0055, 0.0016)
  for (const side of SIDES) kit.strip('main', f.tie.leg(side), glint, flares(side), side * 1.57 - .25, side * 1.57 + .25, 0.125, 0.78, 0.003, 5, 34)
  skin(kit, f, 'arm', 0.872, 1)
  hands(kit, f.id)
}
function raincoat(kit: Kit, f: Figure, skates: SkateId) {
  const coat: Surface = (a, y, o = 0) => { const [x, h, z] = f.torso(a, max(y, 0.86), o + 0.076 * smooth(1.05, 0.66, y)); return [x, h - max(0, 0.86 - y), z] }
  // Its skirt follows the thighs, most of all at the front.
  const tie: Tie = (x, y, z) => y < 0.9 ? ['Pelvis', 'Thigh' + (x > 0 ? '_L' : '_R'), lerp(0.42 * smooth(0.88, 0.67, y) * smooth(0, 0.13, abs(x)), 0.92 * smooth(0.9, 0.78, y) * smooth(0,.09,abs(x)), smooth(-0.06, 0.07, z))] : (f.tie.torso as (x: number, y: number, z: number) => [string, string, number])(x, y, z)
  kit.wear('main', tie, (_, y) => 0.98 + 0.03 * sin(y * 30), coat, 0.67, 1.484, (y, a) => 0.017 + 0.005 * sin(a * 6 + 0.6) * smooth(1, 0.7, y), { creases: 0.0012, nu: 52, nv: 40 })
  sleeves(kit, f, 'main', 1, 0.925, y => 0.0165 + 0.011 * smooth(1.2, 0.94, y), 0.0016)
  hood(kit, true)
  const yoke = (a: number) => 1.243 + .033*sin(a)**2
  kit.strip('main',f.tie.torso,.76,coat,PI-1.34,PI+1.34,yoke,.062,.024,32,6)
  kit.strip('plain',f.tie.torso,'#e9f1f2',coat,PI-1.34,PI+1.34,yoke,.013,.026,32)
  kit.strip('main',tie,.8,coat,0,TAU,.685,.013,.025,52,2)
  kit.strip('main', tie, 0.86, coat, -0.13, 0.13, 0.7, 0.74, 0.025, 4, 50)
  for (let i = 0; i < 5; i++) { const [x, y, z] = coat(0, 1.36 - i * 0.12, 0.026); kit.ball('plain', tie, '#fff8ee', [x, y, z], [0.0105, 0.0105, 0.0045], turned(), 12) }
  for (const side of SIDES) { kit.strip('main', tie, 0.77, coat, side * .78-.28, side * .78+.28, 0.93, 0.03, 0.0215, 8, 2); kit.strip('plain', f.tie.arm(side), '#e9f1f2', f.arm(side), 0, TAU, 1.02, 0.02, 0.0285, 24, 2) }
  kit.strip('plain', f.tie.torso, '#e9f1f2', coat, 0, TAU, 1.09, 0.024, 0.0215, 52, 2)
  trousers(kit, f, 'second', cloth, CUFF[skates] - 0.018, 0.95, 0.003, 0.004, 0.0004)
  for (const side of SIDES) kit.wear('plain', f.tie.leg(side), rib, f.leg(side), CUFF[skates] - 0.018, CUFF[skates] + 0.07, 0.0085, { nu: 24 })
  skin(kit, f, 'arm', 0.872, 1)
  hands(kit, f.id)
}

/** Contrast binding, elastic underband and long curved inserts like the training references. */
function training(kit: Kit, f: Figure, skates: SkateId) {
  const cropped = f.id === 'woman',
    hem = cropped ? 1.17 : 1.015
  vest(kit, f, hem, 0.006, true)
  if (cropped) {
    kit.wear('skin', f.tie.torso, (_, y) => 0.85 + 0.15 * sin((y - 1.01) * 20), f.torso, 1.018, 1.218, 0, { nu: 40, tuck: 0 })
    kit.ball('skin', 'Spine', 0.53, f.torso(0, 1.085), [0.003, 0.005, 0.001], turned(), 8)
  }
  kit.wear('second', f.tie.torso, rib, f.torso, hem - 0.006, hem + 0.047, 0.009, { nu: 48, nv: 7 })
  kit.strip('second', f.tie.torso, 0.85, f.torso, 0, TAU, a => hem + 0.04 + 0.036 * sin(a) ** 2, 0.013, 0.009, 48)
  const panels = trousers(kit, f, 'second', cloth, CUFF[skates] - 0.018, 1.042, 0.003, 0.005, 0.0005)
  kit.wear('second', f.tie.torso, 0.76, f.torso, 0.978, 1.054, 0.008, { nu: 48, nv: 6 })
  kit.strip('second', f.tie.torso, 1.42, f.torso, 0, TAU, a => 0.956 + 0.024 * sin(a) ** 2, 0.003, 0.01, 48)
  for (const side of SIDES) {
    const tie = f.tie.leg(side),
      leg = panels(side)
    const panel: Surface = (u, y, off = 0) => {
      const t = (y - 0.39) / 0.52
      const centre = 1.45 - 0.75 * sin(t * 2.55) + 0.16 * cos(t * 5)
      const width = (0.04 + 0.65 * t) * smooth(1, 0.8, t) ** 0.46
      return leg(side * (centre + u * width), y, off + 0.0019)
    }
    kit.grid('main', tie, 0.88, 10, 42, (u, v) => panel(2 * u - 1, 0.39 + 0.52 * v), { flip: side < 0 })
    kit.line(
      'main',
      tie,
      1,
      Array.from({ length: 28 }, (_, i) => panel(1, 0.39 + (0.51 * i) / 27, 0.001)),
      0.0017,
    )
    kit.strip('main', tie, 0.8, leg, side * 2.36 - 0.042, side * 2.36 + 0.042, 0.31, 0.52, 0.0018, 2, 40)
    kit.strip('second', f.tie.torso, 0.83, f.torso, side * 1.4 - 0.18, side * 1.4 + 0.18, hem + 0.04, 1.34 - hem, 0.009, 5, 14)
    for (let i = 0; i < 3; i++) kit.strip('main', tie, 1, leg, side * 1.62 - 0.28, side * 1.62 + 0.28, 0.311 + i * 0.014, 0.006, 0.002, 6)
    kit.wear('second', f.tie.arm(side), rib, f.arm(side), 0.925, 0.96, 0.006, { nu: 22 })
  }
  hands(kit, f.id)
}

/** Winged wheel screen print, wrapped around the same folded cloth as the shirt. */
function print(kit: Kit, f: Figure, on: Surface, back: boolean) {
  const tie = f.tie.torso,
    mid = back ? PI : 0,
    scale = back ? 1.18 : 1
  const at = (x: number, y: number, depth = 0) => on(mid + x * scale * 5.8, 1.256 + y * scale, 0.002 + depth)
  const ring = (r: number, w: number, colour: string) =>
    kit.grid(
      'plain',
      tie,
      colour,
      48,
      2,
      (u, v) => {
        const a = TAU * u,
          radius = r + v * w
        return at(radius * sin(a), radius * cos(a), 0.001)
      },
      { round: true },
    )
  for (let i = 0; i < 24; i++) {
    kit.grid('plain', tie, i % 2 ? '#ef6840' : '#faad56', 2, 4, (u, v) => {
      const a = (TAU * (i + 0.55 * v + 0.6 * u)) / 24,
        r = 0.064 + v * (i % 2 ? 0.025 : 0.038)
      return at(sin(a) * r, cos(a) * r)
    })
  }
  for (const s of SIDES)
    for (let i = 0; i < 3; i++) {
      kit.grid('plain', tie, '#fff2d9', 8, 2, (u, v) => {
        const x = 0.052 + u * (0.086 - 0.015 * i)
        return at(s * x, 0.028 - 0.023 * i + 0.029 * u * u + 0.013 * v * (1 - u ** 4), 0.0015)
      })
    }
  ring(0.04, 0.016, '#fff2d9')
  ring(0.029, 0.004, '#f16642')
  ring(0.008, 0.01, '#fff2d9')
}

function street(kit: Kit, f: Figure, skates: SkateId) {
  const shirt = tee(kit, f, 1.35)
  print(kit, f, shirt, false)
  print(kit, f, shirt, true)
  kit.strip('plain', f.tie.torso, '#fa6439', shirt, 0.74, 0.96, 0.868, 0.019, 0.002, 6)
  const cuff = CUFF[skates] - 0.006
  const pants = trousers(
    kit,
    f,
    'second',
    cloth,
    cuff,
    0.975,
    y => 0.014 + 0.014 * smooth(0.8, 0.6, y) + 0.01 * smooth(0.5, 0.29, y) - 0.02 * smooth(0.33, cuff, y),
    0.013,
    0.0033,
  )
  for (const s of SIDES) {
    const on = pants(s),
      tie = f.tie.leg(s)
    kit.strip('second', tie, 0.67, on, 0, TAU, cuff, 0.032, 0.0025, 32)
    kit.strip('second', tie, 0.63, on, s * 1.58 - 0.025, s * 1.58 + 0.025, cuff + 0.03, 0.84 - cuff, 0.0025, 2, 42)
    // Box pleats and flap over a gusseted pocket on each thigh.
    const pocket: Surface = (u, y, extra = 0) => {
      const expand = smooth(0.5, 0.38, abs(u)) * smooth(0.563, 0.594, y) * smooth(0.747, 0.728, y)
      return on(s * (1.45 + u * 1.6), y, 0.003 + extra + expand * (0.016 + 0.003 * cos(18 * u)))
    }
    kit.grid('second', tie, 0.91, 16, 14, (u, v) => pocket(u - 0.5, 0.563 + 0.184 * v), { flip: s < 0 })
    kit.grid('second', tie, 0.74, 16, 6, (u, v) => pocket(u - 0.5, 0.689 + 0.055 * v + 0.016 * abs(2 * u - 1), 0.005), { flip: s < 0 })
    for (const x of [-0.34, 0.34]) kit.ball('metal', tie, '#443a2f', pocket(x, 0.72, 0.006), [0.006, 0.006, 0.006], turned(), 8)
    kit.line(
      'second',
      tie,
      1.26,
      [-0.45, -0.25, 0, 0.25, 0.45].map(u => pocket(u, 0.692 + 0.031 * abs(u), 0.005)),
      0.0013,
    )
    kit.strip('second', tie, 0.8, on, s * 2.78 - 0.42, s * 2.78 + 0.42, 0.76, 0.088, 0.004, 10, 8)
  }
  hands(kit, f.id)
}
