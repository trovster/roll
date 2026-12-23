import { AdditiveBlending, BackSide, BufferGeometry, Color, DataTexture, DirectionalLight, DoubleSide, Float32BufferAttribute, Fog, HemisphereLight, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, RGBAFormat, RGFormat, Scene, ShaderChunk, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4 } from 'three'
import type { Camera, Material, WebGLProgramParametersWithUniforms } from 'three'
import { clamp, fbm, lerp, noise } from '../sim/Noise.ts'
import { CELL, REACH } from '../sim/Park.ts'
import type { Park } from '../sim/Park.ts'
import { sunOf } from '../sim/Shade.ts'
import type { Light } from '../sim/Shade.ts'
import type { Palette } from './Seasons.ts'

/** Lights are measured so that 1 leaves a white surface white. */
const WHITE = Math.PI
const GOLD = new Color('#ffbe55'), GOLD_HAZE = new Color('#ffd48c'), GOLD_SHADE = new Color('#c29a94')

/** Every material in the park reads these. The ground is painted from the same map that the glow reads. */
export const UNIFORMS = {
  parkMap: { value: null as DataTexture | null },
  parkLand: { value: null as DataTexture | null },
  /** The corner of the map, and one over its size. */
  parkBox: { value: new Vector4() },
  /** The way to the sun. */
  parkSun: { value: new Vector3(0, 1, 0) },
  parkTime: { value: 0 },
  /** How golden it is, 0 to 1. */
  parkGold: { value: 0 },
  /** Where the grass stands up around you. */
  parkFocus: { value: new Vector3() },
}
export const PARS = `
uniform sampler2D parkMap, parkLand; uniform vec4 parkBox; uniform vec3 parkSun; uniform float parkTime, parkGold;
varying vec3 vPark;
vec4 parkGround(vec2 p) { return texture2D(parkLand, (p - parkBox.xy) * parkBox.zw); }
float parkLight(vec3 p) {
  // What shades a point in the air also shades the ground beyond it.
  float up = max(0., p.y - (parkGround(p.xz).r * 16. - 8.));
  vec2 q = p.xz - parkSun.xz / parkSun.y * up;
  // The leaves stir.
  q += .13 * vec2(sin(parkTime * .9 + q.y * .6), cos(parkTime * .73 + q.x * .5));
  return texture2D(parkMap, (q - parkBox.xy) * parkBox.zw).r;
}`
// Level ground is as bright as the season says, however low the sun is.
const LIT = ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= parkHere * mix(1., .88 / parkSun.y, smoothstep(.55, .98, dot(geometryNormal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz)));')
// People are lit a little more kindly than the ground: less of the shade's colour, and a bit more light.
const KIND = 'getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );'
const PERSON = LIT.replace(KIND, `${KIND}\n irradiance = mix(irradiance, vec3(dot(irradiance, vec3(.3, .5, .2))) * vec3(1.08, 1., .93), .72) * 1.24 + vec3(.33, .29, .26) * max(0., dot(geometryNormal, normalize(vec3(-.4, .25, 1.))));`)
export interface Treat {
  /** Leaves ignore the map, because it is their own shadow, and let light through. */
  leafy?: boolean
  person?: boolean
  /** Bends in the wind. */
  sway?: number
  /** Extra code: more declarations, then something that changes diffuseColor or parkHere. */
  pars?: string; paint?: string; vertex?: string
  uniforms?: Record<string, { value: unknown }>
}
/** Adds the park's light and shade to one of three's own materials. */
export function treat<T extends Material>(material: T, { leafy = false, person = false, sway = 0, pars = '', paint = '', vertex = '', uniforms = {} }: Treat = {}): T {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, UNIFORMS, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPark; uniform float parkTime; uniform vec3 parkFocus;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 parkRoot = (modelMatrix * instanceMatrix[3]).xyz;
#else
  vec3 parkRoot = modelMatrix[3].xyz;
#endif
${sway ? `transformed.xz += ${sway.toFixed(3)} * vec2(sin(parkTime * 1.3 + parkRoot.x * .7 + position.y * 1.7), cos(parkTime * 1.1 + parkRoot.z * .6 + position.y * 1.3)) * (.4 + position.y);` : ''}${vertex}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  vec4 parkAt = vec4(transformed, 1.);
#ifdef USE_INSTANCING
  parkAt = instanceMatrix * parkAt;
#endif
  vPark = (modelMatrix * parkAt).xyz;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}${pars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n  float parkHere = ${leafy ? '1.' : 'parkLight(vPark)'};\n${paint}`)
      .replace('#include <lights_fragment_begin>', person ? PERSON : LIT)
    if (leafy) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_lambert_pars_fragment>', ShaderChunk.lights_lambert_pars_fragment.replace('saturate( dot( geometryNormal, directLight.direction ) )', 'saturate( dot( geometryNormal, directLight.direction ) * .68 + .32 )'))
  }
  material.customProgramCacheKey = () => [leafy, person, sway, pars, paint, vertex].join('|')
  return material
}

/** The sun, the sky and the haze, and how they turn golden. */
export class Daylight {
  readonly sun = new DirectionalLight('#fff', 1)
  readonly fog = new Fog('#fff', 45, 215)
  private soft = new HemisphereLight('#fff', '#fff', 1)
  private sky: Mesh<SphereGeometry, ShaderMaterial>
  private clouds: Mesh<BufferGeometry, MeshBasicMaterial>
  private skyline: Mesh<BufferGeometry, MeshBasicMaterial>[]
  private veil: Mesh<BufferGeometry, ShaderMaterial>
  private colours = { sun: new Color(), shade: new Color(), haze: new Color(), sky: new Color(), bounce: new Color() }
  private palette!: Palette
  private to = new Vector3()

  constructor(scene: Scene) {
    const { sun } = this
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.4
    Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 1, far: 34 })
    const uniforms = { sky: { value: this.colours.sky }, haze: { value: this.colours.haze }, warm: { value: this.colours.sun }, parkSun: UNIFORMS.parkSun, parkGold: UNIFORMS.parkGold }
    this.sky = new Mesh(new SphereGeometry(420, 32, 20), new ShaderMaterial({
      side: BackSide, depthWrite: false, depthTest: false, fog: false, uniforms,
      vertexShader: 'varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec3 sky, haze, warm, parkSun; uniform float parkGold; varying vec3 way;
void main() {
  vec3 d = normalize(way); float up = max(d.y, 0.), near = max(dot(d, parkSun), 0.);
  vec3 c = mix(haze, sky, smoothstep(0., .42, pow(up, .8)));
  c += warm * (pow(near, 5.) * (.1 + .16 * parkGold) + pow(near, 60.) * .28 + smoothstep(.9992, .9996, near) * .8);
  gl_FragColor = vec4(c, 1.);
  #include <colorspace_fragment>
}` }))
    this.sky.renderOrder = -2; this.sky.frustumCulled = false
    this.clouds = new Mesh(puffs(), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, fog: false }))
    this.clouds.renderOrder = -1; this.clouds.frustumCulled = false
    this.skyline = [0, 1].map(i => { const mesh = new Mesh(skyline(i), new MeshBasicMaterial({ fog: false, depthWrite: false, depthTest: false, side: DoubleSide })); mesh.renderOrder = -0.9 + i * 0.1; mesh.frustumCulled = false; return mesh })
    // Golden light over everything, from where the sun is.
    const full = new BufferGeometry(); full.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    this.veil = new Mesh(full, new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, uniforms: { at: { value: new Vector2() }, gold: UNIFORMS.parkGold, shape: { value: 1 } },
      vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'uniform vec2 at; uniform float gold, shape; varying vec2 p; void main() { float d = length((p - at) * vec2(shape, 1.)); gl_FragColor = vec4(vec3(1., .62, .2) * gold * (.24 * exp(-d * .8) + .03), 1.); }',
    }))
    this.veil.renderOrder = 50; this.veil.frustumCulled = false
    scene.fog = this.fog
    scene.add(sun, sun.target, this.soft, this.sky, this.clouds, ...this.skyline, this.veil)
  }

  /** Lights a park for a season. */
  set(park: Park, light: Light, palette: Palette) {
    this.palette = palette
    const { columns, rows, near } = park, map = new Uint8Array(columns * rows * 2)
    for (let i = 0; i < near.length; i++) { map[i * 2] = light.cells[i]! * 255; map[i * 2 + 1] = near[i]! / REACH * 255 }
    const texture = (data: Uint8Array, w: number, h: number, format: typeof RGFormat | typeof RGBAFormat, sharp = false) => {
      const t = new DataTexture(data, w, h, format)
      t.magFilter = LinearFilter; t.minFilter = sharp ? LinearMipmapLinearFilter : LinearFilter; t.generateMipmaps = sharp; t.anisotropy = sharp ? 8 : 1; t.unpackAlignment = 1; t.needsUpdate = true
      return t
    }
    // The lie of the land, a metre at a time: height, a little unevenness, how far under a tree, and how far from the water.
    const w = Math.ceil(columns * CELL), h = Math.ceil(rows * CELL), land = new Uint8Array(w * h * 4), under = new Float32Array(w * h)
    for (const t of park.trees) for (let j = Math.max(0, Math.floor(t.z - t.r * 1.4 - park.z)); j < Math.min(h, t.z + t.r * 1.4 - park.z); j++) for (let i = Math.max(0, Math.floor(t.x - t.r * 1.4 - park.x)); i < Math.min(w, t.x + t.r * 1.4 - park.x); i++) {
      if (!t.evergreen) under[j * w + i] = Math.max(under[j * w + i]!, clamp(1.4 - Math.hypot(park.x + i + 0.5 - t.x, park.z + j + 0.5 - t.z) / t.r, 0, 1))
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = park.x + i + 0.5, z = park.z + j + 0.5, k = (j * w + i) * 4
      land[k] = clamp((park.height(x, z) + 8) / 16, 0, 1) * 255; land[k + 1] = clamp(0.5 + fbm(x * 0.09, z * 0.09, 5) * 0.8, 0, 1) * 255
      land[k + 2] = under[j * w + i]! * 255; land[k + 3] = clamp((park.shore(x, z) + 8) / 16, 0, 1) * 255
    }
    UNIFORMS.parkMap.value?.dispose(); UNIFORMS.parkLand.value?.dispose()
    UNIFORMS.parkMap.value = texture(map, columns, rows, RGFormat, true); UNIFORMS.parkLand.value = texture(land, w, h, RGBAFormat)
    UNIFORMS.parkBox.value.set(park.x - CELL / 2, park.z - CELL / 2, 1 / (columns * CELL), 1 / (rows * CELL))
    const s = sunOf(light.season); UNIFORMS.parkSun.value.set(s.x, s.y, s.z)
    this.clouds.material.color.set(palette.haze).lerp(new Color('#fff'), 0.6)
    this.glow(UNIFORMS.parkGold.value)
  }
  /** Turns everything golden by this much. */
  glow(gold: number) {
    const { palette: p, colours: c, sun, soft } = this
    UNIFORMS.parkGold.value = gold
    c.sun.set(p.sun).lerp(GOLD, gold * 0.72); c.shade.set(p.shade).lerp(GOLD_SHADE, gold * 0.62); c.haze.set(p.haze).lerp(GOLD_HAZE, gold * 0.85); c.sky.set(p.sky).lerp(GOLD_HAZE, gold * 0.42)
    sun.color.copy(c.sun); sun.intensity = WHITE * p.bright * (1 + gold * 0.08)
    soft.color.copy(c.shade); soft.groundColor.copy(c.shade).lerp(c.bounce.set(p.grass), 0.35).multiplyScalar(0.72); soft.intensity = WHITE * p.dim
    this.fog.color.copy(c.haze)
    this.skyline.forEach((s, i) => s.material.color.copy(c.haze).lerp(c.bounce.set(i ? p.evergreen : p.shade), i ? 0.3 : 0.22))
  }
  /** Keeps the sky round the camera and the shadow under the skater. */
  follow(camera: Camera, skater: Vector3, dt: number) {
    UNIFORMS.parkTime.value += dt
    const s = UNIFORMS.parkSun.value
    this.sun.target.position.copy(skater).y += 0.85
    this.sun.position.copy(s).multiplyScalar(14).add(this.sun.target.position)
    this.sky.position.copy(camera.position); this.clouds.position.copy(camera.position)
    for (const s of this.skyline) s.position.copy(camera.position)
    this.clouds.rotation.y += dt * 0.0016
    this.to.copy(s).multiplyScalar(300).add(camera.position).project(camera)
    const ahead = s.dot(camera.getWorldDirection(new Vector3())) > 0
    this.veil.material.uniforms.at!.value.set(ahead ? clamp(this.to.x, -1.6, 1.6) : 0, ahead ? clamp(this.to.y, -1, 1.6) : 1.2)
    this.veil.visible = UNIFORMS.parkGold.value > 0.005
  }
}

/** Flat, layered clouds, low on the horizon. */
function puffs() {
  const p: number[] = [], c: number[] = []
  const random = (i: number) => Math.abs(Math.sin(i * 127.1 + 3.7) * 43758.5453) % 1
  for (let k = 0; k < 15; k++) {
    const a = k / 15 * Math.PI * 2 + random(k) * 0.3, up = 0.13 + random(k + 40) * 0.3, wide = 0.1 + random(k + 80) * 0.16, blobs = 5
    for (let b = 0; b < blobs; b++) {
      const t = b / (blobs - 1) - 0.5, r = wide * (0.42 - Math.abs(t) * 0.42) * (0.75 + random(k * 9 + b) * 0.6), n = 14, x = a + t * wide * 2
      const at = (dx: number, dy: number) => { const u = up + Math.max(dy, -r * 0.16), v = x + dx; return [Math.cos(v) * 300 * Math.cos(u), Math.sin(u) * 300, Math.sin(v) * 300 * Math.cos(u)] as const }
      for (let i = 0; i < n; i++) {
        const q = i / n * Math.PI * 2, s = (i + 1) / n * Math.PI * 2
        for (const [dx, dy] of [[0, 0], [Math.cos(s) * r, Math.sin(s) * r], [Math.cos(q) * r, Math.sin(q) * r]] as const) { p.push(...at(dx, dy)); const l = lerp(0.9, 1, clamp(dy / r + 0.6, 0, 1)); c.push(l, l, l) }
      }
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setAttribute('color', new Float32BufferAttribute(c, 3))
  return g
}
/** What's beyond the park: hills, then a line of trees with a few roofs and a spire. */
function skyline(near: number) {
  const p: number[] = [], n = near ? 420 : 90, R = 300
  const tall = (i: number) => near ? 7 + 5 * Math.abs(noise(i * 0.33, 3, 8)) + 3.5 * Math.abs(noise(i * 0.95, 9, 4)) : 17 + 15 * noise(i * 0.16, 1, 2) + 4 * noise(i * 0.5, 4, 6)
  const quad = (a: number, b: number, y0: number, ya: number, yb: number) => { const [ax, az, bx, bz] = [Math.cos(a) * R, Math.sin(a) * R, Math.cos(b) * R, Math.sin(b) * R]; p.push(ax, y0, az, bx, y0, bz, bx, yb, bz, ax, y0, az, bx, yb, bz, ax, ya, az) }
  for (let i = 0; i < n; i++) quad(i / n * Math.PI * 2, (i + 1) / n * Math.PI * 2, -40, tall(i), tall((i + 1) % n))
  if (near) for (const [a, w, h, roof] of [[0.6, 0.016, 15, 21], [0.635, 0.02, 12, 17], [0.7, 0.012, 16, 40], [2.4, 0.022, 13, 19], [2.46, 0.018, 17, 17], [3.6, 0.02, 14, 20], [4.5, 0.012, 17, 34], [4.54, 0.026, 13, 19], [5.5, 0.02, 15, 21]] as const) { quad(a - w, a + w, 0, h, h); quad(a - w * 1.15, a, h, h, roof); quad(a, a + w * 1.15, h, roof, h) }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3))
  return g
}
