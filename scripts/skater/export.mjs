// A posed, rigged glTF for each outfit and body. No model conversion in the game.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Matrix4, Mesh } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { Skater, OUTFITS, BODY_IDS, OUTFIT_IDS } = await server.ssrLoadModule('/src/skater/Skater.ts')
const { STILL } = await server.ssrLoadModule('/src/skater/Pose.ts')
await server.close()
const out = resolve('models')
mkdirSync(out, { recursive: true })
// GLTFExporter reads binary blobs with the browser FileReader API.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}

const kits = {
  training: ['road', 'inline', '#fbf4e6', '#30323b', '#f0ebe3'],
  street: ['urban', 'inline', '#30323b', '#fbf4e6', '#ee5536'],
  neon: ['urban', 'quad', '#19c4b7', '#fbf4e6', '#ffbf41'],
  derby: ['full-face', 'quad', '#e2382f', '#2b2f3d', '#ffc83d'],
  summer: ['road', 'inline', '#2f7fd0', '#fbf4e6', '#ff7a2f'],
  winter: ['mountain', 'inline', '#fc8147', '#43516b', '#fbf4e6'],
  business: ['urban', 'inline', '#fbf4e6', '#343340', '#ff714f'],
  disco: ['road', 'quad', '#a94fd1', '#ffcb49', '#ff4f9a'],
  raincoat: ['mountain', 'quad', '#18b3ae', '#fbf4e6', '#ff7a2f'],
}
for (const body of BODY_IDS)
  for (const [i, outfit] of OUTFIT_IDS.entries()) {
    const [helmetStyle, skates, helmet, boots, wheels] = kits[outfit]
    const { main, second } = OUTFITS[outfit],
      name = [outfit, body, helmetStyle].join('-')
    const [skin, hair] = [
      ['#e2a47c', '#503125'],
      ['#bd7852', '#211c22'],
      ['#f3c39f', '#9d4932'],
      ['#895136', '#241b1d'],
    ][(i + (body === 'man' ? 1 : 0)) % 4]
    const k = new Skater().wear({ body, outfit, helmetStyle, skates, helmet, boots, wheels, main, second, skin, hair, lights: false })
    for (let frame = 0; frame < 60; frame++) k.update({ ...STILL, time: frame / 60 }, 1 / 60)
    k.root.name = name
    // Keep wheel pivots parented to the feet in Blender, without GPU instancing.
    for (const foot of [k.bones.Foot_L, k.bones.Foot_R]) {
      const set = foot.children.find(o => o.isInstancedMesh)
      for (let i = 0; i < set.count; i++) {
        const wheel = new Mesh(set.geometry, set.material),
          pose = new Matrix4()
        set.getMatrixAt(i, pose)
        wheel.applyMatrix4(pose.premultiply(set.matrix))
        wheel.name = foot.name + ' wheel ' + (i + 1)
        foot.add(wheel)
      }
      foot.remove(set)
    }
    k.root.updateMatrixWorld(true)
    const glb = await new GLTFExporter().parseAsync(k.root, { binary: true, trs: true })
    writeFileSync(resolve(out, name + '.glb'), new Uint8Array(glb))
    console.log(name, k.triangles, 'triangles')
    k.dispose()
  }
