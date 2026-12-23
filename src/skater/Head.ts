import { BufferGeometry, Float32BufferAttribute } from 'three'
import { lerp, smooth } from '../sim/Noise.ts'
import { TALL, type BodyId } from './Body.ts'
import type { HelmetId } from './Helmets.ts'
import { TAU, between, turned } from './Kit.ts'
import type { Kit, Shade, V3 } from './Kit.ts'

const { abs, cos, sin, exp, sqrt } = Math
const bell = (t: number) => exp(-t * t)
const skull = [
  [1.555, 0.002, 0.002, 0.052],
  [1.559, 0.024, 0.022, 0.045],
  [1.57, 0.043, 0.045, 0.032],
  [1.59, 0.059, 0.061, 0.022],
  [1.62, 0.069, 0.077, 0.012],
  [1.653, 0.078, 0.088, 0.006],
  [1.684, 0.078, 0.093, 0.003],
  [1.72, 0.08, 0.095, 0],
  [1.756, 0.074, 0.089, -0.004],
  [1.79, 0.05, 0.058, -0.006],
  [1.802, 0.002, 0.002, -0.006],
]
const sides = [-1, 1] as const

// The CC0 Blender Studio heads in scripts/skater/faces.py share eye height and rig space.
// The last few points on each head are landmarks for the brows, lashes and freckles.
const EYE = TALL.eye
async function faces() {
  const url = import.meta.env.SSR
    ? (await import('../../public/assets/models/faces.bin?url&inline')).default
    : import.meta.env.BASE_URL + 'assets/models/faces.bin'
  const response = await fetch(url)
  if (!response.ok) throw new Error('Could not load the skaters’ faces')
  const data = new Int16Array(await response.arrayBuffer())
  let i = 0
  function read() {
    // The triangle index count is unsigned and can exceed 32,767.
    const n = data[i++],
      m = data[i++],
      count = data[i++] & 0xffff
    const shape = new BufferGeometry()
    const position = Float32Array.from(data.subarray(i, i + n * 3), value => value / 20000)
    shape.setAttribute('position', new Float32BufferAttribute(position, 3))
    shape.translate(0, EYE, 0)
    i += n * 3
    const marks = Array.from({ length: m }, (): V3 => [data[i++] / 20000, EYE + data[i++] / 20000, data[i++] / 20000])
    shape.setIndex(Array.from(data.subarray(i, i + count)))
    shape.computeVertexNormals()
    i += count
    return { shape, marks }
  }
  return { woman: read(), man: read() }
}
const heads = await faces()

function features(kit: Kit, id: BodyId) {
  const { shape, marks } = heads[id],
    her = id === 'woman'
  const complexion: Shade = (x, y, z) => {
    const u = abs(x),
      v = y - EYE
    const front = smooth(0.048, 0.076, z)
    const cheek = bell((u - 0.04) / 0.022) * bell((v + 0.035) / 0.021) * front
    const flush = 0.21 * cheek + 0.13 * bell(u / 0.018) * bell((v + 0.038) / 0.012) * front
    const socket = bell((u - 0.033) / 0.023) * bell((v - 0.007) / 0.014) * front
    const jaw = her ? 0 : 0.18 * smooth(-0.046, -0.077, v) * smooth(-0.127, -0.108, v) * smooth(-0.03, 0.06, z),
      shade = 1 - jaw - 0.23 * smooth(0.025, 0.061, v) - 0.14 * smooth(0.035, -0.024, z) - 0.16 * socket
    const line = v + (her ? 0.0715 : 0.073) - (her ? 0.0068 : 0.0058) * smooth(0.002, 0.028, u)
    const lips = smooth(her ? 0.029 : 0.032, 0.018, u) * smooth(her ? 0.012 : 0.011, 0.005, abs(line)) * front
    const crease = lips * bell(line / 0.0027)
    return [
      shade * (1 - 0.48 * crease),
      shade * (1 - flush - (her ? 0.5 : 0.32) * lips - 0.28 * crease),
      shade * (1 - 0.78 * flush - (her ? 0.38 : 0.26) * lips - 0.32 * crease),
    ]
  }
  kit.add(
    'skin',
    (x, y, z) => ['Head', 'Eyes', smooth(0.052, 0.07, z) * smooth(0.027, 0.015, abs(abs(x) - 0.033)) * smooth(0.02, 0.009, abs(y - EYE))],
    complexion,
    shape,
  )
  for (const s of sides) {
    // The cornea curves over a ringed iris. Recess the globe behind the lids.
    const pupil = (r: number, a: number): V3 => {
      const dx = r * cos(a),
        dy = r * sin(a) + 0.0005
      return [s * 0.033 + dx, EYE + dy, 0.0777 + 0.0121 * sqrt(Math.max(0, 1 - (dx / 0.0155) ** 2 - (dy / 0.0158) ** 2))]
    }
    kit.ball('eyes', 'Eyes', '#fff5e9', [s * 0.033, EYE, 0.0776], [0.0155, 0.0158, 0.012], turned(), 28)
    const rings = [0, 0.004, 0.0047, 0.0052, 0.0065, 0.0077, 0.0082, 0.00865]
    kit.grid(
      'eyes',
      'Eyes',
      (x, y) => {
        const r = Math.hypot(x - s * 0.033, y - EYE - 0.0005)
        if (r < 0.00485) return '#170f1d'
        if (r > 0.0078) return '#321924'
        const gold = 0.6 + 0.22 * sin(19 * Math.atan2(y - EYE - 0.0005, x - s * 0.033)) - (0.25 * (y - EYE)) / 0.007
        return [gold * 0.31, gold * 0.119, gold * 0.039]
      },
      48,
      rings.length - 1,
      (u, v) => pupil(rings[Math.round(v * (rings.length - 1))], TAU * u),
      { round: true, flip: true },
    )
    for (const [dx, dy, r] of [
      [-0.0024, 0.0034, 0.00185],
      [0.003, -0.0012, 0.0007],
    ]) {
      kit.ball('eyes', 'Eyes', '#fffefa', [s * 0.033 + dx, EYE + dy, 0.0896], [r, r, r * 0.5], turned(), 10)
    }
    kit.sweep(
      'eyes',
      'Eyes',
      '#321e24',
      marks.slice(0, 8).map(([x, y, z], i) => [x * s, y, z + 0.00065, (her ? 0.00128 : 0.0009) * [0.12, 0.6, 0.9, 1, 1.1, 1.25, 1.2, 0.15][i]]),
    )
    kit.sweep(
      'hair',
      'Head',
      0.64,
      marks.slice(8, 14).map(([x, y, z], i) => [x * s, y, z + 0.00045, (her ? 0.00275 : 0.0036) * [0.5, 1, 1, 0.83, 0.53, 0.08][i]]),
    )
    if (her)
      for (const [x, y, z] of marks.slice(14))
        kit.ball('skin', 'Head', [0.6, 0.41, 0.35], [x * s, y, z + 0.0003], [0.00086, 0.00085, 0.00075], turned(), 6)
    if (her) kit.ball('metal', 'Head', '#f9cd75', [s * 0.081, 1.633, 0.0005], [0.004, 0.004, 0.004], turned(), 10)
  }
}

export function head(kit: Kit, id: BodyId, style: HelmetId) {
  const her = id === 'woman',
    wide = her ? 0.96 : 1,
    full = style === 'full-face'
  kit.grid(
    'skin',
    'Neck',
    (_, y) => 0.7 + 0.3 * smooth(1.567, 1.488, y),
    28,
    12,
    (u, v) => {
      const a = TAU * u,
        y = lerp(1.47, 1.618, v)
      const r = (her ? 0.041 : 0.051) + 0.01 * smooth(1.535, 1.457, y) + 0.005 * smooth(1.55, 1.61, y)
      return [r * sin(a), y, -0.008 + r * 1.05 * cos(a)]
    },
    { round: true },
  )

  features(kit, id)

  kit.grid(
    'hair',
    'Head',
    (x, y) => 0.78 + 0.16 * sin(x * 372 + y * 72),
    44,
    14,
    (u, v) => {
      const a = lerp(1.07, TAU - 1.07, u),
        y = lerp((her ? 1.589 : 1.608) + 0.075 * abs(cos(a / 2)), 1.732, v)
      const [rx, rz, oz] = between(skull, y),
        r = smooth(0, 0.24, v) * smooth(0, 0.12, Math.min(u, 1 - u)) * (her ? 0.012 : 0.007)
      // Curve around the exposed ear and taper into the hairline behind it.
      const ear = bell((cos(a) + 0.13) / 0.32) * smooth(1.698, 1.665, y)
      return [(rx + r - ear * 0.018) * sin(a) * wide, y, oz + (rz + r) * cos(a)]
    },
  )
  for (const s of sides)
    for (let i = 0; i < 3; i++) {
      const d = i * 0.004
      kit.sweep('hair', 'Head', 1 - i * 0.11, [
        [s * 0.047, 1.743, 0.069, 0.01],
        [s * (0.065 + d), 1.71, 0.054 - d, 0.009],
        [s * (0.071 + d), 1.669, 0.036 - d, 0.005],
        [s * (0.069 + d), (her ? 1.622 : 1.651) + d, 0.023 - d, 0.0005],
      ])
    }
  if (!her) return
  // Individual swept locks share the spring at the hair tie.
  const drop = full ? 0.009 : 0
  kit.sweep('hair', 'Head', 0.85, [
    [0, 1.652, -0.068, 0.034],
    [0, 1.638 - drop, -0.104, 0.022],
    [0, 1.64 - drop, -0.14, 0.017],
  ])
  kit.rod('second', 'Hair', 1, [0, 1.638 - drop, -0.124], [0, 1.641 - drop, -0.142], 0.022, 0.021)
  for (let i = 0; i < 8; i++) {
    const a = (TAU * i) / 8,
      dx = sin(a),
      dz = cos(a)
    kit.sweep(
      'hair',
      'Hair',
      (_, y) => 0.79 + 0.14 * cos(3 * a + y * 18),
      [
        [0.007 * dx, 1.64 - drop + 0.007 * dz, -0.136, 0.01],
        [0.014 * dx, 1.635 - drop + 0.012 * dz, -0.166, 0.014],
        [0.019 * dx, 1.586, -0.194 + 0.017 * dz, 0.017],
        [0.02 * dx + 0.005, 1.506, -0.194 + 0.014 * dz, 0.014],
        [0.016 * dx + 0.014, 1.432, -0.186 + 0.012 * dz, 0.009],
        [0.016 * dx + 0.012, 1.385 + 0.029 * dz, -0.203 + 0.01 * dz, 0.0004],
      ],
      8,
      18,
    )
  }
}
