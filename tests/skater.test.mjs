import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { modules } from './harness.mjs'

const {
  server,
  result: [models, { STILL }, { readChoice, saveChoice }],
} = await modules(['skater/Skater', 'skater/Pose', 'game/Wardrobe'])
await server.close()
const { BODY_IDS, HELMET_IDS, OUTFIT_IDS, OUTFITS, SKATE_IDS, Skater } = models
const look = {
  body: 'woman',
  skates: 'inline',
  helmetStyle: 'urban',
  outfit: 'training',
  helmet: '#19c4b7',
  skin: '#f3c39f',
  hair: '#80502f',
  boots: '#fbf4e6',
  wheels: '#ff7a2f',
  main: '#fbf4e6',
  second: '#2b2f3d',
  lights: false,
}

test('old saves retain their paint and default to Urban, and helmet styles round-trip independently', () => {
  const data = new Map([['roll:look', JSON.stringify({ helmet: '#aa4567', outfit: 'derby' })]])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => data.get(key),
      setItem: (key, value) => data.set(key, value),
    },
  })
  try {
    const choice = readChoice()
    assert.equal(choice.helmetStyle, 'urban')
    assert.equal(choice.helmet, '#aa4567')
    for (const helmetStyle of HELMET_IDS) {
      saveChoice({ ...choice, helmetStyle })
      assert.deepEqual(readChoice(), { ...choice, helmetStyle })
    }
    saveChoice({ ...choice, helmetStyle: 'unknown' })
    assert.equal(readChoice().helmetStyle, 'urban')
  } finally {
    delete globalThis.localStorage
  }
})

test('paint reuses the rig and each Blender shell has a distinct profile on the head', () => {
  const skater = new Skater()
  const shapes = new Set()
  for (const helmetStyle of HELMET_IDS) {
    const chosen = { ...look, helmetStyle }
    skater.wear(chosen)
    const mesh = skater.root.children[0],
      g = mesh.geometry
    skater.wear({ ...chosen, helmet: '#123456' })
    assert.equal(skater.root.children[0], mesh)
    assert.equal(skater.materials.helmet.color.getHexString(), '123456')
    const group = g.groups.find(s => mesh.material[s.materialIndex].name === 'helmet')
    const { position, skinIndex, skinWeight } = g.attributes
    let low = Infinity,
      high = -Infinity,
      front = -Infinity
    for (let i = group.start; i < group.start + group.count; i++) {
      const j = g.index.getX(i)
      assert.equal(mesh.skeleton.bones[skinIndex.getX(j)], skater.bones.Head)
      assert.equal(skinWeight.getX(j), 1)
      low = Math.min(low, position.getY(j))
      high = Math.max(high, position.getY(j))
      front = Math.max(front, position.getZ(j))
    }
    assert.ok(high > 1.82 && high < 1.86, helmetStyle)
    assert.equal(low < 1.61, helmetStyle === 'full-face')
    assert.equal(front > 0.16, ['full-face', 'mountain'].includes(helmetStyle))
    shapes.add([low, high, front].join())
  }
  assert.equal(shapes.size, 4)
  skater.dispose()
})

for (const body of BODY_IDS)
  for (const skates of SKATE_IDS)
    test(body + ' on ' + skates + ' wears every outfit and helmet while moving', () => {
      const skater = new Skater(),
        point = new Vector3()
      for (const outfit of OUTFIT_IDS)
        for (const helmetStyle of HELMET_IDS) {
          const { main, second } = OUTFITS[outfit],
            label = [body, skates, outfit, helmetStyle].join(' ')
          skater.wear({ ...look, body, skates, outfit, helmetStyle, main, second })
          const mesh = skater.root.children[0],
            { geometry: g, skeleton } = mesh
          assert.equal(skeleton.bones.length, 24)
          assert.ok(skater.triangles < 95000, label)
          assert.ok(
            g.groups.every(group => group.count > 0 && group.count % 3 === 0),
            label,
          )
          for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite), label)
          assert.ok(
            g.index.array.every(i => i < g.attributes.position.count),
            label,
          )
          const { skinWeight, skinIndex } = g.attributes
          assert.ok(
            skinIndex.array.every(i => i < skeleton.bones.length),
            label,
          )
          for (let i = 0; i < skinWeight.count; i++) {
            const a = skinWeight.getX(i),
              b = skinWeight.getY(i)
            if (a < 0 || b < 0 || Math.abs(a + b - 1) > 1e-6) assert.fail(label + ' invalid weights at ' + i)
          }
          for (const move of [
            { still: 1, lace: 0.46 },
            { stride: 0.24, striding: 1 },
            { lean: -0.8, crouch: 1 },
            { air: 0.38, spin: 0.5 },
          ]) {
            skater.update({ ...STILL, still: 0, time: 1, speed: 6, ...move }, 1 / 60)
            skater.root.updateMatrixWorld(true)
            for (let i = 0; i < g.attributes.position.count; i += 61) {
              mesh.getVertexPosition(i, point)
              assert.ok(point.length() < 2.25, label + ' detached vertex ' + i)
            }
          }
        }
      skater.dispose()
    })
