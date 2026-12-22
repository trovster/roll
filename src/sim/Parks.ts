/** Each park is data: junctions that join exactly three paths, the paths between them, and what stands where. Metres, x east, z south. */
export type Grows = 'avenue' | 'wood' | 'trees' | 'open'
export type PlaceKind = 'bandstand' | 'jetty' | 'glasshouse' | 'boathouse' | 'fountain'
export type Point = readonly [x: number, z: number]
export interface ParkData {
  name: string
  about: string
  nodes: Record<string, Point>
  /** From, to, the points in between, and what grows along it. */
  paths: [from: string, to: string, via: Point[], grows: Grows][]
  /** Ellipses of still water: centre, then half its width and depth. */
  ponds: [x: number, z: number, rx: number, rz: number][]
  /** A river, as points along its middle, and its width. Paths may cross it, and get a bridge. */
  river?: { points: Point[]; width: number }
  places: { kind: PlaceKind; x: number; z: number; turn?: number }[]
  /** How far the ground rises and falls, in metres. */
  hills: number
  /** The first path you skate, which should be sunny. */
  start: number
  /** How likely a tree is to be an evergreen. */
  evergreen: number
  seed: number
}
export const PARK_IDS = ['bandstand', 'riverside', 'arboretum'] as const
export type ParkId = typeof PARK_IDS[number]

export const PARKS: Record<ParkId, ParkData> = {
  bandstand: {
    name: 'Bandstand Park', about: 'A pond, a tree tunnel and wide lawns.',
    nodes: { A: [-118, -84], B: [112, -92], C: [120, 70], D: [-104, 92], E: [-40, -36], F: [44, -40], G: [52, 30], H: [-46, 34] },
    paths: [
      ['A', 'B', [[-50, -112], [20, -96]], 'avenue'], ['B', 'C', [[144, -44], [140, 6], [144, 44]], 'open'],
      ['C', 'D', [[112, 100], [84, 112], [30, 106], [-20, 98], [-66, 116]], 'open'], ['D', 'A', [[-138, 72], [-134, 10], [-152, -46]], 'wood'],
      ['E', 'F', [[2, -54]], 'open'], ['F', 'G', [[59, -6]], 'open'], ['G', 'H', [[4, 48]], 'trees'], ['H', 'E', [[-54, -1]], 'trees'],
      ['A', 'E', [[-82, -56]], 'trees'], ['B', 'F', [[78, -58]], 'trees'], ['C', 'G', [[88, 52]], 'avenue'], ['D', 'H', [[-78, 58]], 'open'],
    ],
    ponds: [[2, -4, 30, 20]], places: [{ kind: 'bandstand', x: 92, z: 2 }, { kind: 'jetty', x: 2, z: 17, turn: Math.PI }],
    hills: 1, start: 1, evergreen: 0.18, seed: 5,
  },
  riverside: {
    name: 'Riverside', about: 'A long promenade, with bridges over the water.',
    nodes: { A: [-170, -34], B: [-58, -36], C: [62, -36], D: [174, -34], E: [170, 58], F: [58, 44], G: [-62, 44], H: [-168, 58] },
    paths: [
      ['A', 'B', [[-114, -26]], 'avenue'], ['B', 'C', [[2, -24]], 'open'], ['C', 'D', [[116, -26]], 'avenue'],
      ['D', 'E', [[196, -4], [194, 28]], 'open'], ['E', 'F', [[114, 40]], 'open'], ['F', 'G', [[-2, 32]], 'trees'], ['G', 'H', [[-116, 38]], 'open'], ['H', 'A', [[-192, 30], [-194, -6]], 'trees'],
      ['B', 'G', [[-60, 4]], 'open'], ['C', 'F', [[60, 4]], 'open'],
      ['A', 'D', [[-168, -78], [-100, -98], [0, -84], [100, -98], [168, -78]], 'wood'], ['H', 'E', [[-156, 90], [-90, 100], [0, 84], [90, 100], [158, 90]], 'trees'],
    ],
    ponds: [], river: { points: [[-330, 14], [-240, 8], [-120, 6], [0, 3], [120, 6], [240, 8], [330, 14]], width: 17 },
    places: [{ kind: 'boathouse', x: 2, z: 18, turn: Math.PI }, { kind: 'fountain', x: 0, z: 62 }],
    hills: 0.6, start: 4, evergreen: 0.12, seed: 21,
  },
  arboretum: {
    name: 'The Arboretum', about: 'Hills, tall trees and a glasshouse.',
    nodes: { A: [0, -128], B: [112, -40], C: [72, 96], D: [-72, 96], E: [-112, -40], F: [0, -62], G: [56, -14], H: [36, 48], I: [-36, 48], J: [-56, -14] },
    paths: [
      ['A', 'B', [[44, -140], [92, -108]], 'wood'], ['B', 'C', [[142, -6], [122, 62]], 'open'], ['C', 'D', [[62, 124], [34, 137], [0, 139], [-34, 137], [-62, 124]], 'open'], ['D', 'E', [[-122, 62], [-142, -6]], 'trees'], ['E', 'A', [[-92, -108], [-44, -140]], 'wood'],
      ['A', 'F', [[-6, -96]], 'avenue'], ['B', 'G', [[84, -32]], 'wood'], ['C', 'H', [[51, 75]], 'trees'], ['D', 'I', [[-51, 75]], 'avenue'], ['E', 'J', [[-84, -32]], 'wood'],
      ['F', 'G', [[33, -42]], 'trees'], ['G', 'H', [[56, 18]], 'open'], ['H', 'I', [[0, 57]], 'trees'], ['I', 'J', [[-56, 18]], 'trees'], ['J', 'F', [[-33, -42]], 'open'],
    ],
    ponds: [[98, 14, 15, 24]], places: [{ kind: 'glasshouse', x: 0, z: -2 }, { kind: 'fountain', x: 0, z: 92 }],
    hills: 2.1, start: 1, evergreen: 0.36, seed: 9,
  },
}
