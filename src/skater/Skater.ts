import { BackSide, DoubleSide, Group, InstancedMesh, Matrix4, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three'
import type { Bone, Material } from 'three'
import { BODY_IDS, SCALE, figure, joints } from './Body.ts'
import type { BodyId } from './Body.ts'
import { head } from './Head.ts'
import { HELMETS, HELMET_IDS, helmet } from './Helmets.ts'
import type { HelmetId } from './Helmets.ts'
import { Kit, SLOTS } from './Kit.ts'
import type { Slot } from './Kit.ts'
import { OUTFITS, OUTFIT_IDS } from './Outfits.ts'
import type { OutfitId } from './Outfits.ts'
import { Pose } from './Pose.ts'
import type { Doing } from './Pose.ts'
import { SKATES, SKATE_IDS, skates, wheel } from './Skates.ts'
import type { SkateId } from './Skates.ts'

export interface Look { body: BodyId; skates: SkateId; outfit: OutfitId; skin: string; hair: string; helmetStyle: HelmetId; helmet: string; main: string; second: string; boots: string; wheels: string; /** Wheels that light up. */ lights: boolean }
export { BODY_IDS, HELMETS, HELMET_IDS, OUTFITS, OUTFIT_IDS, SKATES, SKATE_IDS }

const FINISH: Record<Slot, { roughness: number; metalness?: number }> = {
  skin: { roughness: 0.62 }, hair: { roughness: 0.58 }, helmet: { roughness: 0.27 }, main: { roughness: 0.78 }, second: { roughness: 0.78 }, boots: { roughness: 0.36 },
  wheels: { roughness: 0.34 }, plain: { roughness: 0.62 }, metal: { roughness: 0.3, metalness: 0.65 }, eyes: { roughness: 0.12 },
}

/** The figure, built from scratch for each body, outfit and pair of skates. Colours change on the spot. */
export class Skater {
  readonly root = new Group()
  readonly materials: Record<Slot, MeshStandardMaterial>
  bones: Record<string, Bone> = {}
  private built = ''
  private mesh?: SkinnedMesh
  private pose?: Pose
  private wheels: InstancedMesh[] = []
  private rolled = 0
  private look?: Look

  /** `treat` lets the park add its shade to each material. */
  constructor(treat: (material: MeshStandardMaterial) => void = () => {}) {
    // Both sides, because you can see up inside a hem when they crouch.
    this.materials = Object.fromEntries(SLOTS.map(slot => { const m = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, shadowSide: BackSide, ...FINISH[slot] }); m.name = slot; treat(m); return [slot, m] })) as Record<Slot, MeshStandardMaterial>
  }

  wear(look: Look) {
    const key = [look.body, look.outfit, look.skates, look.helmetStyle].join()
    if (key !== this.built) { this.build(look); this.built = key }
    this.look = look
    for (const slot of ['skin', 'hair', 'helmet', 'main', 'second', 'boots', 'wheels'] as const) this.materials[slot].color.set(look[slot])
    this.materials.wheels.emissive.set(look.lights ? look.wheels : '#000000')
    return this
  }
  private build({ body, outfit, helmetStyle = 'urban', skates: kind }: Look) {
    const kit = new Kit(), f = figure(body)
    joints(kit, body)
    head(kit, body, helmetStyle)
    helmet(kit, body, helmetStyle)
    OUTFITS[outfit].wear(kit, f, kind)
    skates(kit, body, kind, outfit === 'neon' && kind === 'quad')
    const { geometry, bones, skeleton } = kit.build()
    this.clear()
    const mesh = this.mesh = new SkinnedMesh(geometry, SLOTS.map(s => this.materials[s]) as Material[])
    mesh.add(bones.Root!); mesh.bind(skeleton, new Matrix4())
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false
    bones.Head!.position.y -= 0.022 // The head is modelled a little high, to keep the neck smooth when it turns.
    this.bones = bones; this.pose = new Pose(bones, kind)
    this.root.scale.setScalar(SCALE[body]); this.root.add(mesh)
    const shape = wheel(kind)
    this.wheels = ['Foot_L', 'Foot_R'].map(name => {
      const set = new InstancedMesh(shape, this.materials.wheels, SKATES[kind].wheels.length)
      set.castShadow = true; set.frustumCulled = false
      set.matrixAutoUpdate = false; bones[name]!.add(set)
      return set
    })
    this.turnWheels(kind)
  }
  private turnWheels(kind: SkateId) {
    this.wheels.forEach((set, i) => set.matrix.copy(this.pose!.wheels[i as 0 | 1]))
    const at = new Vector3(), m = new Matrix4()
    for (const set of this.wheels) { SKATES[kind].wheels.forEach((w, i) => set.setMatrixAt(i, m.makeRotationX(this.rolled + i * 0.7).setPosition(at.set(...w)))); set.instanceMatrix.needsUpdate = true }
  }

  update(doing: Doing, dt: number) {
    if (!this.look) return
    this.pose!.update(doing, dt)
    this.rolled = (this.rolled + doing.speed * dt / SKATES[this.look.skates].radius) % (Math.PI * 2)
    this.turnWheels(this.look.skates)
    if (this.look.lights) this.materials.wheels.emissiveIntensity = 0.75 + 0.35 * Math.sin(doing.time * 9)
  }
  get triangles() { return (this.mesh?.geometry.index?.count ?? 0) / 3 + this.wheels.length * (this.wheels[0]?.geometry.attributes.position!.count ?? 0) / 3 * this.wheels[0]!.count }
  private clear() {
    if (!this.mesh) return
    this.root.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); this.wheels[0]?.geometry.dispose()
    for (const w of this.wheels) w.dispose()
  }
  dispose() { this.clear(); for (const m of Object.values(this.materials)) m.dispose() }
}
export type { BodyId, HelmetId, OutfitId, SkateId }
