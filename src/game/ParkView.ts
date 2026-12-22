import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, ShaderMaterial, Vector3 } from 'three'
import type { Camera, Material } from 'three'
import { clamp, hash, lerp, mulberry32, noise, smooth } from '../sim/Noise.ts'
import { WIDTH } from '../sim/Park.ts'
import type { Bump, Park, Spot } from '../sim/Park.ts'
import type { Light } from '../sim/Shade.ts'
import { SPOTS } from '../sim/Skate.ts'
import type { Skate, SpotKind } from '../sim/Skate.ts'
import { UNIFORMS, treat } from './Daylight.ts'
import * as Props from './Props.ts'
import type { Palette } from './Seasons.ts'

const { PI, abs, cos, floor, hypot, max, sin } = Math, TAU = PI * 2
/** Metres below the paths. */
const WATER = -0.36
/** How far away grass stands up, trees lose their detail, and trees stop. */
const LAWN = 21
const PLAIN = 46
const FAR = 200
const m = new Matrix4(), q = new Quaternion(), at = new Vector3(), size = new Vector3(), UP = new Vector3(0, 1, 0), tint = new Color()
const place = (x: number, y: number, z: number, turn: number, sx = 1, sy = sx, sz = sx) => new Matrix4().compose(at.set(x, y, z), q.setFromAxisAngle(UP, turn), size.set(sx, sy, sz))

interface Item { x: number; z: number; r: number; matrix: Matrix4; colour: Color }
/** Many of the same thing. Only those the camera could see are drawn, and those far away are simpler. */
class Herd {
  readonly meshes: InstancedMesh[]
  private items: Item[]
  constructor(items: Item[], shapes: BufferGeometry[], material: Material) {
    this.items = items
    this.meshes = shapes.map(shape => { const mesh = new InstancedMesh(shape, material, max(1, items.length)); mesh.frustumCulled = false; mesh.count = 0; if (items.length) mesh.setColorAt(0, items[0]!.colour); return mesh })
  }
  refill(x: number, z: number, fx: number, fz: number) {
    const counts = this.meshes.map(() => 0)
    for (const item of this.items) {
      const dx = item.x - x, dz = item.z - z, d = hypot(dx, dz)
      if (d > FAR || dx * fx + dz * fz < d * 0.32 - item.r - 6) continue
      const i = d > PLAIN && this.meshes[1] ? 1 : 0, mesh = this.meshes[i]!
      mesh.setMatrixAt(counts[i]!, item.matrix); mesh.setColorAt(counts[i]!++, item.colour)
    }
    this.meshes.forEach((mesh, i) => { mesh.count = counts[i]!; mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true })
  }
}

interface Flock { x: number; z: number; ground: number; flying: number; age: number; birds: { dx: number; dz: number; turn: number; way: number; up: number }[] }

/** Everything you see in the park except the skater and the sky. Made afresh for each park and season. */
export class ParkView {
  readonly root = new Group()
  /** Benches and lamps, which can get between the camera and the skater. */
  readonly stands: { x: number; z: number; r: number }[] = []
  readonly bumps = new Map<Bump, Mesh>()
  private park: Park
  private palette: Palette
  private season: Light['season']
  private herds: Herd[] = []
  private lawns: { mesh: InstancedMesh; per: number; fill: (x: number, z: number, h: number, k: number) => boolean; colours: Color[]; big: number; flat: boolean }[] = []
  private lawnAt = { x: 1e9, z: 1e9 }
  private seen = new Matrix4()
  private spots?: { mesh: InstancedMesh; each: number; matrices: Matrix4[] }
  private gone = new Map<Spot, number>()
  private balls = new Map<Bump, { t: number; vx: number; vz: number; from: Vector3 }>()
  private ducks?: InstancedMesh
  private pigeons: InstancedMesh
  private flap = { value: 0 }
  private flock: Flock
  private butterflies?: InstancedMesh
  private time = 0
  private made: { dispose(): void }[] = []

  constructor(park: Park, light: Light, palette: Palette) {
    this.park = park; this.palette = palette; this.season = light.season
    const solid = this.material(new MeshLambertMaterial({ vertexColors: true }))
    this.ground(); this.plant(); this.furnish(solid); this.landmarks(solid); this.lawn(); this.dress(solid)

    this.pigeons = this.own(new InstancedMesh(Props.pigeon(), this.material(new MeshLambertMaterial({ vertexColors: true }), {
      pars: '', uniforms: { flap: this.flap }, vertex: 'if (abs(position.x) > .05) { transformed.x *= mix(.36, 1., flap); transformed.y += (abs(position.x) - .03) * flap * sin(parkTime * 34. + parkRoot.x * 9.) * 1.2 - (1. - flap) * .02; }',
    }), 7))
    this.pigeons.frustumCulled = false
    this.flock = { x: 1e4, z: 0, ground: 0, flying: 0, age: 99, birds: Array.from({ length: 7 }, (_, i) => ({ dx: (hash(i, 1, 5) - 0.5) * 2.6, dz: (hash(i, 2, 5) - 0.5) * 2.6, turn: hash(i, 3, 5) * TAU, way: 0, up: 0 })) }
  }

  private own<T extends Mesh>(mesh: T) { this.root.add(mesh); this.made.push(mesh.geometry); if (mesh instanceof InstancedMesh) this.made.push(mesh); return mesh }
  private material<T extends Material>(material: T, options?: Parameters<typeof treat>[1]) {
    // three only knows about its own uniforms, so declare the extra ones for the vertex shader too.
    this.made.push(material); treat(material, options)
    if (options?.uniforms?.flap) { const before = material.onBeforeCompile; material.onBeforeCompile = (s, r) => { before.call(material, s, r); s.vertexShader = 'uniform float flap;\n' + s.vertexShader } }
    return material
  }

  // The ground, the paths and the water

  private ground() {
    const { park, palette: p } = this, lines = (from: number, long: number) => {
      const out = [-210, -150, -100, -64, -38, -20, -8].map(d => from + d), n = Math.ceil(long / 2.5)
      for (let i = 0; i <= n; i++) out.push(from + long * i / n)
      return [...out, ...[8, 20, 38, 64, 100, 150, 210].map(d => from + long + d)]
    }
    const xs = lines(park.x, park.columns / 4), zs = lines(park.z, park.rows / 4), w = xs.length, points: number[] = [], index: number[] = [], wet: number[] = []
    for (const z of zs) for (const x of xs) points.push(x, park.ground(x, z), z)
    for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < w; i++) {
      const a = j * w + i
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
      if ([a, a + 1, a + w, a + w + 1].some(k => points[k * 3 + 1]! < WATER + 0.12) && park.shore(xs[i]!, zs[j]!) < 6) wet.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(points, 3)); g.setIndex(index); g.computeVertexNormals()
    const uniforms = { ...Object.fromEntries((['grass', 'stripe', 'path', 'edge'] as const).map(k => [k, { value: new Color(p[k]) }])), litterA: { value: new Color(p.litter[0]) }, litterB: { value: new Color(p.litter[1]) }, litterC: { value: new Color(p.litter[2] ?? p.litter[0]) }, littered: { value: p.littered }, frost: { value: p.frost } }
    const ground = this.own(new Mesh(g, this.material(new MeshLambertMaterial(), {
      uniforms, pars: `
uniform vec3 grass, stripe, path, edge, litterA, litterB, litterC; uniform float littered, frost;
float hash21(vec2 p) { p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
// Scattered things about \`size\` across, which blur into their average before they flicker.
float specks(vec2 p, float size, float much, float blur) { vec2 c = floor(p / size), f = fract(p / size) - .5; vec2 o = vec2(hash21(c + 7.), hash21(c + 19.)) - .5; float on = step(hash21(c), much) * smoothstep(.34, .22, length((f - o * .4) * vec2(1., 1.5))); return mix(on, much * .26, blur); }`,
      paint: `
  vec2 at = vPark.xz; vec4 land = parkGround(at); vec2 here = texture2D(parkMap, (at - parkBox.xy) * parkBox.zw).rg;
  float fine = fwidth(at.x) + fwidth(at.y), near = here.g * ${8..toFixed(1)}, uneven = land.g - .5;
  // Mown in stripes, and a little patchy.
  float mown = sin(dot(at, vec2(.86, .5)) * 1.35), lawn = smoothstep(-.08 - fine, .08 + fine, mown);
  vec3 turf = mix(grass, stripe, clamp(lawn * .85 + uneven * .9, 0., 1.));
  turf *= 1. + (hash21(floor(at * 9.)) - .5) * .1 * smoothstep(.22, .02, fine);
  turf = mix(turf, turf * vec3(.86, .9, .84), land.b * .5);
  turf = mix(turf, vec3(.93, .97, 1.), frost * (.16 + .62 * smoothstep(.75, .2, parkHere)));
  // Worn and sandy beside the water.
  float shore = land.a * 16. - 8.; turf = mix(turf, edge * .86, smoothstep(1.7, .5, shore + uneven) * .8);
  float rag = (hash21(floor(at * 3.)) - .5) * .06 + uneven * .12;
  float paved = smoothstep(${(WIDTH / 2 + 0.04).toFixed(2)} + fine, ${(WIDTH / 2 - 0.04).toFixed(2)} - fine, near + rag * .5);
  vec3 paving = path * (1. + uneven * .1 + (hash21(floor(at * 14.)) - .5) * .07 * smoothstep(.14, .01, fine));
  paving = mix(paving, edge, smoothstep(2.12 - fine, 2.2 + fine, near) * .75);
  vec3 floor_ = mix(turf, paving, paved);
  // Petals, leaves or a dusting of snow, mostly under the trees that dropped them.
  float much = littered * (.1 + .9 * land.b) * mix(1., .4, paved * smoothstep(2.4, 1.2, near)), blur = smoothstep(.05, .2, fine);
  floor_ = mix(floor_, litterA, specks(at, .17, much, blur)); floor_ = mix(floor_, litterB, specks(at + 31.7, .21, much * .8, blur)); floor_ = mix(floor_, litterC, specks(at + 77.1, .14, much * .7, blur));
  diffuseColor.rgb = floor_;` })))
    ground.receiveShadow = true; ground.frustumCulled = false
    if (!wet.length) return
    const water = new BufferGeometry(); water.setAttribute('position', new Float32BufferAttribute(points.map((v, i) => i % 3 === 1 ? WATER : v), 3)); water.setAttribute('normal', new Float32BufferAttribute(points.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); water.setIndex(wet)
    this.own(new Mesh(water, this.material(new MeshLambertMaterial(), {
      uniforms: { water: { value: new Color(p.water) }, deep: { value: new Color(p.deep) }, haze: { value: new Color(p.haze) }, ice: { value: p.frost } },
      pars: 'uniform vec3 water, deep, haze; uniform float ice;',
      paint: `
  vec3 eye = normalize(cameraPosition - vPark); float shore = parkGround(vPark.xz).a * 16. - 8., low = pow(1. - max(eye.y, 0.), 3.);
  vec2 w = vPark.xz; float t = parkTime * .55;
  float ripple = sin(w.x * 1.9 + sin(w.y * 1.3 + t) * 1.6 + t) * sin(w.y * 3.1 + sin(w.x * .9 - t * .8) * 1.4 - t * 1.3);
  diffuseColor.rgb = mix(water, deep, smoothstep(.6, -4., shore));
  diffuseColor.rgb = mix(diffuseColor.rgb, haze, clamp(low * .75 + ripple * .06 * (1. - ice), 0., 1.));
  diffuseColor.rgb += smoothstep(.9, .985, ripple * (.93 + .07 * sin(w.x * 7. + w.y * 5.))) * mix(.22, .04, ice) * (.4 + .6 * parkHere) * (1. + parkGold * vec3(1.6, .9, .2));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), smoothstep(-.35, .3, shore + ripple * .16) * .35);
  parkHere = .45 + .55 * parkHere;` }))).frustumCulled = false
  }

  // Trees

  private plant() {
    const { park, palette: p } = this, winter = this.season === 'winter', random = mulberry32(park.data.seed + 5)
    const leaves = p.leaves.map(c => new Color(c)), green = new Color(p.evergreen), bark = new Color(p.trunk), looks: Item[][] = [[], [], []], firs: Item[] = [], trunks: Item[] = []
    for (const t of park.trees) {
      const y = park.height(t.x, t.z), turn = t.look * TAU, colour = (t.evergreen ? green : leaves[floor(random() * leaves.length)]!).clone().multiplyScalar(0.9 + random() * 0.2)
      const wide = t.r * (t.evergreen ? 0.68 : 1.04)
      ;(t.evergreen ? firs : looks[floor(t.look * 3)]!).push({ x: t.x, z: t.z, r: t.r, colour, matrix: place(t.x, y + t.h, t.z, turn, wide, t.r * (t.evergreen ? 1.2 : 0.98), wide) })
      trunks.push({ x: t.x, z: t.z, r: 1, colour: bark.clone().multiplyScalar(0.9 + random() * 0.2), matrix: place(t.x, y - 0.05, t.z, turn, 0.1 + t.r * 0.045, t.h - (winter && !t.evergreen ? t.r * 0.9 : 0), 0.1 + t.r * 0.045) })
    }
    const crowns = this.material(new MeshLambertMaterial({ vertexColors: true }), { leafy: true, sway: winter ? 0.006 : 0.013 }), solid = this.material(new MeshLambertMaterial({ vertexColors: true }))
    const herd = (items: Item[], shapes: BufferGeometry[], material: Material) => { const h = new Herd(items, shapes, material); this.herds.push(h); for (const mesh of h.meshes) this.own(mesh) }
    looks.forEach((items, i) => herd(items, winter ? [Props.bare(i), Props.bare(i, true)] : [Props.crown(i), Props.crown(i, true)], crowns))
    herd(firs, [Props.fir(), Props.fir(true)], crowns); herd(trunks, [Props.trunk()], solid)
    herd(park.bushes.map(b => ({ x: b.x, z: b.z, r: b.r, colour: new Color(p.bush).lerp(green, b.evergreen ? 0.3 : 0).multiplyScalar(0.9 + b.look * 0.2), matrix: place(b.x, park.height(b.x, b.z), b.z, b.look * TAU, b.r * 1.15) })), [Props.shrub()], this.material(new MeshLambertMaterial({ vertexColors: true }), { sway: 0.01 }))
  }

  // Benches, lamps, signs and landmarks

  /** Beside a path: `across` metres to the right of its middle. */
  private beside(path: number, s: number, across: number) {
    const lane = this.park.lanes[path * 2]!, p = this.park.at(lane, s)
    return { x: p.x - cos(p.heading) * across, z: p.z + sin(p.heading) * across, heading: p.heading, across }
  }
  private furnish(solid: Material) {
    const { park } = this, benches: Matrix4[] = [], lamps: Matrix4[] = [], start = park.data.start
    const free = (x: number, z: number, gap: number) => park.clear(x, z) > WIDTH / 2 + 0.4 && park.shore(x, z) > 1.2 && park.trees.every(t => hypot(t.x - x, t.z - z) > gap) && park.data.places.every(p => hypot(p.x - x, p.z - z) > 8.5)
    const sit = (path: number, s: number, side: number) => { const p = this.beside(path, s, side * 3.42); if (free(p.x, p.z, 1.3)) benches.push(place(p.x, park.height(p.x, p.z), p.z, p.heading + side * PI / 2)) }
    sit(start, 14.1, 1)
    for (let i = 0; i < park.paths; i++) {
      const { length } = park.lanes[i * 2]!
      for (let s = 17, k = i; s < length - 8; s += 31, k++) { const p = this.beside(i, s, k % 2 ? 3.05 : -3.05); if (free(p.x, p.z, 0.8)) lamps.push(place(p.x, park.height(p.x, p.z), p.z, p.heading)) }
      for (let s = i === start ? 52 : 26, k = i; s < length - 12; s += 43, k++) sit(i, s, k % 2 ? 1 : -1)
    }
    const many = (shape: BufferGeometry, list: Matrix4[]) => { const mesh = this.own(new InstancedMesh(shape, solid, max(1, list.length))); list.forEach((t, i) => mesh.setMatrixAt(i, t)); mesh.count = list.length; mesh.frustumCulled = false }
    many(Props.bench(), benches); many(Props.lamp(), lamps)
    for (const [list, r] of [[benches, 1], [lamps, 0.3]] as const) for (const t of list) this.stands.push({ x: t.elements[12]!, z: t.elements[14]!, r })
    for (const name in park.data.nodes) {
      const [x, z] = park.data.nodes[name]!, ways = park.data.paths.flatMap(([a, b, via]) => [...(a === name ? [via[0]!] : []), ...(b === name ? [via.at(-1)!] : [])]).map(v => Math.atan2(v[1] - z, v[0] - x))
      const sign = this.own(new Mesh(Props.signpost(ways), solid)); sign.position.set(x, park.height(x, z), z)
    }
    const shapes = { planter: Props.planter(), football: Props.football(), branch: Props.branch() }
    this.made.push(...Object.values(shapes))
    for (const b of park.bumps) { const mesh = new Mesh(shapes[b.kind], solid); mesh.position.set(b.x, park.height(b.x, b.z), b.z); mesh.rotation.y = b.heading + (b.kind === 'branch' ? 0.5 : 0); this.root.add(mesh); this.bumps.set(b, mesh) }
  }
  private landmarks(solid: Material) {
    const { park } = this
    for (const { kind, x, z, turn = 0 } of park.data.places) {
      const y = park.height(x, z), put = (g: BufferGeometry, material = solid) => { const mesh = this.own(new Mesh(g, material)); mesh.position.set(x, y, z); mesh.rotation.y = turn; return mesh }
      if (kind === 'glasshouse') {
        const { frame, panes } = Props.glasshouse()
        put(frame); const glass = put(panes, this.material(new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false, side: DoubleSide }))); glass.renderOrder = 3
      } else put(Props[kind]())
      if (kind === 'fountain') this.jets(x, y, z)
    }
    // Wherever a path crosses the water, it goes over a bridge.
    for (let i = 0; i < park.paths; i++) {
      const lane = park.lanes[i * 2]!, points: { x: number; y: number; z: number; heading: number }[] = []
      for (let s = 0; s <= lane.length; s += 0.5) { const p = park.at(lane, s); if (park.shore(p.x, p.z) < 2.2) points.push({ ...p, y: park.height(p.x, p.z) + 0.03 }) }
      if (points.length < 6) continue
      this.own(new Mesh(Props.bridge(points.filter((_, k) => k % 2 === 0), WIDTH), solid))
      const deck = new Props.Build(0.09), half = WIDTH / 2 + 0.15
      points.forEach((p, k) => { const n = points[k + 1]; if (n) { const c = (v: typeof p, d: number): Props.V3 => [v.x - cos(v.heading) * d, v.y, v.z + sin(v.heading) * d]; deck.tri(k % 2 ? '#c9a273' : '#bf9767', c(p, -half), c(p, half), c(n, half), c(n, -half)) } })
      const floor = this.own(new Mesh(deck.done(), solid)); floor.receiveShadow = true
    }
    const wet = park.data.ponds[0] ?? (park.data.river ? [0, 4, 60, 5] as const : undefined)
    if (wet) { this.ducks = this.own(new InstancedMesh(Props.duck(), solid, 8)); this.ducks.frustumCulled = false; this.ducks.userData.on = wet }
  }
  /** Water that rises from the middle of a fountain and falls into its bowls. */
  private jets(x: number, y: number, z: number) {
    const drop = new Props.Build(0); drop.ball('#ffffff', [0, 0, 0], [0.035, 0.07, 0.035], 0)
    const mesh = this.own(new InstancedMesh(drop.done(), this.material(new MeshLambertMaterial({ color: '#e9f8ff', transparent: true, opacity: 0.75 }), {
      vertex: `float t = fract(parkTime * .62 + parkRoot.y * 9.7); float ring = step(.5, fract(parkRoot.y * 57.)); float far = mix(1.7, .82, ring);
  transformed += vec3((parkRoot.x - ${x.toFixed(2)}) * 100. * far * t, mix(2.1 * t - 3.2 * t * t, 3.4 * t - 4.3 * t * t, ring), (parkRoot.z - ${z.toFixed(2)}) * 100. * far * t);` }), 150))
    for (let i = 0; i < 150; i++) { const t = i * 2.399; mesh.setMatrixAt(i, m.makeTranslation(x + cos(t) * 0.01, y + 2.42 + hash(i, 1, 2) * 0.1, z + sin(t) * 0.01)) }
    mesh.frustumCulled = false
  }

  // Grass and flowers, which stand up only around you

  private lawn() {
    const { park, palette: p } = this, green = new Color(p.tuft), pale = new Color(p.stripe), autumn = this.season === 'autumn'
    const grow = (shape: BufferGeometry, many: number, sway: number, options: Omit<ParkView['lawns'][number], 'mesh'>) => {
      const mesh = this.own(new InstancedMesh(shape, this.material(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { sway, vertex: `transformed *= smoothstep(${LAWN.toFixed(1)}, ${(LAWN * 0.62).toFixed(1)}, distance(parkRoot.xz, parkFocus.xz));` }), many))
      mesh.frustumCulled = false; mesh.count = 0; mesh.setColorAt(0, green); mesh.receiveShadow = false
      this.lawns.push({ mesh, ...options })
    }
    const dry = (x: number, z: number, gap: number) => park.clear(x, z) > gap && park.shore(x, z) > 0.9
    // Longest along the edges of the paths and round the trees, where the mower can't reach.
    grow(Props.tuft(), 2300, 0.05, { per: 0.56, big: 0.95, flat: false, colours: [green, green.clone().lerp(pale, 0.5), green.clone().multiplyScalar(0.86), pale], fill: (x, z, h) => { const d = park.clear(x, z); return d > WIDTH / 2 + 0.12 && park.shore(x, z) > 0.6 && h < (d < WIDTH / 2 + 0.75 ? 0.9 : 0.3 + 0.5 * max(0, noise(x * 0.16, z * 0.16, 12))) } })
    grow(Props.flower(autumn), 700, autumn ? 0 : 0.07, { per: 0.7, big: 1, flat: autumn, colours: p.flowers.map(c => new Color(c)), fill: autumn ? (x, z, h) => park.shore(x, z) > 0.8 && h < (park.clear(x, z) < WIDTH / 2 ? 0.1 : p.flowered) : (x, z, h) => dry(x, z, WIDTH / 2 + 0.45) && h < p.flowered * smooth(0.02, 0.4, noise(x * 0.2 + 40, z * 0.2, 9)) * 1.6 })
  }
  private mow(x: number, z: number) {
    if (hypot(x - this.lawnAt.x, z - this.lawnAt.z) < 1.4) return
    this.lawnAt = { x, z }
    for (const [k, l] of this.lawns.entries()) {
      const n = Math.ceil(LAWN / l.per), cx = floor(x / l.per), cz = floor(z / l.per)
      let i = 0
      for (let dz = -n; dz <= n; dz++) for (let dx = -n; dx <= n; dx++) {
        if (dx * dx + dz * dz > n * n || i >= l.mesh.instanceMatrix.count) continue
        const u = cx + dx, v = cz + dz, h = hash(u, v, 61 + k), px = (u + hash(u, v, 3 + k)) * l.per, pz = (v + hash(u, v, 4 + k)) * l.per
        if (!l.fill(px, pz, h, k)) continue
        const s = l.big * (0.75 + hash(u, v, 9) * 0.65)
        l.mesh.setMatrixAt(i, m.compose(at.set(px, this.park.height(px, pz), pz), q.setFromAxisAngle(UP, hash(u, v, 8) * TAU), size.set(s, s, s)))
        l.mesh.setColorAt(i++, l.colours[floor(hash(u, v, 7) * l.colours.length)]!)
      }
      l.mesh.count = i; l.mesh.instanceMatrix.needsUpdate = true; l.mesh.instanceColor!.needsUpdate = true
    }
  }

  // What the season puts beside the paths

  private dress(solid: Material) {
    const { park, palette: p, season } = this, find = (what: SpotKind) => park.spots.filter(s => SPOTS[season][s.under] === what)
    /** Something flat on the path, with a soft, uneven edge. */
    const patches = (what: SpotKind, r: number, paint: string, opacity: number) => {
      const list = find(what), g = new BufferGeometry(), points: number[] = [], index: number[] = [], n = 22
      points.push(0, 0, 0, 1); for (const [k, a] of [[0.72, 1], [1, 0]] as const) for (let i = 0; i < n; i++) { const t = i / n * TAU, d = k * (1 + 0.11 * sin(t * 2 + 1) + 0.07 * sin(t * 3)); points.push(cos(t) * d, 0, sin(t) * d, a) }
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; index.push(0, 1 + j, 1 + i, 1 + i, 1 + j, 1 + n + i, 1 + j, 1 + n + j, 1 + n + i) }
      g.setAttribute('position', new Float32BufferAttribute(points.filter((_, i) => i % 4 < 3), 3)); g.setAttribute('normal', new Float32BufferAttribute(points.filter((_, i) => i % 4 < 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3))
      g.setAttribute('color', new Float32BufferAttribute(points.flatMap((v, i) => i % 4 === 3 ? [1, 1, 1, v] : []), 4)); g.setIndex(index)
      const mesh = this.own(new InstancedMesh(g, this.material(new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { pars: 'uniform vec3 above;', paint, uniforms: { above: { value: new Color(p.sky) } } }), max(1, list.length)))
      list.forEach((s, i) => mesh.setMatrixAt(i, place(s.x, park.height(s.x, s.z) + 0.012, s.z, s.heading, r, 1, r * 1.25))); mesh.count = list.length; mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.receiveShadow = true
    }
    if (season === 'spring') {
      patches('puddle', 1.05, 'vec3 eye = normalize(cameraPosition - vPark); diffuseColor.rgb = mix(above * .55 + .05, above * .9 + .28, pow(1. - eye.y, 1.6)); diffuseColor.a *= .92; diffuseColor.rgb += .16 * smoothstep(.93, 1., sin(vPark.x * 5. + sin(vPark.z * 4. + parkTime)));', 0.95)
      this.spread(find('daffodils'), Props.daffodil(), this.material(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { sway: 0.05 }), 46, (r, i) => { const side = i % 2 ? 1 : -1, s = 0.85 + r() * 0.5; return [side * (2.85 + r() ** 1.5 * 2.6), (r() - 0.5) * 7, 0, s] })
    }
    if (season === 'winter') patches('frost', 1.75, 'diffuseColor.rgb = vec3(.9, .97, 1.); vec2 c = floor(vPark.xz * 26.); float g = fract(sin(dot(c, vec2(12.98, 78.2))) * 43758.5); diffuseColor.rgb += step(.985, g) * (.5 + .5 * sin(parkTime * 3. + g * 900.)); parkHere = .5 + .5 * parkHere;', 0.8)
    if (season === 'autumn') {
      const leaf = Props.flower(true); leaf.scale(1.5, 1.5, 1.5)
      const coloured = this.material(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), piles = find('leaves'), scatter = find('scatter')
      // A heap in the middle of the shade, and a loose carpet on the open paths.
      this.spots = this.spread(piles, leaf, coloured, 230, r => { const t = r() * TAU, d = r() ** 0.8 * 0.95; return [cos(t) * d, sin(t) * d, 0.27 * (1 - d) ** 1.1 * r() ** 0.35 + r() * 0.015, 0.85 + r() * 0.5, 0.75] }, p.litter)
      this.spread(scatter, leaf.clone(), coloured, 60, r => { const t = r() * TAU, d = r() ** 0.6 * 2.4; return [clamp(cos(t) * d, -2.4, 2.4), sin(t) * d * 1.6, 0.004, 0.8 + r() * 0.4, 0.1] }, p.litter)
    }
    if (season === 'summer') {
      const list = find('sprinkler'), mesh = this.own(new InstancedMesh(Props.sprinkler(), solid, max(1, list.length))), bows = this.own(new InstancedMesh(rainbow(), new ShaderMaterial({
        transparent: true, depthWrite: false, side: DoubleSide, uniforms: { gold: UNIFORMS.parkGold },
        vertexShader: 'attribute vec2 uv2; varying vec2 v; varying float far; void main() { v = uv2; vec4 p = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.); far = smoothstep(3.5, 9., -p.z); gl_Position = projectionMatrix * p; }',
        fragmentShader: 'varying vec2 v; varying float far; void main() { vec3 c = clamp(abs(fract(v.x * .78 + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.); gl_FragColor = vec4(mix(c, vec3(1.), .3), .3 * far * smoothstep(0., .25, v.x) * smoothstep(1., .75, v.x) * sin(v.y * 3.14159)); }',
      }), max(1, list.length)))
      this.made.push(bows.material as Material)
      list.forEach((s, i) => { const h = this.head(s); mesh.setMatrixAt(i, place(h.x, park.height(h.x, h.z), h.z, i)); bows.setMatrixAt(i, place((h.x + s.x) / 2, park.height(s.x, s.z) - 0.1, (h.z + s.z) / 2, s.heading, 1.25)) })
      mesh.count = bows.count = list.length; mesh.frustumCulled = bows.frustumCulled = false; bows.renderOrder = 4
    }
    if (season === 'spring' || season === 'summer') {
      this.butterflies = this.own(new InstancedMesh(Props.butterfly(), this.material(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { vertex: 'transformed.y += abs(position.x) * 1.5 * (.3 + sin(parkTime * 17. + parkRoot.x)); transformed.x *= .75;' }), 9))
      for (let i = 0; i < 9; i++) this.butterflies.setColorAt(i, tint.set(['#ffffff', '#ffd84d', '#ff9a4d', '#9fc3ff'][i % 4]!))
      this.butterflies.frustumCulled = false
    }
  }
  /** Where a spot's sprinkler stands: on the grass, to the side with more room. */
  head(s: Spot) { const side = this.park.shore(s.x - cos(s.heading) * 6, s.z + sin(s.heading) * 6) > 3 ? 1 : -1, d = side * 4.1 - s.across; return { x: s.x - cos(s.heading) * d, z: s.z + sin(s.heading) * d } }
  /** Many small things round each spot: across, along, up, size, and how far tipped over. */
  private spread(list: Spot[], shape: BufferGeometry, material: Material, each: number, put: (random: () => number, i: number) => readonly [number, number, number, number, number?], colours?: string[]) {
    const mesh = this.own(new InstancedMesh(shape, material, max(1, list.length * each))), random = mulberry32(44), matrices: Matrix4[] = [], tones = colours?.map(c => new Color(c)), tip = new Quaternion(), axis = new Vector3()
    for (const s of list) for (let i = 0; i < each; i++) {
      const [across, along, up, k, tipped = 0] = put(random, i), wide = across - (shape.attributes.position!.count > 60 ? s.across : 0), x = s.x - cos(s.heading) * wide + sin(s.heading) * along, z = s.z + sin(s.heading) * wide + cos(s.heading) * along
      q.setFromAxisAngle(UP, random() * TAU).multiply(tip.setFromAxisAngle(axis.set(random() - 0.5, 0, random() - 0.5).normalize(), tipped * (random() - 0.3)))
      const matrix = new Matrix4().compose(at.set(x, this.park.height(x, z) + up, z), q, size.set(k, k, k))
      if (tones) mesh.setColorAt(matrices.length, tones[floor(random() * tones.length)]!)
      mesh.setMatrixAt(matrices.length, matrix); matrices.push(matrix)
    }
    mesh.count = matrices.length; mesh.frustumCulled = false
    return { mesh, each, matrices }
  }

  /** The skater has rolled through a pile of leaves: it's gone until they're well away. */
  burst(spot: Spot) { this.gone.set(spot, 0); this.heap(spot, 0.12) }
  private heap(spot: Spot, k: number) {
    if (!this.spots) return
    const i = this.park.spots.filter(s => SPOTS[this.season][s.under] === 'leaves').indexOf(spot), { mesh, each, matrices } = this.spots, y = this.park.height(spot.x, spot.z)
    if (i < 0) return
    for (let n = i * each; n < (i + 1) * each; n++) { m.copy(matrices[n]!); m.elements[13] = y + (m.elements[13]! - y) * k; if (k < 1 && n % 3) m.scale(size.set(0, 0, 0)); mesh.setMatrixAt(n, m) }
    mesh.instanceMatrix.needsUpdate = true
  }
  /** A football rolls off when it's touched. */
  kick(b: Bump, heading: number) { const mesh = this.bumps.get(b)!; if (b.kind === 'football') this.balls.set(b, { t: 0, vx: sin(heading) * 7 - cos(heading) * 1.4, vz: cos(heading) * 7 + sin(heading) * 1.4, from: mesh.position.clone() }) }

  update(dt: number, camera: Camera, skate: Skate, skater: Vector3) {
    this.time += dt
    const f = camera.getWorldDirection(at), l = hypot(f.x, f.z) || 1, fx = f.x / l, fz = f.z / l, { x, z } = camera.position, s = this.seen.elements
    // Looking for the trees in view is quick, but there's no need to do it every frame.
    if (hypot(s[0]! - x, s[1]! - z) > 1 || s[2]! * fx + s[3]! * fz < 0.998) { s[0] = x; s[1] = z; s[2] = fx; s[3] = fz; for (const h of this.herds) h.refill(x, z, fx, fz) }
    UNIFORMS.parkFocus.value.set(lerp(x, skater.x, 0.6) + fx * 5, 0, lerp(z, skater.z, 0.6) + fz * 5)
    this.mow(UNIFORMS.parkFocus.value.x, UNIFORMS.parkFocus.value.z)
    for (const [spot, t] of this.gone) if (hypot(spot.x - skater.x, spot.z - skater.z) > 70) { this.gone.delete(spot); this.heap(spot, 1) } else this.gone.set(spot, t + dt)
    for (const [b, ball] of this.balls) {
      const mesh = this.bumps.get(b)!, v = Math.exp(-ball.t * 0.9)
      ball.t += dt; mesh.position.x += ball.vx * v * dt; mesh.position.z += ball.vz * v * dt
      mesh.position.y = this.park.height(mesh.position.x, mesh.position.z) + abs(sin(ball.t * 6)) * 0.3 * Math.exp(-ball.t * 2)
      mesh.rotation.x += 40 * v * dt * 0.6
      if (ball.t > 6 && hypot(ball.from.x - skater.x, ball.from.z - skater.z) > 50) { mesh.position.copy(ball.from); this.balls.delete(b) }
    }
    this.birds(dt, skate, skater)
  }

  private birds(dt: number, skate: Skate, skater: Vector3) {
    const { ducks, flock, pigeons, time, park } = this
    if (ducks) {
      const [cx, cz, rx, rz] = ducks.userData.on as [number, number, number, number], river = !park.data.ponds.length
      for (let i = 0; i < ducks.count; i++) {
        const t = time * (0.02 + hash(i, 1, 7) * 0.02) * (i % 2 ? 1 : -1) + i * 2.1, k = river ? 1 : 0.35 + hash(i, 2, 7) * 0.45, x = cx + cos(t) * rx * k, z = cz + sin(t) * rz * k * (river ? 0.7 : 1), way = i % 2 ? 1 : -1
        ducks.setMatrixAt(i, place(x, WATER + 0.012 * sin(time * 1.7 + i), z, Math.atan2(-sin(t) * rx * way, cos(t) * rz * way) + 0.2 * sin(time * 0.6 + i), i % 3 === 2 ? 0.75 : 1.15))
      }
      ducks.instanceMatrix.needsUpdate = true
    }
    // Pigeons peck about on the path ahead, and leave in good time.
    flock.age += dt
    const near = hypot(flock.x - skater.x, flock.z - skater.z)
    if (flock.flying ? flock.flying > 5 && flock.age > 22 : near > 90 || (flock.age > 45 && near > 30)) { const p = skate.where(48, 0); Object.assign(flock, { x: p.x, z: p.z, ground: park.height(p.x, p.z), flying: 0, age: 0 }) }
    if (!flock.flying && near < 4.2 + skate.speed * 0.45) { flock.flying = dt; for (const b of flock.birds) { b.way = Math.atan2(flock.x + b.dx - skater.x, flock.z + b.dz - skater.z) + (b.dx + b.dz) * 0.35; b.up = 2 + hash(floor(b.dx * 99), 1, 1) * 1.3 } }
    if (flock.flying) flock.flying += dt
    this.flap.value = clamp(flock.flying * 9, 0, 1)
    pigeons.visible = flock.flying < 6
    flock.birds.forEach((b, i) => {
      const t = max(0, flock.flying - i * 0.045), d = t * (2.6 + t * 1.5), peck = flock.flying ? 0 : max(0, sin(time * 2.1 + i * 1.7)) ** 6 * 0.75, walk = flock.flying ? 0 : sin(time * 0.35 + i * 2) * 0.35
      m.compose(at.set(flock.x + b.dx + sin(b.way) * d + sin(b.turn) * walk, flock.ground + t * b.up + t * t * 0.5, flock.z + b.dz + cos(b.way) * d + cos(b.turn) * walk), q.setFromAxisAngle(UP, t ? b.way : b.turn), size.set(1.15, 1.15, 1.15))
      pigeons.setMatrixAt(i, peck ? m.multiply(new Matrix4().makeRotationX(peck)) : m)
    })
    pigeons.instanceMatrix.needsUpdate = true
    if (!this.butterflies) return
    for (let i = 0; i < 9; i++) {
      // Each stays about one patch of lawn, and moves to the next as you leave it behind.
      const per = 34, u = Math.round((skater.x - hash(i, 5, 2) * per) / per), v = Math.round((skater.z - hash(i, 6, 2) * per) / per), t = time * 0.5 + i * 3
      const x = (u + hash(i, 5, 2)) * per + sin(t) * 2.2 + sin(t * 2.7) * 0.7, z = (v + hash(i, 6, 2)) * per + cos(t * 0.8) * 2.2 + cos(t * 2.3) * 0.7
      this.butterflies.setMatrixAt(i, place(x, park.height(x, z) + 0.75 + 0.35 * sin(t * 1.9) + 0.1 * sin(t * 9), z, Math.atan2(cos(t), -sin(t * 0.8)), park.shore(x, z) > 0 ? 1 : 0.001))
    }
    this.butterflies.instanceMatrix.needsUpdate = true
  }
  dispose() { this.root.removeFromParent(); for (const thing of this.made) thing.dispose() }
}

/** An arch with its colours across it: uv2 is across the bow, then along it. */
function rainbow() {
  const p: number[] = [], uv: number[] = [], index: number[] = [], n = 30
  for (let i = 0; i <= n; i++) for (const k of [0, 1]) { const t = i / n * PI, r = lerp(1.75, 1.32, k); p.push(cos(t) * r, sin(t) * r, 0); uv.push(k, i / n) }
  for (let i = 0; i < n; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setAttribute('uv2', new Float32BufferAttribute(uv, 2)); g.setIndex(index)
  return g
}
