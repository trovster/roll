import { CircleGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, NoToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import type { BufferGeometry } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { Park, SEAT } from '../sim/Park.ts'
import { PARKS } from '../sim/Parks.ts'
import type { ParkId } from '../sim/Parks.ts'
import { Light, sunOf } from '../sim/Shade.ts'
import type { Season } from '../sim/Shade.ts'
import { CRUISE, STEP, Skate } from '../sim/Skate.ts'
import type { Happening } from '../sim/Skate.ts'
import { STILL } from '../skater/Pose.ts'
import type { Doing } from '../skater/Pose.ts'
import { OUTFITS, Skater } from '../skater/Skater.ts'
import type { HelmetId, OutfitId } from '../skater/Skater.ts'
import { SCALE } from '../skater/Body.ts'
import { Daylight, treat } from './Daylight.ts'
import { Effects } from './Effects.ts'
import { Input } from './Input.ts'
import { ParkView } from './ParkView.ts'
import { SEASONS } from './Seasons.ts'
import { Sound, readMuted, saveMuted } from './Sound.ts'
import { UNLOCKS, Wardrobe, readChoice, readTotal, saveTotal, unlocked } from './Wardrobe.ts'
import type { Choice, Tab } from './Wardrobe.ts'

export interface Options { season?: Season; park?: ParkId; outfit?: OutfitId; helmetStyle?: HelmetId; /** Where to start rolling, instead of at the wardrobe. */ at?: string; golden: boolean; stats: boolean }
type State = 'dressing' | 'lacing' | 'rolling' | 'paused' | 'photo'
/** Where the camera is, what it looks at, and where that sits on the screen, in pixels from its middle. */
interface Shot { eye: Vector3; at: Vector3; fov: number; roll: number; dx: number; dy: number }

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
/** Seconds to lace up, and for the camera to swing round behind. */
const LACE = 2.7
const MOVE = 1.9
/** Seconds before the buttons fade while you roll. */
const QUIET = 3
/** What the camera shows for each tab: the height of its middle, and how much it takes in. */
const CLOSE: Record<Tab, readonly [y: number, tall: number]> = { skater: [1.42, 1.15], skates: [0.2, 0.72], helmet: [1.66, 0.66], outfit: [0.95, 2.15], season: [1.15, 4.4], park: [1.15, 5] }
/** Metres along a path, for ?at=. */
const SCENES: Partial<Record<ParkId, Record<string, [lane: number, s: number]>>> = { bandstand: { pond: [8, 14], tunnel: [0, 60], woods: [6, 60], bandstand: [2, 70], lawn: [4, 60] }, riverside: { bridge: [16, 20], promenade: [2, 40], boathouse: [10, 40] }, arboretum: { glasshouse: [22, 14], woods: [0, 60], pond: [2, 70] } }
const parks = new Map<ParkId, Park>(), lights = new Map<string, Light>()
const parkOf = (id: ParkId) => { let p = parks.get(id); if (!p) parks.set(id, p = new Park(PARKS[id])); return p }
const lightOf = (id: ParkId, season: Season) => { const key = `${id} ${season}`; let l = lights.get(key); if (!l) lights.set(key, l = new Light(parkOf(id), season)); return l }

export class Game {
  readonly renderer: WebGLRenderer
  readonly camera = new PerspectiveCamera(50, 1, 0.08, 520)
  readonly choice: Choice
  skate!: Skate
  state: State = 'dressing'
  sound?: Sound
  private scene = new Scene()
  private day: Daylight
  private view?: ParkView
  private skater = new Skater(m => treat(m, { person: true }))
  private effects = new Effects()
  private blob: Mesh<BufferGeometry, MeshBasicMaterial>
  private wardrobe: Wardrobe
  private input: Input
  private orbit?: OrbitControls
  private root: HTMLElement
  private controller = new AbortController()
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  private place = ''
  private muted = readMuted()
  private coarse = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch')

  /** Points along the way they've come, for the camera to ride. */
  private crumbs: { d: number; x: number; z: number }[] = []
  private follow = { across: 0, x: 0, z: 0, wide: 0, roll: 0, bend: 0 }
  private doing: Doing = { ...STILL }
  private lacing = 0
  /** The way they face at the wardrobe, and how far you've turned them. */
  private facing = 0
  private turned = 0
  private swing = 0
  private yaw = 0
  private drag?: { id: number; x: number }
  private from?: Shot
  private moving = 1
  private shot?: Shot
  private free = { x: 0, y: 0, wide: 1, high: 1 }
  private at = new Vector3()
  private feet = [new Vector3(), new Vector3()]
  private mouth = new Vector3()
  private gold = 0
  private lit = 0
  private golden: boolean

  private begun = readTotal()
  private kept = this.begun
  /** The total when they were last told what had opened. */
  private told = this.begun
  /** The hints they've had. Anyone who has skated before doesn't need them. */
  private learnt = new Set(this.begun > 300 ? ['push', 'carve', 'crouch', 'hop'] : [])
  private accumulator = 0
  private last = 0
  private quiet = 0
  private width = 1
  private height = 1
  private ratio = Math.min(devicePixelRatio, 2)
  private slow = { time: 0, frames: 0 }
  private shown = false
  private stats?: HTMLElement
  private lock?: WakeLockSentinel

  constructor(root: HTMLElement, options: Options) {
    this.root = root; this.golden = options.golden
    const canvas = root.querySelector('canvas')!
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.toneMapping = NoToneMapping; this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap
    if (this.coarse) root.classList.add('touched')
    this.day = new Daylight(this.scene)
    // A soft patch under the skates, so they don't float in the shade.
    const disc = new CircleGeometry(0.4, 20).rotateX(-Math.PI / 2), n = disc.attributes.position!.count
    disc.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, (_, i) => [0.05, 0.04, 0.08, i ? 0 : 1]).flat(), 4))
    this.blob = new Mesh(disc, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); this.blob.renderOrder = 2
    this.scene.add(this.skater.root, this.effects.root, this.blob)

    this.choice = readChoice()
    for (const k of ['season', 'park', 'outfit', 'helmetStyle'] as const) if (options[k]) Object.assign(this.choice, { [k]: options[k] })
    if (options.outfit) {
      const preset = OUTFITS[options.outfit]
      ;[this.choice.main, this.choice.second] = this.choice.colours[options.outfit] ?? [preset.main, preset.second]
    }
    this.wardrobe = new Wardrobe(root, this.choice, this.begun, what => {
      this.wake(); this.sound?.tap()
      if (what === 'look') return this.dress()
      if (what === 'tab') return this.cutTo()
      // A new park takes a moment to grow, so show the choice first.
      setTimeout(() => { this.travel(); this.cutTo() }, 40)
    })
    this.dress(); this.travel(false)

    const { signal } = this.controller, on = (id: string, act: () => void) => byId(id).addEventListener('click', e => {
      // After a click, let go of the button, so that Space hops again.
      if (e.detail) byId(id).blur()
      this.wake(); act()
    }, { signal })
    root.querySelector('form')!.addEventListener('submit', e => { e.preventDefault(); this.wake(); this.laceUp() }, { signal })
    on('mute', () => this.mute()); on('pause', () => this.pause()); on('resume', () => this.pause()); on('change', () => this.undress()); on('photo', () => this.photo()); on('done', () => this.photo()); on('save', () => this.save())
    this.input = new Input(canvas, {
      rolling: () => this.state === 'rolling', push: () => { this.skate.push(); this.learn('push') }, hop: () => { this.skate.hop(); this.learn('hop') },
      photo: () => this.photo(), pause: () => { if (this.state === 'photo') this.photo(); else this.pause() }, mute: () => this.mute(),
    })
    // At the wardrobe, a drag turns the skater round.
    canvas.addEventListener('pointerdown', e => { this.wake(); if (this.state === 'dressing' && !this.drag) { this.drag = { id: e.pointerId, x: e.clientX }; canvas.setPointerCapture(e.pointerId) } }, { signal })
    canvas.addEventListener('pointermove', e => { if (this.drag?.id !== e.pointerId) return; this.turned += (e.clientX - this.drag.x) * 0.011; this.drag.x = e.clientX }, { signal })
    for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, e => { if (this.drag?.id === e.pointerId) this.drag = undefined }, { signal })
    for (const type of ['pointermove', 'pointerdown', 'keydown'] as const) addEventListener(type, e => {
      this.quiet = 0
      if (e instanceof PointerEvent && e.pointerType === 'touch' && !this.coarse) { this.coarse = true; root.classList.add('touched') }
    }, { signal, passive: true })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.state === 'rolling') this.pause(); this.keep() } else this.stayAwake()
      this.sound?.setActive(!document.hidden)
    }, { signal })
    addEventListener('pagehide', () => this.keep(), { signal })
    if (options.stats) { this.stats = document.createElement('output'); this.stats.className = 'stats'; root.append(this.stats) }
    byId('mute').setAttribute('aria-pressed', String(this.muted))
    const sizer = new ResizeObserver(() => { this.resize(); if (this.state === 'paused') this.draw(0) })
    sizer.observe(canvas); sizer.observe(root.querySelector('.wardrobe .panel')!); signal.addEventListener('abort', () => sizer.disconnect())
    this.enter('dressing')
    this.resize()
    if (options.at) this.jump(options.at)
    this.last = performance.now()
    this.renderer.setAnimationLoop(now => this.frame(now))
  }

  // Getting ready

  private dress() { this.skater.wear(this.choice); this.effects.trail = this.choice.trail }
  /** Goes to the chosen park and season. */
  private travel(keepPlace = true) {
    const { choice } = this, park = parkOf(choice.park), light = lightOf(choice.park, choice.season), palette = SEASONS[choice.season], same = this.place.startsWith(choice.park)
    this.view?.dispose()
    this.day.set(park, light, palette)
    this.view = new ParkView(park, light, palette); this.scene.add(this.view.root)
    this.effects.set(choice.season, palette, park, this.view)
    if (keepPlace && same) this.skate.light = light
    else { const { total = 0, distance = 0 } = this.skate ?? {}; this.skate = Object.assign(new Skate(park, light), { across: 0.95, total, distance }); this.settle() }
    this.place = `${choice.park} ${choice.season}`
    this.face()
    this.sound?.season(choice.season)
  }
  /** Fills in the way behind, as if they'd just skated here. */
  private settle() {
    const { skate } = this
    this.crumbs = []
    for (let k = 40; k >= 0; k--) { const p = skate.park.at(skate.lane, Math.max(0, skate.s - k * 0.4)); this.crumbs.push({ d: skate.distance - k * 0.4, x: p.x, z: p.z }) }
    this.follow.across = skate.across; this.shot = undefined
  }
  /** Turns the skater so that the sun is on their face and nothing stands between them and the camera. */
  private face() {
    const { park, light } = this.skate, { x, z } = this.skate.where(), sun = sunOf(light.season), to = Math.atan2(sun.x, sun.z)
    const things = [...park.trees.map(t => ({ ...t, r: t.evergreen ? t.r : 0.5 })), ...park.bushes, ...this.view!.stands]
    // How much room there is beside a line from the skater to the camera.
    const room = (a: number) => { let gap = 1.3; for (const t of things) { const dx = t.x - x, dz = t.z - z, on = clamp(dx * Math.sin(a) + dz * Math.cos(a), 0, 9.5); gap = Math.min(gap, Math.hypot(dx - Math.sin(a) * on, dz - Math.cos(a) * on) - t.r) } return gap }
    const score = (off: number) => room(to + off) - 0.45 * Math.abs(Math.abs(off) - 0.55)
    this.facing = to + Array.from({ length: 31 }, (_, i) => (i - 15) / 5).reduce((a, b) => score(b) > score(a) ? b : a)
    this.turned = 0
  }
  private laceUp() {
    if (this.state !== 'dressing') return
    this.lacing = 0; this.turned = wrap(this.turned + this.swing); this.swing = 0
    this.sound?.lace()
    this.enter('lacing')
  }
  private setOff() {
    this.cutTo()
    Object.assign(this.skate, { speed: 1.2, crouch: 0, drift: 0 }); this.skate.happened.length = 0
    this.input.release(); this.enter('rolling')
  }
  /** Back to the wardrobe, wherever they are. */
  private undress() {
    this.keep(); this.wardrobe.refresh(this.kept)
    Object.assign(this.skate, { rest: undefined, speed: 0, drift: 0, air: 0, rise: 0, spin: 0, crouch: 0, brake: 0, pushed: 99 })
    this.yaw = this.skate.where().heading; this.turned = 0
    this.face(); this.cutTo(); this.enter('dressing')
  }

  // States

  private enter(state: State) {
    this.state = this.root.dataset.state = state
    this.accumulator = 0
    this.sound?.hush(state === 'paused' || state === 'photo' ? 1 : 0)
    if (state === 'rolling') this.stayAwake()
    this.hint(); this.space()
  }
  /** Sound can only start from a tap, so every press comes through here. */
  private wake() {
    if (!this.sound) { this.sound = new Sound(this.muted); this.sound.season(this.choice.season) }
    this.sound.setActive(true)
  }
  private stayAwake() {
    if (this.state !== 'rolling' || (this.lock && !this.lock.released)) return
    navigator.wakeLock?.request('screen').then(lock => { this.lock = lock }, () => {})
  }
  private mute() { this.muted = !this.muted; saveMuted(this.muted); this.wake(); this.sound!.setMuted(this.muted); byId('mute').setAttribute('aria-pressed', String(this.muted)) }
  private pause() {
    if (this.state === 'paused') { this.input.release(); return this.enter('rolling') }
    if (this.state !== 'rolling') return
    this.input.release(); this.news(); this.enter('paused')
    if (!this.coarse) byId('resume').focus({ preventScroll: true })
  }
  /** Saves how far they've gone. */
  private keep() { const total = this.begun + this.skate.total; if (total > this.kept) { this.kept = total; saveTotal(total) } }
  /** What the pause has to say: how far, what's next, and anything that has just opened. */
  private news() {
    this.keep()
    const fresh = unlocked(this.kept).filter(u => u.at > this.told), next = UNLOCKS.find(u => u.at > this.kept), km = (m: number) => m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`
    this.told = Math.max(this.told, ...fresh.map(u => u.at))
    byId('news').replaceChildren(...fresh.map(u => { const p = document.createElement('p'), b = Object.assign(document.createElement('strong'), { textContent: u.title }); p.append(b, ` ${u.where}`); return p }))
    byId('far').textContent = `${km(this.skate.distance)} today.${next ? ` Something new in ${km(next.at - this.kept)}, or half that in golden light.` : ''}`
  }

  private photo() {
    if (this.state === 'photo') { this.orbit?.dispose(); this.orbit = undefined; this.from = this.shot; this.moving = 1; this.shot = undefined; return this.enter('paused') }
    if (this.state !== 'rolling' && this.state !== 'paused') return
    this.input.release(); this.news(); this.enter('photo')
    const { camera } = this, o = this.orbit = new OrbitControls(camera, this.renderer.domElement)
    camera.clearViewOffset(); camera.up.set(0, 1, 0)
    o.target.copy(this.at).y += 0.95; o.enablePan = false; o.minDistance = 0.9; o.maxDistance = 9; o.minPolarAngle = 0.35; o.maxPolarAngle = Math.PI / 2 - 0.02; o.enableDamping = true; o.rotateSpeed = 0.7
    o.update()
  }
  /** The picture has nothing on it but the park. */
  private save() {
    this.renderer.render(this.scene, this.camera)
    const flash = this.root.querySelector('.flash')!
    flash.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => flash.classList.remove('on')))
    this.sound?.click()
    this.renderer.domElement.toBlob(blob => { if (blob) void share(blob) }, 'image/png')
  }
  private learn(what: string) { if (this.learnt.has(what)) return; this.learnt.add(what); this.hint() }
  /** One thing at a time, and only the first time. */
  private hint() {
    const { coarse, learnt } = this, hint = byId('hint'), lines: [string, string, string][] = [['push', 'Tap to push off', 'Press ↑ to push off, or click'], ['carve', 'Slide your thumb to carve', 'Press ← or → to carve, or drag'], ['crouch', 'Hold to crouch and coast', 'Hold C to crouch and coast'], ['hop', 'Flick up to hop', 'Press Space to hop']]
    const line = this.state === 'rolling' ? lines.find(([id]) => !learnt.has(id)) : undefined
    const text = this.state === 'rolling' && this.skate.rest ? (coarse ? 'Tap to skate again' : 'Press ↑ or click to skate again') : line?.[coarse ? 1 : 2] ?? ''
    if (text && hint.textContent !== text) hint.textContent = text
    hint.classList.toggle('off', !text)
  }

  // Layout

  /** The part of the screen that's free for the skater. */
  private space() {
    const box = this.renderer.domElement.getBoundingClientRect(), panel = this.root.querySelector('.wardrobe .panel')!.getBoundingClientRect(), title = this.root.querySelector('.wardrobe header')!.getBoundingClientRect()
    if (this.width > this.height) this.free = { x: 0, y: 0, wide: panel.left - box.left, high: this.height }
    else { const y = (title.top + title.bottom) / 2 - box.top + title.height * 0.3; this.free = { x: 0, y, wide: this.width, high: Math.max(80, panel.top - box.top - y) } }
  }
  private resize() {
    const { clientWidth, clientHeight } = this.renderer.domElement
    if (!clientWidth || !clientHeight) return
    this.width = clientWidth; this.height = clientHeight
    this.renderer.setPixelRatio(Math.min(this.ratio, 2560 / this.width))
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height; this.camera.updateProjectionMatrix()
    this.space()
  }
  /** Draws fewer pixels if the device can't keep up. */
  private pace(ms: number) {
    const s = this.slow
    if (ms > 250) { s.time = s.frames = 0; return }
    s.time += ms; s.frames++
    if (s.time < 3000) return
    if (s.time / s.frames > 21 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - 0.25); this.resize() }
    s.time = s.frames = 0
  }

  // Every frame

  private frame(now: number) {
    // The first frame can be stamped before the game was made, and time mustn't run backwards.
    const ms = Math.max(0, now - this.last), dt = Math.min(0.1, ms / 1000)
    this.last = now
    if (this.state === 'paused' && this.shot) return
    this.pace(ms)
    if (this.state === 'rolling') this.roll(dt)
    if (this.state === 'lacing' && (this.lacing += dt) >= LACE) this.setOff()
    this.draw(this.state === 'photo' || this.state === 'paused' ? 0 : dt)
    if (this.stats) {
      const { triangles, calls } = this.renderer.info.render, { skate } = this
      this.stats.textContent = `${(1000 / ms).toFixed(0)} fps  ${this.renderer.domElement.width}×${this.renderer.domElement.height}  ${(triangles / 1000).toFixed(0)}k tris  ${calls} calls\nskater ${(this.skater.triangles / 1000).toFixed(1)}k  lane ${skate.lane.id} at ${skate.s.toFixed(0)}  ${skate.speed.toFixed(1)} m/s  sun ${skate.sun.toFixed(2)}  glow ${skate.glow.toFixed(2)}`
    }
  }
  private roll(dt: number) {
    const { skate, input } = this, hands = input.read(), rest = skate.rest
    this.accumulator += dt
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP; skate.step(hands)
      const last = this.crumbs.at(-1)!
      if (skate.distance - last.d > 0.3) { const p = skate.where(0, 0); this.crumbs.push({ d: skate.distance, x: p.x, z: p.z }); if (this.crumbs.length > 80) this.crumbs.shift() }
    }
    for (const h of skate.happened) this.happen(h)
    skate.happened.length = 0
    if (skate.rest !== rest) this.hint()
    if (Math.abs(hands.carve) > 0.35) this.learn('carve')
    if (skate.crouch > 0.7) this.learn('crouch')
    if (this.begun + skate.total - this.kept > 120) this.keep()
    this.quiet += dt
    this.root.classList.toggle('quiet', this.quiet > QUIET)
  }
  private happen(h: Happening) {
    const { skate, effects } = this
    effects.happen(h, skate, this.at)
    this.sound?.happen(h, skate)
    if (h.kind === 'land') this.doing.landed = 0
  }

  private draw(dt: number) {
    const { skate, skater, doing, camera, view, day, follow } = this, rolling = this.state === 'rolling' || this.state === 'paused' || this.state === 'photo', extra = rolling ? skate.speed * this.accumulator : 0
    const here = skate.position(extra, skate.across + skate.drift * this.accumulator), ground = skate.park.height(here.x, here.z)
    const rest = skate.rest, bench = rest?.bench
    this.at.set(here.x, ground, here.z)

    // The skater.
    const soon = skate.where(extra + 1.2, 0), bend = -wrap(soon.heading - here.heading) / 1.2 * skate.speed ** 2 / 9.81
    follow.bend += (bend - follow.bend) * ease(6, dt)
    Object.assign(doing, {
      rest: rest && bench ? { progress: rest.progress, seat: (skate.park.height(bench.x, bench.z) + SEAT - ground) / SCALE[this.choice.body] } : undefined,
      time: doing.time + dt, speed: rolling ? skate.speed : 0, stride: skate.stride, crouch: skate.crouch, brake: skate.brake, air: skate.air, rise: skate.rise, spin: skate.spin, pushed: skate.pushed, landed: doing.landed + dt,
      lean: rolling ? clamp(skate.drift / 2.2 * 0.85 + follow.bend * 1.5, -1.15, 1.15) : 0, look: lerp(doing.look, rolling ? skate.way : 0, ease(3.2, dt)),
      still: lerp(doing.still, rolling ? 0 : 1, ease(rolling ? 3.5 : 5, dt)), striding: lerp(doing.striding, rolling ? skate.striding : 0, ease(8, dt)), lace: this.state === 'lacing' ? clamp(this.lacing / LACE, 0, 1) : 0,
    })
    if (this.state === 'dressing' && !this.drag) this.swing = 0.62 * Math.sin(doing.time * 0.42) * smooth(0, 1.5, doing.time)
    const slip = rolling ? Math.atan2(skate.drift, Math.max(3, skate.speed)) * 0.55 : 0, want = rolling ? here.heading - slip : this.facing + this.turned + this.swing
    this.yaw = this.state === 'dressing' && this.drag ? want : this.yaw + wrap(want - this.yaw) * (this.shown ? ease(rolling ? (this.moving < 1 ? 3 : 14) : 7, dt) : 1)
    const d = 0.6, slope = (skate.park.height(here.x + Math.sin(this.yaw) * d, here.z + Math.cos(this.yaw) * d) - skate.park.height(here.x - Math.sin(this.yaw) * d, here.z - Math.cos(this.yaw) * d)) / (2 * d)
    skater.root.position.set(here.x, ground + skate.air, here.z); skater.root.rotation.set(-Math.atan(slope) * smooth(0.68, 0, rest?.progress ?? 0), this.yaw, 0, 'YXZ')
    skater.update(doing, dt); skater.root.updateMatrixWorld()
    this.blob.position.set(here.x, ground + 0.012, here.z); this.blob.material.opacity = 0.3 * smooth(0.7, 0, skate.air); this.blob.scale.setScalar(1 + skate.air)

    // The light.
    const gold = (this.golden || skate.golden) && this.state !== 'dressing' ? 1 : 0
    this.gold = this.shown ? this.gold + (gold - this.gold) * ease(gold ? 0.9 : 0.6, dt) : gold
    if (Math.abs(this.gold - this.lit) > 0.002) day.glow(this.lit = this.gold)
    this.meter()

    // The camera.
    if (this.state === 'photo') { this.orbit!.update(); if (camera.position.y < skate.park.height(camera.position.x, camera.position.z) + 0.12) camera.position.y = skate.park.height(camera.position.x, camera.position.z) + 0.12 }
    else {
      const target = rolling ? this.behind(here, ground, extra, dt) : this.beside(ground)
      this.moving = Math.min(1, this.moving + dt / MOVE)
      if (this.from && this.moving < 1) {
        const t = smooth(0, 1, this.moving), { from } = this
        // Round the skater rather than through them.
        const a = from.eye.clone().sub(this.at), b = target.eye.clone().sub(this.at), ra = Math.hypot(a.x, a.z), rb = Math.hypot(b.x, b.z), ta = Math.atan2(a.x, a.z), r = lerp(ra, rb, t), q = ta + wrap(Math.atan2(b.x, b.z) - ta) * t
        target.eye.set(this.at.x + Math.sin(q) * r, lerp(from.eye.y, target.eye.y, t), this.at.z + Math.cos(q) * r); target.at.lerpVectors(from.at, target.at, t)
        for (const k of ['fov', 'roll', 'dx', 'dy'] as const) target[k] = lerp(from[k], target[k], t)
      }
      this.shot = target
      camera.position.copy(target.eye)
      camera.up.set(0, 1, 0).applyAxisAngle(new Vector3().copy(target.at).sub(target.eye).normalize(), target.roll)
      camera.lookAt(target.at); camera.fov = target.fov
      camera.setViewOffset(this.width, this.height, -target.dx, -target.dy, this.width, this.height)
    }
    camera.updateMatrixWorld()
    day.follow(camera, this.at, dt)
    if (dt || !this.shown) {
      skater.bones.Foot_L!.getWorldPosition(this.feet[0]!); skater.bones.Foot_R!.getWorldPosition(this.feet[1]!); skater.bones.Mouth!.getWorldPosition(this.mouth)
      view!.update(dt, camera, skate, this.at)
      this.effects.update(dt, skate, this.at, this.feet, this.mouth, camera, this.renderer.domElement.height, this.state === 'rolling')
      this.sound?.update({ speed: this.state === 'rolling' ? skate.speed : 0, stride: skate.stride, striding: doing.striding, air: skate.air > 0, carve: Math.max(Math.abs(skate.drift) / 2.2, skate.brake), slide: skate.slide > 0, glow: this.golden ? 1 : skate.glow, gold: this.gold, sun: skate.sun, deck: skate.park.shore(here.x, here.z) < 2 })
    } else view!.update(0, camera, skate, this.at)
    this.renderer.render(this.scene, camera)
    if (!this.shown) { this.shown = true; window.loaded(1); byId('splash').classList.add('gone') }
  }
  private cutTo() { this.from = this.shot; this.moving = 0 }

  /** In front of the skater at the wardrobe, showing whatever you're choosing, in the space beside the panel. */
  private beside(ground: number): Shot {
    const { free, facing, at: p } = this, [y, tall] = this.state === 'lacing' ? [0.8, 2.1] as const : CLOSE[this.wardrobe.tab], fov = 30, k = SCALE[this.choice.body]
    const each = Math.max(tall / free.high, tall * 0.5 / free.wide) * k, back = each * this.height / (2 * Math.tan(fov * Math.PI / 360)), far = Math.min(back, 11)
    const at = new Vector3(p.x, ground + y * k, p.z), up = tall < 1 ? 0.22 : 0.08
    const eye = new Vector3(p.x + Math.sin(facing) * far, at.y + far * up, p.z + Math.cos(facing) * far)
    eye.y = Math.max(eye.y, this.skate.park.height(eye.x, eye.z) + 0.25)
    return { eye, at, fov, roll: 0, dx: free.x + free.wide / 2 - this.width / 2, dy: free.y + free.high / 2 - this.height / 2 }
  }
  /** Behind them, on the path they came along. */
  private behind(here: { x: number; z: number; heading: number }, ground: number, extra: number, dt: number): Shot {
    const { skate, follow, crumbs } = this, calm = this.calm.matches, narrow = smooth(1.25, 0.55, this.camera.aspect), first = !this.shot
    const rush = smooth(CRUISE + 0.3, 7.5, skate.speed), back = 3.6 + narrow * 1.5 + (calm ? 0 : rush * 0.45), d = skate.distance + extra - back
    let i = crumbs.length - 1
    while (i > 1 && crumbs[i - 1]!.d > d) i--
    const a = crumbs[i - 1]!, b = crumbs[i]!, t = (d - a.d) / (b.d - a.d || 1), x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t), long = Math.hypot(b.x - a.x, b.z - a.z) || 1
    follow.across += (skate.across * 0.82 - follow.across) * (first ? 1 : ease(2.6, dt)); follow.wide += (rush - follow.wide) * (first ? 1 : ease(1.6, dt)); follow.roll += ((calm ? 0 : this.doing.lean * 0.045) - follow.roll) * ease(3, dt)
    // Look at a point ahead, eased from side to side so that a change of mind at a junction doesn't jerk.
    const ahead = skate.where(extra + 4.5, skate.across * 0.7), k = first ? 1 : ease(3.2, dt)
    follow.x += (ahead.x - here.x - follow.x) * k; follow.z += (ahead.z - here.z - follow.z) * k
    const eye = new Vector3(x - (b.z - a.z) / long * follow.across, 0, z + (b.x - a.x) / long * follow.across)
    eye.y = lerp(skate.park.height(eye.x, eye.z), ground, 0.4) + 1.9 + narrow * 0.35
    const at = new Vector3(here.x + follow.x, 0, here.z + follow.z)
    at.y = lerp(skate.park.height(at.x, at.z), ground, 0.5) + 0.98 + skate.air * 0.25
    const fov = 50 + narrow * 13 + (calm ? 0 : follow.wide * 6)
    if (skate.rest) {
      // Look back at the seat from the path the skater came along.
      const { bench, progress } = skate.rest, t = smooth(0, 1, progress)
      const side = Math.sign(Math.sin(bench.heading - skate.where().heading))
      const angle = bench.heading + side * 0.56, dist = 3.25 + narrow * 1.2
      eye.lerp(new Vector3(bench.x + Math.sin(angle) * dist, ground + 1.39, bench.z + Math.cos(angle) * dist), t)
      at.lerp(new Vector3(bench.x, ground + 0.79, bench.z), smooth(0, 0.8, progress))
      return { eye, at, fov: lerp(fov, 36 + narrow * 10, t), roll: 0, dx: 0, dy: 0 }
    }
    return { eye, at, fov, roll: follow.roll, dx: 0, dy: narrow * this.height * 0.03 }
  }

  /** The small sun in the corner. */
  private meter() {
    const { skate } = this, sun = byId('glow'), level = this.golden ? 1 : skate.glow
    sun.style.setProperty('--glow', level.toFixed(3)); sun.classList.toggle('golden', this.golden || skate.golden)
  }

  /** Skips ahead, for development and pictures: ?at=pond, or ?at=4,30 for a lane and how far along it. */
  private jump(to: string) {
    const [lane, s] = SCENES[this.choice.park]?.[to] ?? to.split(',').map(Number)
    if (this.skate.park.lanes[lane ?? -1]) this.skate = new Skate(this.skate.park, this.skate.light, { lane: lane!, s: s || 14 })
    this.settle(); this.setOff(); this.learnt = new Set(['push', 'carve', 'crouch', 'hop']); this.hint()
    this.moving = 1; this.skate.speed = CRUISE; this.doing.still = 0; this.doing.striding = 1; this.yaw = this.skate.where().heading
  }

  dispose() {
    this.controller.abort(); this.renderer.setAnimationLoop(null); this.orbit?.dispose()
    this.input.dispose(); this.sound?.dispose(); void this.lock?.release(); this.stats?.remove(); this.view?.dispose(); this.skater.dispose(); this.renderer.dispose()
  }
}

async function share(blob: Blob) {
  const file = new File([blob], 'roll.png', { type: blob.type })
  // On an iPhone or iPad only the share sheet can save to Photos.
  if ('standalone' in navigator && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }) } catch (error) { if ((error as Error).name === 'AbortError') return }
  }
  const url = URL.createObjectURL(file)
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
