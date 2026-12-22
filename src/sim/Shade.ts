import { clamp, noise, smooth } from './Noise.ts'
import { CELL } from './Park.ts'
import type { Park } from './Park.ts'

export const SEASON_IDS = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = typeof SEASON_IDS[number]
/** How high the sun is in degrees, and how much light the leaves stop. */
export const SUNS: Record<Season, { up: number; leaf: number }> = {
  spring: { up: 42, leaf: 0.65 }, summer: { up: 58, leaf: 0.85 }, autumn: { up: 32, leaf: 0.7 }, winter: { up: 20, leaf: 0.5 },
}
/** How fast the glow changes, and how much it leans towards filling. */
const PACE = 0.056
const KIND = 1.12
/** Evergreens stop this much light all year. */
const EVERGREEN = 0.9
/** Where the sun is, from +x towards +z: the south-west, for a long, warm afternoon. */
export const AROUND = 145 * Math.PI / 180

export interface Sun { x: number; y: number; z: number }
export function sunOf(season: Season): Sun {
  const up = SUNS[season].up * Math.PI / 180
  return { x: Math.cos(AROUND) * Math.cos(up), y: Math.sin(up), z: Math.sin(AROUND) * Math.cos(up) }
}

/** Anything that throws a shadow the map should know about: a ball in the air. */
interface Ball { x: number; z: number; r: number; h: number; stops: number }
const balls = (park: Park, season: Season): Ball[] => [
  ...park.trees.map(t => ({ x: t.x, z: t.z, r: t.r, h: t.h, stops: t.evergreen ? EVERGREEN : SUNS[season].leaf })),
  ...park.data.places.filter(p => p.kind === 'bandstand' || p.kind === 'boathouse').map(p => ({ x: p.x, z: p.z, r: 5, h: 4, stops: 0.95 })),
]
/** How far into a ball's shadow a point on the ground is: 0 in the middle, 1 at its edge. */
function within(b: Ball, x: number, z: number, sun: Sun) {
  const flat = Math.hypot(sun.x, sun.z), ux = -sun.x / flat, uz = -sun.z / flat, far = b.h * flat / sun.y
  const px = x - b.x - ux * far, pz = z - b.z - uz * far
  return Math.hypot((px * ux + pz * uz) * sun.y, px * uz - pz * ux) / b.r
}
/** The sunlight at a point, worked out directly. The map is this, with soft edges and gaps between the leaves. */
export function lightAt(park: Park, season: Season, x: number, z: number) {
  const sun = sunOf(season)
  return balls(park, season).reduce((light, b) => within(b, x, z, sun) < 1 ? light * (1 - b.stops) : light, 1)
}

/** The sunlight over the whole park: 0 in deep shade to 1 in full sun. The ground is painted from it and the glow reads it. */
export class Light {
  readonly season: Season
  readonly cells: Float32Array
  /** How much of the glow a second in full sun adds, and a second in full shade takes. */
  readonly fill: number
  readonly cool: number
  private park: Park
  constructor(park: Park, season: Season) {
    this.park = park; this.season = season
    const { columns, rows } = park, cells = this.cells = new Float32Array(columns * rows).fill(1), sun = sunOf(season), flat = Math.hypot(sun.x, sun.z)
    for (const b of balls(park, season)) {
      const far = b.h * flat / sun.y, cx = b.x - sun.x / flat * far, cz = b.z - sun.z / flat * far, reach = b.r / sun.y
      const x0 = clamp(Math.floor((cx - reach - park.x) / CELL), 0, columns), x1 = clamp(Math.ceil((cx + reach - park.x) / CELL), 0, columns)
      const z0 = clamp(Math.floor((cz - reach - park.z) / CELL), 0, rows), z1 = clamp(Math.ceil((cz + reach - park.z) / CELL), 0, rows)
      for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) {
        const x = park.x + i * CELL, z = park.z + j * CELL, d = within(b, x, z, sun)
        if (d > 1.12) continue
        // Dapples: small gaps in the leaves, wider towards the edge of the crown.
        const gap = smooth(0.16, 0.62, noise(x * 1.15, z * 1.15, 31) + d * 0.2) * 0.6
        cells[j * columns + i]! *= 1 - b.stops * smooth(1.12, 0.84, d) * (1 - gap)
      }
    }
    // Some parks and seasons are much sunnier than others. Setting the pace from the average along the paths means that shade always
    // counts for something, and golden light always comes back.
    let sum = 0, n = 0
    for (const { points: p, path } of park.lanes) if (path >= 0) for (let i = 0; i < p.length; i += 4) { sum += this.at(p[i]!, p[i + 1]!); n++ }
    const mean = clamp(sum / n, 0.4, 0.85)
    this.fill = PACE * (1 - mean) * KIND; this.cool = PACE * mean
  }
  /** Read between the cells, as the graphics card does. */
  at(x: number, z: number) {
    const { park: p, cells } = this, fx = clamp((x - p.x) / CELL, 0, p.columns - 1.001), fz = clamp((z - p.z) / CELL, 0, p.rows - 1.001)
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * p.columns + i
    return (cells[k]! * (1 - u) + cells[k + 1]! * u) * (1 - v) + (cells[k + p.columns]! * (1 - u) + cells[k + p.columns + 1]! * u) * v
  }
}
