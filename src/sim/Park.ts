import { clamp, mulberry32, smooth } from './Noise.ts'
import type { Grows, ParkData, Point } from './Parks.ts'

const { PI, abs, atan2, ceil, cos, floor, hypot, max, min, round, sin } = Math, TAU = PI * 2
/** Metres between the points of a path, the width of the pavement, and how far a junction reaches from its middle. */
export const GAP = 0.5
export const WIDTH = 5
/** Height of the top of the seat, in metres above the bench's base. */
export const SEAT = 0.456
export const RIM = 12
/** Metres per cell of the park's map. */
export const CELL = 0.25
/** The furthest from a path that the map measures. */
export const REACH = 8

/** One way along a path, or one way through a junction. You always move from the first point to the last. */
export interface Lane {
  id: number
  /** x, z pairs, evenly spaced. */
  points: Float64Array
  length: number
  /** The path this is, or -1 in a junction. Both ways along a path share a number. */
  path: number
  grows: Grows
  /** On a path: the junction at its end, turning left then right. In a junction: the path it leads to. */
  next: Lane[]
}
export interface Tree { x: number; z: number; /** Radius of the crown, and the height of its middle. */ r: number; h: number; evergreen: boolean; look: number }
/** Somewhere a season puts something: a puddle, a sprinkler, a leaf pile, frost. */
export interface Spot { x: number; z: number; path: number; heading: number; across: number; under: 'trees' | 'lawn' }
export interface Where { x: number; z: number; heading: number }
/** The centre of a seat, facing the path. Distances use the forward lane. */
export interface Bench extends Where { path: number; s: number; across: number }

/** Spaces points evenly along a line, keeping both ends. */
function even(line: Point[], gap = GAP) {
  let total = 0
  for (let i = 1; i < line.length; i++) total += hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1])
  const n = max(1, round(total / gap)), step = total / n, out = [line[0]!]
  let gone = 0
  for (let i = 1; i < line.length && out.length < n; i++) {
    const [ax, az] = line[i - 1]!, [bx, bz] = line[i]!, l = hypot(bx - ax, bz - az)
    while (out.length < n && out.length * step <= gone + l) { const t = (out.length * step - gone) / l; out.push([ax + (bx - ax) * t, az + (bz - az) * t]) }
    gone += l
  }
  out.push(line.at(-1)!)
  return { points: Float64Array.from(out.flat()), length: total }
}
/** A smooth curve through the points, leaving and arriving in the given directions. */
function curve(points: Point[], leave: Point, arrive: Point) {
  const far = (i: number, j: number) => hypot(points[j]![0] - points[i]![0], points[j]![1] - points[i]![1]), last = points.length - 1, line: Point[] = []
  const slope = points.map((_, i): Point => i === 0 ? [leave[0] * far(0, 1), leave[1] * far(0, 1)] : i === last ? [arrive[0] * far(last - 1, last), arrive[1] * far(last - 1, last)]
    : [(points[i + 1]![0] - points[i - 1]![0]) / 2, (points[i + 1]![1] - points[i - 1]![1]) / 2])
  for (let i = 0; i < last; i++) for (let k = 0; k < 120; k++) {
    const t = k / 120, a = 2 * t ** 3 - 3 * t * t + 1, b = t ** 3 - 2 * t * t + t, c = 3 * t * t - 2 * t ** 3, d = t ** 3 - t * t
    const at = (q: 0 | 1) => a * points[i]![q] + b * slope[i]![q] + c * points[i + 1]![q] + d * slope[i + 1]![q]
    line.push([at(0), at(1)])
  }
  line.push(points[last]!)
  return even(line)
}
const backwards = (p: Float64Array) => { const q = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { q[i] = p[p.length - 2 - i]!; q[i + 1] = p[p.length - 1 - i]! } return q }

/** A park worked out from its data: the ways through it, the lie of the land, the trees, and a map of how near the paths are. */
export class Park {
  readonly data: ParkData
  /** Both ways along path n are at 2n and 2n + 1. The junctions follow. */
  readonly lanes: Lane[] = []
  readonly paths: number
  readonly trees: Tree[] = []
  readonly bushes: Tree[] = []
  readonly benches: Bench[] = []
  readonly lamps: Where[] = []
  readonly spots: Spot[] = []
  /** The corner of the map, and its size in cells. */
  readonly x: number
  readonly z: number
  readonly columns: number
  readonly rows: number
  /** Metres to the middle of the nearest path, up to REACH, for each cell. */
  readonly near: Float32Array
  private river?: { points: Float64Array; width: number }
  /** Metres from the water, worked out once for every other metre of the park. */
  private wet?: { cells: Float32Array; columns: number; rows: number }

  constructor(data: ParkData) {
    this.data = data
    this.paths = data.paths.length
    this.link()
    if (data.river) { const { points: p, width } = data.river; this.river = { points: curve(p, [1, 0], [1, 0]).points, width } }
    const xs = Object.values(data.nodes).map(n => n[0]), zs = Object.values(data.nodes).map(n => n[1]), margin = 52
    this.x = floor(min(...xs) - margin); this.z = floor(min(...zs) - margin)
    this.columns = ceil((max(...xs) + margin - this.x) / CELL); this.rows = ceil((max(...zs) + margin - this.z) / CELL)
    this.near = this.measure()
    if (data.ponds.length || this.river) {
      const columns = ceil(this.columns * CELL / 2) + 2, rows = ceil(this.rows * CELL / 2) + 2, cells = new Float32Array(columns * rows)
      for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) cells[j * columns + i] = this.edge(this.x + i * 2, this.z + j * 2)
      this.wet = { cells, columns, rows }
    }
    this.plant()
    this.furnish()
    this.scatter()
  }

  private link() {
    const { nodes, paths } = this.data, arms: Record<string, { path: number; end: 0 | 1; angle: number }[]> = {}
    // Turn each junction so that its three arms are 120° apart, as close as possible to where the paths want to go.
    for (const name in nodes) {
      const [x, z] = nodes[name]!, list = paths.flatMap(([a, b, via], path) => [...(a === name ? [{ path, end: 0 as const, to: via[0]! }] : []), ...(b === name ? [{ path, end: 1 as const, to: via.at(-1)! }] : [])])
        .map(a => ({ ...a, angle: atan2(a.to[1] - z, a.to[0] - x) })).sort((a, b) => a.angle - b.angle)
      if (list.length !== 3) throw new Error(`Junction ${name} joins ${list.length} paths`)
      const off = list.map((a, i) => a.angle - i * TAU / 3), turn = atan2(off.reduce((s, o) => s + sin(o), 0), off.reduce((s, o) => s + cos(o), 0))
      arms[name] = list.map((a, i) => ({ path: a.path, end: a.end, angle: turn + i * TAU / 3 }))
    }
    const rim = (name: string, angle: number): Point => [nodes[name]![0] + cos(angle) * RIM, nodes[name]![1] + sin(angle) * RIM]
    const add = (line: { points: Float64Array; length: number }, path: number, grows: Grows) => { const lane: Lane = { id: this.lanes.length, ...line, path, grows, next: [] }; this.lanes.push(lane); return lane }
    paths.forEach(([a, b, via, grows], i) => {
      const p = arms[a]!.find(q => q.path === i && q.end === 0)!.angle, q = arms[b]!.find(q => q.path === i && q.end === 1)!.angle
      const line = curve([rim(a, p), ...via, rim(b, q)], [cos(p), sin(p)], [-cos(q), -sin(q)])
      add(line, i, grows); add({ points: backwards(line.points), length: line.length }, i, grows)
    })
    for (const name in arms) for (const from of arms[name]!) {
      const into = this.lanes[from.path * 2 + (from.end ? 0 : 1)]!
      const ways = arms[name]!.filter(a => a !== from).map(to => {
        const [px, pz] = rim(name, from.angle), [qx, qz] = rim(name, to.angle), [cx, cz] = nodes[name]!, line: Point[] = []
        for (let k = 0; k <= 48; k++) { const t = k / 48, a = (1 - t) ** 2, b = 2 * t * (1 - t), c = t * t; line.push([a * px + b * cx + c * qx, a * pz + b * cz + c * qz]) }
        const lane = add(even(line), -1, into.grows)
        lane.next.push(this.lanes[to.path * 2 + (to.end ? 1 : 0)]!)
        // Positive when it bears right.
        return { lane, right: (cx - px) * (qz - cz) - (cz - pz) * (qx - cx) }
      })
      into.next.push(...ways.sort((a, b) => a.right - b.right).map(w => w.lane))
    }
  }

  /** The middle of a lane, `s` metres along it. */
  at(lane: Lane, s: number): Where {
    const { points: p, length } = lane, n = p.length / 2 - 1, f = clamp(s / length, 0, 1) * n, i = min(n - 1, floor(f)), t = f - i, j = i * 2
    // The heading eases from one piece to the next, so nothing twitches.
    const way = (k: number) => { const q = clamp(k, 0, n - 1) * 2; return [p[q + 2]! - p[q]!, p[q + 3]! - p[q + 1]!] as const }
    const a = way(t < 0.5 ? i - 1 : i), b = way(t < 0.5 ? i : i + 1), u = t < 0.5 ? t + 0.5 : t - 0.5
    return { x: p[j]! + (p[j + 2]! - p[j]!) * t, z: p[j + 1]! + (p[j + 3]! - p[j + 1]!) * t, heading: atan2(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u) }
  }

  private measure() {
    const near = new Float32Array(this.columns * this.rows).fill(REACH), cells = ceil(REACH / CELL)
    for (const { points: p, path, id } of this.lanes) if (path < 0 || id % 2 === 0) for (let i = 0; i < p.length; i += 2) {
      const cx = round((p[i]! - this.x) / CELL), cz = round((p[i + 1]! - this.z) / CELL)
      for (let z = max(0, cz - cells); z <= min(this.rows - 1, cz + cells); z++) for (let x = max(0, cx - cells); x <= min(this.columns - 1, cx + cells); x++) {
        const d = hypot(this.x + x * CELL - p[i]!, this.z + z * CELL - p[i + 1]!), k = z * this.columns + x
        if (d < near[k]!) near[k] = d
      }
    }
    return near
  }
  /** Metres to the middle of the nearest path, up to REACH. */
  clear(x: number, z: number) {
    const cx = round((x - this.x) / CELL), cz = round((z - this.z) / CELL)
    return cx < 0 || cz < 0 || cx >= this.columns || cz >= this.rows ? REACH : this.near[cz * this.columns + cx]!
  }

  /** Metres from the water's edge: negative in the water. */
  shore(x: number, z: number) {
    if (!this.wet) return 1e3
    const { cells, columns, rows } = this.wet, fx = clamp((x - this.x) / 2, 0, columns - 1.001), fz = clamp((z - this.z) / 2, 0, rows - 1.001), i = floor(fx), j = floor(fz), u = fx - i, v = fz - j, k = j * columns + i
    return (cells[k]! * (1 - u) + cells[k + 1]! * u) * (1 - v) + (cells[k + columns]! * (1 - u) + cells[k + columns + 1]! * u) * v
  }
  private edge(x: number, z: number) {
    let d = 1e3
    for (const [px, pz, rx, rz] of this.data.ponds) { const k = hypot((x - px) / rx, (z - pz) / rz); d = min(d, (k - 1) * min(rx, rz)) }
    if (this.river) { const { points: p, width } = this.river; for (let i = 0; i < p.length; i += 4) d = min(d, hypot(x - p[i]!, z - p[i + 1]!) - width / 2) }
    return d
  }
  /** The height you skate at. It is level around water, and doesn't dip under a bridge. */
  height(x: number, z: number) {
    const level = smooth(4, 42, this.shore(x, z))
    return level * this.data.hills * (1.25 * sin(x * 0.021 + z * 0.009 + 0.6) + 0.9 * sin(z * 0.027 - x * 0.012 + 2.1) + 0.35 * sin(x * 0.051 + z * 0.043))
  }
  /** The height of the ground, which is lower in the water. */
  ground(x: number, z: number) { return this.height(x, z) - 1.4 * smooth(1.2, -2.6, this.shore(x, z)) }

  private plant() {
    const { evergreen, seed, places, nodes } = this.data, random = mulberry32(seed)
    const free = (x: number, z: number, gap: number) => this.clear(x, z) >= gap && this.shore(x, z) > 3 && places.every(p => hypot(p.x - x, p.z - z) > (p.kind === 'glasshouse' ? 21 : 11))
    const tree = (x: number, z: number, green = random() < evergreen, big = 0) => {
      if (!free(x, z, WIDTH / 2 + 1.35) || this.trees.some(t => hypot(t.x - x, t.z - z) < 4.5)) return
      const r = 2.8 + random() * 1.7 + big
      this.trees.push({ x, z, r, h: r * 1.75 + 1.5, evergreen: green, look: random() })
    }
    for (let i = 0; i < this.paths; i++) {
      const { points: p, grows } = this.lanes[i * 2]!, chance = { wood: 0.55, trees: 0.13, open: 0.012, avenue: 0 }[grows]
      for (let k = 10; k < p.length / 2 - 10; k++) {
        const x = p[k * 2]!, z = p[k * 2 + 1]!, dx = (p[k * 2 + 2]! - x) / GAP, dz = (p[k * 2 + 3]! - z) / GAP
        if (grows === 'avenue' && k % 14 === 0) for (const d of [-4.6, 4.6]) tree(x - dz * d, z + dx * d, false, 1.3)
        if (random() < chance) { const d = (random() < 0.5 ? -1 : 1) * (4 + random() ** 1.6 * 14); tree(x - dz * d, z + dx * d, undefined, grows === 'wood' ? 0.8 : 0.3) }
        if (random() < 0.035) { const d = (random() < 0.5 ? -1 : 1) * (4 + random() * 5), bx = x - dz * d, bz = z + dx * d; if (free(bx, bz, WIDTH / 2 + 1)) this.bushes.push({ x: bx, z: bz, r: 0.6 + random() * 0.7, h: 0.5, evergreen: random() < 0.5, look: random() }) }
      }
    }
    // The edge of the park: trees all round, so there is always something behind the lawns.
    const cx = Object.values(nodes).reduce((s, n) => s + n[0], 0) / Object.keys(nodes).length, cz = Object.values(nodes).reduce((s, n) => s + n[1], 0) / Object.keys(nodes).length
    const w = this.columns * CELL / 2 - 9, d = this.rows * CELL / 2 - 9
    for (let a = 0; a < 230; a++) { const t = a / 230 * TAU, k = 1 - random() * 0.09, c = cos(t), s = sin(t), q = (abs(c) ** 4 + abs(s) ** 4) ** -0.25; tree(cx + c * q * w * k, cz + s * q * d * k, random() < evergreen + 0.2, 0.9) }
  }

  /** Both the scenery and the skater need the same clear places beside the paths. */
  private furnish() {
    const { start, places } = this.data
    const beside = (path: number, s: number, across: number, gap: number) => {
      const p = this.at(this.lanes[path * 2]!, s), { heading } = p
      const x = p.x - cos(heading) * across, z = p.z + sin(heading) * across
      if (this.clear(x, z) > WIDTH / 2 + 0.4 && this.shore(x, z) > 1.2 && this.trees.every(t => hypot(t.x - x, t.z - z) > gap) && places.every(p => hypot(p.x - x, p.z - z) > 8.5))
        return { x, z, heading, path, s, across }
    }
    const bench = (path: number, s: number, side: number) => {
      const p = beside(path, s, side * 3.42, 1.3)
      if (p && this.bushes.every(b => hypot(b.x - p.x, b.z - p.z) > b.r + 0.55))
        this.benches.push({ ...p, heading: p.heading + side * PI / 2 })
    }
    bench(start, 14.1, 1)
    for (let i = 0; i < this.paths; i++) {
      const { length } = this.lanes[i * 2]!
      for (let s = i === start ? 52 : 26, k = i; s < length - 12; s += 43, k++) bench(i, s, k % 2 ? 1 : -1)
      for (let s = 17, k = i; s < length - 8; s += 31, k++) {
        const p = beside(i, s, k % 2 ? 3.05 : -3.05, 0.8)
        if (p && this.benches.every(b => hypot(b.x - p.x, b.z - p.z) > 1.3)) this.lamps.push(p)
      }
    }
  }

  private scatter() {
    const random = mulberry32(this.data.seed + 77)
    for (let i = 0; i < this.paths; i++) {
      const lane = this.lanes[i * 2]!, put = (s: number, across: number) => { const { x, z, heading } = this.at(lane, s); return { x: x - cos(heading) * across, z: z + sin(heading) * across, path: i, heading, across } }
      const every = lane.grows === 'open' ? 34 : 27, n = max(1, round((lane.length - 16) / every))
      for (let k = 0; k < n; k++) {
        const s = 8 + (k + 0.5 + (random() - 0.5) * 0.4) * (lane.length - 16) / n
        const at = put(s, (random() - 0.5) * 2.6)
        // Nothing grows on a bridge.
        if (this.shore(at.x, at.z) > 3) this.spots.push({ ...at, under: lane.grows === 'open' ? 'lawn' : 'trees' })
      }
    }
  }
}
