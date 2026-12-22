import type { Season } from '../sim/Shade.ts'

/** Everything that makes one season look different from another. */
export interface Palette {
  name: string
  sky: string; haze: string
  /** The two greens of a mown lawn, and the tufts that stand up from it. */
  grass: string; stripe: string; tuft: string
  path: string; edge: string
  /** Crowns are picked from these. */
  leaves: string[]; evergreen: string; trunk: string; bush: string
  water: string; deep: string
  /** Sunlight, and what's left of it in the shade. */
  sun: string; shade: string
  /** How bright each is. */
  bright: number; dim: number
  /** What lies under the trees, how much of it, and what grows on the lawns. */
  litter: string[]; littered: number; flowers: string[]; flowered: number
  /** White where the sun hasn't reached: 0 to 1. */
  frost: number
}

export const SEASONS: Record<Season, Palette> = {
  spring: {
    name: 'Spring', sky: '#74bfe2', haze: '#fbeee2', grass: '#a5cf73', stripe: '#b5da80', tuft: '#a0d06c', path: '#ecdcc2', edge: '#d3bd9b',
    leaves: ['#f7b9cb', '#f39db8', '#fbd3dc', '#b9da79', '#a2ce6c'], evergreen: '#4f8f6a', trunk: '#7a5b4c', bush: '#8dc06a', water: '#7cc4d8', deep: '#3f8ea8',
    sun: '#fff1d2', shade: '#8aa6bd', bright: 0.86, dim: 1.12, litter: ['#f9c6d4', '#f4a9c0', '#fde3e8'], littered: 0.3, flowers: ['#ffffff', '#fff1a8', '#c9a6ee', '#ffb7cf'], flowered: 0.3, frost: 0,
  },
  summer: {
    name: 'Summer', sky: '#4aabdf', haze: '#e2f3ee', grass: '#86bf52', stripe: '#97cc5f', tuft: '#82bd4e', path: '#f1dfbf', edge: '#d8c19a',
    leaves: ['#5aa84c', '#6cb552', '#4b8f48', '#86c257', '#63ab59'], evergreen: '#2f6f55', trunk: '#6b4d3d', bush: '#4c8f48', water: '#4fb4cf', deep: '#267a9a',
    sun: '#fff0c4', shade: '#7296a8', bright: 0.95, dim: 1.08, litter: ['#6aa548', '#8cba58'], littered: 0.06, flowers: ['#ffffff', '#ffe06b', '#f4694f', '#b48be6'], flowered: 0.26, frost: 0,
  },
  autumn: {
    name: 'Autumn', sky: '#83b1cd', haze: '#ffdfb6', grass: '#b3b155', stripe: '#c0bc62', tuft: '#b8b153', path: '#e5cda8', edge: '#c8a97e',
    leaves: ['#e8862f', '#d9642c', '#f0b03c', '#c4472c', '#e59d35'], evergreen: '#4c6f4e', trunk: '#5e4538', bush: '#d0803a', water: '#6da3b2', deep: '#3a6a7c',
    sun: '#ffd79a', shade: '#9a92ae', bright: 1, dim: 1.02, litter: ['#e07c2b', '#c9502a', '#efb244', '#a8432a'], littered: 0.62, flowers: ['#e07c2b', '#efb244', '#c9502a'], flowered: 0.4, frost: 0,
  },
  winter: {
    name: 'Winter', sky: '#9bbddb', haze: '#ffe6d5', grass: '#c9d8cf', stripe: '#d6e2da', tuft: '#e6efee', path: '#dcd8d2', edge: '#bdbab8',
    leaves: ['#7b6a60', '#6d6660', '#857468'], evergreen: '#54796f', trunk: '#6d5c54', bush: '#a9c0b2', water: '#b9d3df', deep: '#86aabd',
    sun: '#ffdfb6', shade: '#93a6cb', bright: 0.95, dim: 1.12, litter: ['#f3f8fb', '#e2ecf3'], littered: 0.2, flowers: ['#f7fbff'], flowered: 0.1, frost: 1,
  },
}
