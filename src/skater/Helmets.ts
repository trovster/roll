import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { BodyId } from './Body.ts'
import { turned } from './Kit.ts'
import type { Kit, Slot, V3 } from './Kit.ts'

export const HELMET_IDS = ['urban', 'full-face', 'mountain', 'road'] as const
export type HelmetId = (typeof HELMET_IDS)[number]
export const HELMETS = { urban: 'Urban', 'full-face': 'Full face', mountain: 'Mountain', road: 'Road' }

// The exporter in scripts/skater/helmets.py stores each part as a finish, vertex
// count, index count, positions in tenths of a millimetre and triangle indices.
const finishes: [Slot, number | string][] = [
  ['helmet', 1],
  ['helmet', 0.52],
  ['plain', '#191c26'],
  ['plain', '#434856'],
  ['plain', '#fffaf2'],
  ['metal', '#cbd3d7'],
]
async function shellData() {
  // Vite supplies a data URL when running tests or the Blender exporter without a server.
  const url = import.meta.env.SSR
    ? (await import('../../public/assets/models/helmets.bin?url&inline')).default
    : import.meta.env.BASE_URL + 'assets/models/helmets.bin'
  const response = await fetch(url)
  if (!response.ok) throw new Error('Could not load the helmets')
  return new Int16Array(await response.arrayBuffer())
}

function shells(data: Int16Array) {
  let i = 0
  return new Map(
    HELMET_IDS.map(id => [
      id,
      Array.from({ length: data[i++] }, () => {
        const [slot, shade] = finishes[data[i++]],
          n = data[i++] * 3,
          count = data[i++]
        const position = Float32Array.from(data.subarray(i, i + n), v => v / 10000)
        i += n
        const shape = new BufferGeometry()
        shape.setAttribute('position', new Float32BufferAttribute(position, 3))
        shape.setIndex(Array.from(data.subarray(i, i + count)))
        shape.translate(0, 1.7, 0)
        shape.computeVertexNormals()
        i += count
        return { slot, shade, shape }
      }),
    ]),
  )
}
const models = shells(await shellData())

export function helmet(kit: Kit, id: BodyId, style: HelmetId) {
  const wide = id === 'woman' ? 0.97 : 1
  for (const { slot, shade, shape } of models.get(style)!) {
    kit.add(slot, 'Head', shade, wide === 1 ? shape : shape.clone().scale(wide, 1, 1))
  }
  if (style === 'full-face') return
  const strap = '#22232e'
  for (const s of [1, -1]) {
    const point = (x: number, y: number, z: number): V3 => [s * wide * x, y, z]
    const clip = point(0.075, 1.623, 0.021)
    // Flat webbing runs either side of the ear into a three-way adjuster.
    for (const rear of [false, true]) {
      const path = rear
        ? [point(0.079, 1.732, -0.065), point(0.089, 1.676, -0.038), point(0.081, 1.64, -0.012), clip]
        : [point(0.085, 1.739, 0.045), point(0.084, 1.68, 0.034), point(0.08, 1.646, 0.029), clip]
      for (const d of [-1, 1])
        kit.line(
          'plain',
          'Head',
          strap,
          path.map(([x, y, z]) => [x, y, z + d * 0.0026]),
          0.0033,
        )
    }
    kit.box('plain', 'Head', '#353944', clip, [0.008, 0.019, 0.021], 0.003, turned(24, 0, -s * 23))
    kit.line('plain', 'Head', strap, [clip, point(0.064, 1.597, 0.031), point(0.042, 1.564, 0.044), point(0, 1.55, 0.053)], 0.0054)
    kit.box('plain', 'Head', s > 0 ? '#e54c36' : strap, point(0.025, 1.556, 0.049), [0.024, 0.012, 0.015], 0.003, turned(0, 0, s * 18))
  }
}
