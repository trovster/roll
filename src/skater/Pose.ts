import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Bone } from 'three'
import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { HIP, TALL } from './Body.ts'
import { SKATES } from './Skates.ts'
import type { SkateId } from './Skates.ts'

const { PI, abs, acos, cos, exp, max, min, sin, sqrt } = Math, TAU = PI * 2, D = PI / 180

/** What the skater is doing. Everything can happen at once: a stride that turns into a lean that turns into a hop. */
export interface Doing {
  time: number
  /** Metres per second. */
  speed: number
  /** Counts strides, and how much of the movement is striding rather than coasting. */
  stride: number
  striding: number
  /** -1 left to 1 right. */
  lean: number
  crouch: number
  /** Slowing down: 0 to 1. */
  brake: number
  /** Height off the ground, metres per second upwards, and turns made in the air. */
  air: number
  rise: number
  spin: number
  /** Seconds since a push and a landing. */
  pushed: number
  landed: number
  /** Which way they're looking: -1 left to 1 right. */
  look: number
  /** How much they're standing about rather than skating, and how far through lacing up: 0 to 1. */
  still: number
  lace: number
  /** Progress from the path to the bench and seat height relative to the wheels, in rig space. */
  rest?: { progress: number; seat: number }
}
export const STILL: Doing = { time: 0, speed: 0, stride: 0, striding: 0, lean: 0, crouch: 0, brake: 0, air: 0, rise: 0, spin: 0, pushed: 99, landed: 99, look: 0, still: 1, lace: 0 }

/** Angles in degrees, distances in metres. Feet are placed on the ground; the legs bend to reach them. */
interface Foot { /** Out to the side, up, and forward. */ out: number; up: number; on: number; /** Toes out, over on the inside edge, toes down. */ turn: number; edge: number; tip: number }
interface Arm { /** Forward, out to the side, and bent at the elbow. */ swing: number; out: number; bend: number; /** The forearm across the body. */ across: number }
interface Frame {
  /** The hips: sideways, height above the ground, forward. */
  x: number; y: number; z: number
  /** Leaning forward, turned and tipped, for the hips and then the chest on top of them. */
  hipPitch: number; hipTurn: number; hipTip: number; pitch: number; turn: number; tip: number
  /** The head, measured from looking straight ahead rather than from the chest. */
  headPitch: number; headTurn: number; headTip: number
  L: Foot; R: Foot; l: Arm; r: Arm
}
const foot = (out: number, up: number, on: number, turn = 0, edge = 0, tip = 0): Foot => ({ out, up, on, turn, edge, tip })
const arm = (swing: number, out: number, bend: number, across = 0): Arm => ({ swing, out, bend, across })
const FEET = ['out', 'up', 'on', 'turn', 'edge', 'tip'] as const, ARMS = ['swing', 'out', 'bend', 'across'] as const
const TRUNK = ['x', 'y', 'z', 'hipPitch', 'hipTurn', 'hipTip', 'pitch', 'turn', 'tip', 'headPitch', 'headTurn', 'headTip'] as const
/** Moves a towards b. */
function blend(a: Frame, b: Frame, t: number) {
  if (t <= 0) return a
  for (const k of TRUNK) a[k] = lerp(a[k], b[k], t)
  for (const s of ['L', 'R'] as const) for (const k of FEET) a[s][k] = lerp(a[s][k], b[s][k], t)
  for (const s of ['l', 'r'] as const) for (const k of ARMS) a[s][k] = lerp(a[s][k], b[s][k], t)
  return a
}

/** One leg's part in a stride: where it is in the cycle, then out, up, on, turn, edge, tip. */
const STRIDE = [
  [0, 0.045, 0, 0.1, 1, 0, 0], [0.16, 0.04, 0, 0.075, 1, 0, 0], [0.34, 0.07, 0, 0.03, 5, 3, 0], [0.47, 0.17, 0, -0.03, 14, 9, 0], [0.57, 0.335, 0, -0.13, 23, 15, 0],
  [0.635, 0.425, 0.012, -0.225, 26, 16, 7], [0.71, 0.39, 0.085, -0.34, 20, 8, 20], [0.8, 0.25, 0.125, -0.345, 9, 1, 24], [0.89, 0.11, 0.09, -0.17, 3, 0, 12], [0.955, 0.06, 0.03, 0.045, 1, 0, 2],
] as const
/** Reads the table smoothly, round and round. */
function step(p: number): Foot {
  p -= Math.floor(p)
  const n = STRIDE.length
  let i = n - 1
  while (i > 0 && STRIDE[i]![0] > p) i--
  const at = (k: number) => { const q = STRIDE[((k % n) + n) % n]!, turn = Math.floor(k / n); return { t: q[0] + turn, v: q } }
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), h = c.t - b.t, u = (p - b.t) / h
  const [out, up, on, turn, edge, tip] = [1, 2, 3, 4, 5, 6].map(k => {
    const m0 = (c.v[k]! - a.v[k]!) / (c.t - a.t) * h, m1 = (d.v[k]! - b.v[k]!) / (d.t - b.t) * h
    return (2 * u ** 3 - 3 * u * u + 1) * b.v[k]! + (u ** 3 - 2 * u * u + u) * m0 + (3 * u * u - 2 * u ** 3) * c.v[k]! + (u ** 3 - u * u) * m1
  }) as [number, number, number, number, number, number]
  return foot(out, max(0, up), on, turn, edge, tip)
}

function striding(d: Doing): Frame {
  const p = d.stride, a = (p - 0.21) * TAU, sway = cos(a), beat = cos(a * 2), hard = smooth(1.1, 0, d.pushed) * smooth(7.3, 5.8, d.speed) // Flat out, there's no more to give.
  const L = step(p), R = step(p + 0.5), big = 1 + 0.12 * hard
  for (const f of [L, R]) { f.out *= big; f.on *= big }
  // The left leg takes the weight when sway is 1, and the right arm comes forward as the left leg pushes.
  const swing = sin(a + 0.35)
  return {
    x: 0.072 * sway, y: 0.885 - 0.022 * beat - 0.03 * hard, z: -0.035, hipPitch: 13 + 4 * hard, hipTurn: 7 * swing, hipTip: -3.5 * sway, pitch: 15 + 6 * hard + 1.5 * beat, turn: -15 * swing, tip: 4.5 * sway,
    headPitch: 4, headTurn: -2 * swing, headTip: 1.5 * sway, L, R,
    l: arm(4 + 34 * swing, 17 + 7 * abs(swing), 46 + 20 * swing, 16 + 12 * swing), r: arm(4 - 34 * swing, 17 + 7 * abs(swing), 46 - 20 * swing, 16 - 12 * swing),
  }
}
function coasting(d: Doing): Frame {
  const s = sin(d.time * 0.9), t = sin(d.time * 1.7 + 1)
  return {
    x: 0.018 * s, y: 0.925 + 0.006 * t, z: -0.02, hipPitch: 9, hipTurn: 3 * s, hipTip: 1.4 * s, pitch: 8 + t, turn: -3 * s, tip: -1.6 * s, headPitch: 2, headTurn: 2 * s, headTip: 0,
    L: foot(0.075, 0, 0.09 + 0.012 * s, 2), R: foot(0.075, 0, -0.055 - 0.012 * s, 2), l: arm(5 + 3 * s, 19 + 2 * t, 34 + 3 * s, 12), r: arm(7 - 3 * s, 19 - 2 * t, 34 - 3 * s, 12),
  }
}
const crouching = (d: Doing): Frame => {
  const s = sin(d.time * 1.3)
  return {
    x: 0, y: 0.6 + 0.007 * s, z: -0.15, hipPitch: 36, hipTurn: 0, hipTip: 0, pitch: 26 + s, turn: 0, tip: 0, headPitch: 8, headTurn: 0, headTip: 0,
    L: foot(0.115, 0, 0.07, 3), R: foot(0.115, 0, -0.02, 3), l: arm(27 + s, 13, 52, 20), r: arm(27 - s, 13, 52, 20),
  }
}
/** Toes in and weight back, to slow down. */
const braking = (d: Doing): Frame => ({
  x: 0, y: 0.855, z: -0.1, hipPitch: 15, hipTurn: 0, hipTip: 0, pitch: 9 + sin(d.time * 1.7), turn: 0, tip: 0, headPitch: 3, headTurn: 0, headTip: 0,
  L: foot(0.2, 0, 0.07, -15, 8), R: foot(0.2, 0, 0, -15, 8), l: arm(26, 27, 36, 8), r: arm(26, 27, 36, 8),
})
/** Knees up, arms out. */
const flying = (d: Doing): Frame => {
  const up = clamp(d.rise / 3, -1, 1), tuck = d.spin > 0 ? 1 : 0
  return {
    x: 0, y: 0.89 + 0.05 * up, z: -0.03, hipPitch: 11, hipTurn: 0, hipTip: 0, pitch: 11, turn: 0, tip: 0, headPitch: 6, headTurn: 0, headTip: 0,
    L: foot(0.1 - 0.03 * tuck, 0.11 - 0.05 * up, 0.08, 4, 0, 5), R: foot(0.1 - 0.03 * tuck, 0.11 - 0.05 * up, -0.08, 4, 0, 11), l: arm(14 + 24 * tuck, 58 - 34 * tuck, 34 + 60 * tuck, 14 + 40 * tuck), r: arm(14 + 24 * tuck, 58 - 34 * tuck, 34 + 60 * tuck, 14 + 40 * tuck),
  }
}
/** Standing by the bench, shifting from foot to foot. */
function standing(d: Doing): Frame {
  const s = sin(d.time * 0.75), t = sin(d.time * 1.9), roll = 0.035 * sin(d.time * 0.75 + 0.8)
  return {
    x: 0.03 * s, y: 0.965 + 0.003 * t, z: 0, hipPitch: 2, hipTurn: 5 * s, hipTip: 2.4 * s, pitch: 3 + 0.7 * t, turn: -4 * s, tip: -3 * s, headPitch: 0, headTurn: 4 * s, headTip: -2.5 * s,
    L: foot(0.095, 0, 0.055 + roll, 9), R: foot(0.095, 0, -0.03 - roll, 13), l: arm(2 + 2 * s, 13 + t, 24, 14), r: arm(-2 - 3 * s, 14 - t, 30, 16),
  }
}
/** Plant the wheels first, then send the hips back and settle the hands on the thighs. */
function sit(f: Frame, time: number, progress: number, height: number) {
  const down = smooth(0.59, 1, progress), shift = sin(PI * down), breath = sin(1.65 * time)
  const turn = sin(0.53 * time) * 11 + sin(0.25 * time) * 8
  const reach = 24 * shift, arms = (s: number) => arm(16 + reach + s * 2, 5 + 15 * shift, 50 - s * 3, 15)
  blend(f, {
    x: 0, y: lerp(0.91, height, down), z: -0.032 - 0.444 * down,
    hipPitch: 8 + 17 * shift - 6 * down, hipTurn: 0, hipTip: 0, pitch: 8 + 10 * shift + breath, turn: turn * 0.12, tip: 0,
    headPitch: 3 + 11 * shift + breath, headTurn: turn, headTip: 2 * sin(time * 0.68),
    L: foot(0.155, 0, 0.054, 10), R: foot(0.14, 0, -0.035, 7),
    l: arms(1), r: arms(-1),
  }, smooth(0, 0.58, progress))
}
/** Down to the left boot, a tug on the laces, and up again. */
const lacing = (d: Doing): Frame => {
  const tug = 6 * sin(clamp((d.lace - 0.3) / 0.45, 0, 1) * TAU * 2)
  return {
    x: 0.03, y: 0.58, z: -0.19, hipPitch: 52, hipTurn: -6, hipTip: 0, pitch: 50 + tug * 0.3, turn: -6, tip: -4, headPitch: 48, headTurn: 6, headTip: 0,
    L: foot(0.09, 0, 0.17, 4), R: foot(0.13, 0, -0.17, 10), l: arm(43 + tug, 4 + tug, 34 - tug, 14), r: arm(50 + tug, -12 + tug, 34 - tug, 34),
  }
}

/** A weight on a spring, for hair and ties. */
class Sway {
  at = 0
  private speed = 0
  step(to: number, dt: number, stiff = 60, damp = 7) { this.speed += ((to - this.at) * stiff - this.speed * damp) * dt; this.at += this.speed * dt }
}
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1)
const a = new Vector3(), b = new Vector3(), c = new Vector3(), hip = new Vector3(), ankle = new Vector3(), knee = new Vector3(), pole = new Vector3(), way = new Vector3(), m = new Matrix4(), q = new Quaternion(), sole = new Quaternion()
const spun = (out: Quaternion, pitch: number, turn: number, tip: number) => out.setFromAxisAngle(Y, turn * D).multiply(q.setFromAxisAngle(X, pitch * D)).multiply(q.setFromAxisAngle(Z, tip * D))
/** A joint hanging from `from` to `to`, with its front facing `front`. */
const hang = (out: Quaternion, from: Vector3, to: Vector3, front: Vector3) => { b.copy(from).sub(to).normalize(); c.copy(front).addScaledVector(b, -front.dot(b)).normalize(); a.crossVectors(b, c); return out.setFromRotationMatrix(m.makeBasis(a, b, c)) }

const THIGH = TALL.hip - TALL.knee, SHIN = TALL.knee - TALL.ankle, LEG = THIGH + SHIN - 0.004

/** Moves the skater's joints. The wheels stay on the ground because that is where the feet are put. */
export class Pose {
  /** From where the wheels are measured to each foot's joint. Quads have trucks, so their wheels stay flat while the boot leans. */
  readonly wheels = [new Matrix4().makeTranslation(0, -TALL.ankle, 0), new Matrix4().makeTranslation(0, -TALL.ankle, 0)] as const
  private bones: Record<string, Bone>
  private lift: number
  private flat: boolean
  /** How far the front and back wheels are from the middle of the foot. */
  private toe: number
  private heel: number
  private hair = { back: new Sway(), side: new Sway() }
  private tie = { up: new Sway(), side: new Sway(), turns: [new Quaternion(), new Quaternion(), new Quaternion()] }
  private world: Record<string, Quaternion> = {}
  private blink = 0
  private last?: { lean: number; height: number }

  constructor(bones: Record<string, Bone>, skates: SkateId) {
    this.bones = bones; this.lift = SKATES[skates].lift + TALL.ankle; this.flat = skates === 'quad'
    this.toe = SKATES[skates].wheels.at(-1)![2]; this.heel = SKATES[skates].wheels[0]![2]
  }

  private turn(name: string, parent: string | null, to: Quaternion) {
    const kept = this.world[name] ??= new Quaternion(), bone = this.bones[name]!
    kept.copy(to)
    if (parent) bone.quaternion.copy(this.world[parent]!).invert().multiply(to); else bone.quaternion.copy(to)
  }

  update(d: Doing, dt: number) {
    const f = coasting(d)
    const flight = smooth(0, 0.07, d.air), soft = exp(-d.landed * 7) * (1 - flight), lean = clamp(d.lean, -1.15, 1.15), tilt = lean * 21 * smooth(0, 4, d.speed)
    blend(f, striding(d), d.striding * (1 - smooth(0.35, 0.9, abs(lean)) * 0.75))
    blend(f, standing(d), d.still)
    blend(f, braking(d), d.brake * smooth(0, 1.2, d.speed))
    blend(f, crouching(d), d.crouch)
    blend(f, flying(d), flight)
    const down = smooth(0, 0.24, d.lace) * smooth(1, 0.8, d.lace)
    blend(f, lacing(d), down)
    f.y -= soft * 0.13; f.pitch += soft * 12

    // Carving: the hips move over to the inside, the knees bend, and the inside foot leads.
    const t = tilt * D
    f.y = f.y * cos(t) - 0.055 * abs(lean) * (1 - d.crouch); f.x -= sin(t) * (f.y + 0.05)
    f.hipTip += tilt * 0.72; f.tip -= tilt * 0.28; f.headTip -= tilt * 0.5; f.hipTurn -= lean * 9; f.turn -= lean * 11; f.headTurn -= lean * 12
    // Half of the weight shift goes into the ground, so the skates stay under the lean.
    for (const [side, k] of [[f.L, 1], [f.R, -1]] as const) { side.on += k * lean * -0.075; side.edge += k * tilt * 0.92; side.out += 0.022 * abs(lean) }
    f.l.out += max(0, lean) * 22 + max(0, -lean) * 6; f.r.out += max(0, -lean) * 22 + max(0, lean) * 6
    f.headTurn -= d.look * 34; f.turn -= d.look * 5
    if (d.rest) {
      // The standing frame accounts for sole thickness. A seat fixes hip height independently of the skates.
      const seat = d.rest.seat + 0.1 - (this.lift - TALL.ankle - 0.1)
      sit(f, d.time, d.rest.progress, seat)
    }

    this.trunk(f)
    this.leg(f, f.L, 1); this.leg(f, f.R, -1)
    this.arm(f.l, 1); this.arm(f.r, -1)
    this.face(d, dt)
    this.trail(d, lean, f, dt)
    this.bones.Root!.rotation.y = -d.spin * TAU
  }

  private trunk(f: Frame) {
    const Q = new Quaternion(), pelvis = this.bones.Pelvis!
    this.world.Root = new Quaternion()
    this.turn('Pelvis', 'Root', spun(Q, f.hipPitch, f.hipTurn, f.hipTip))
    // Lower the hips if either foot would otherwise be out of reach.
    let y = f.y + this.lift - TALL.ankle - 0.1 + TALL.pelvis - TALL.hip
    for (const [side, k] of [[f.L, 1], [f.R, -1]] as const) {
      hip.set(k * HIP, TALL.hip - TALL.pelvis, 0).applyQuaternion(this.world.Pelvis!)
      this.ankle(side, k)
      const dx = ankle.x - f.x - hip.x, dz = ankle.z - f.z - hip.z
      y = min(y, ankle.y + sqrt(max(0.01, (LEG - 0.004) ** 2 - dx * dx - dz * dz)) - hip.y)
    }
    pelvis.position.set(f.x, y, f.z)
    this.turn('Spine', 'Pelvis', spun(Q, f.hipPitch + f.pitch * 0.55, f.hipTurn + f.turn * 0.5, f.hipTip + f.tip * 0.5))
    this.turn('Chest', 'Spine', spun(Q, f.hipPitch + f.pitch, f.hipTurn + f.turn, f.hipTip + f.tip))
    this.turn('Neck', 'Chest', spun(Q, lerp(f.hipPitch + f.pitch, f.headPitch, 0.5), lerp(f.hipTurn + f.turn, f.headTurn, 0.5), lerp(f.hipTip + f.tip, f.headTip, 0.5)))
    this.turn('Head', 'Neck', spun(Q, f.headPitch, f.headTurn, f.headTip))
  }

  /** Where the ankle has to be, and how the foot is turned. The skate tips about the line where its wheels touch the ground. */
  private ankle(foot: Foot, k: 1 | -1) {
    spun(sole, foot.tip, k * foot.turn, k * foot.edge)
    ankle.set(0, this.lift, 0).applyQuaternion(sole); ankle.x += k * foot.out; ankle.z += foot.on
    // On its toes, a skate stands on its front wheel rather than going through the ground.
    ankle.y += max(foot.up, (foot.tip > 0 ? this.toe : this.heel) * sin(foot.tip * D))
  }
  private leg(f: Frame, foot: Foot, k: 1 | -1) {
    const s = k > 0 ? '_L' : '_R', pelvis = this.bones.Pelvis!, Q = new Quaternion()
    hip.set(k * HIP, TALL.hip - TALL.pelvis, 0).applyQuaternion(this.world.Pelvis!).add(pelvis.position)
    this.ankle(foot, k)
    if (this.flat) this.wheels[k > 0 ? 0 : 1].makeRotationZ(-k * foot.edge * D).multiply(m.makeTranslation(0, this.lift - TALL.ankle, 0)).premultiply(m.makeTranslation(0, -this.lift, 0))
    way.copy(ankle).sub(hip)
    const far = clamp(way.length(), 0.26, LEG)
    way.normalize()
    // Knees point the way the toes and hips do, and a little outwards.
    pole.set(k * 0.1, 0, 1).applyAxisAngle(Y, (k * foot.turn * 0.6 + f.hipTurn * 0.4) * D)
    pole.addScaledVector(way, -pole.dot(way)).normalize()
    const bend = acos(clamp((THIGH * THIGH + far * far - SHIN * SHIN) / (2 * THIGH * far), -1, 1))
    knee.copy(hip).addScaledVector(way, cos(bend) * THIGH).addScaledVector(pole, sin(bend) * THIGH)
    ankle.copy(hip).addScaledVector(way, far)
    this.turn('Thigh' + s, 'Pelvis', hang(Q, hip, knee, pole))
    this.turn('Shin' + s, 'Thigh' + s, hang(Q, knee, ankle, pole))
    this.turn('Foot' + s, 'Shin' + s, sole)
  }

  private arm(p: Arm, k: 1 | -1) {
    const s = k > 0 ? '_L' : '_R', chest = this.world.Chest!, U = new Quaternion(), L = new Quaternion()
    // Arms hang from the shoulders, half following the chest and half following gravity.
    U.copy(chest).slerp(new Quaternion().setFromAxisAngle(Y, 0), 0.5)
    U.multiply(q.setFromAxisAngle(Z, k * p.out * D)).multiply(q.setFromAxisAngle(X, -p.swing * D))
    L.copy(U).multiply(q.setFromAxisAngle(Y, -k * p.across * D)).multiply(q.setFromAxisAngle(X, -max(4, p.bend) * D))
    this.turn('Arm' + s, 'Chest', U); this.turn('Elbow' + s, 'Arm' + s, L)
    this.turn('Hand' + s, 'Elbow' + s, L.multiply(q.setFromAxisAngle(X, -7 * D)))
  }

  private face(d: Doing, dt: number) {
    this.blink = this.blink <= 0 ? 2.2 + 3.2 * abs(sin(d.time * 7.3)) : this.blink - dt
    this.bones.Eyes!.scale.y = lerp(0.025, 1, smooth(0.018, 0.107, abs(this.blink - 0.105)))
  }

  private trail(d: Doing, lean: number, f: Frame, dt: number) {
    const height = f.y + d.air, sideways = this.last ? (lean - this.last.lean) / max(dt, 1e-3) : 0, bob = this.last ? (height - this.last.height) / max(dt, 1e-3) : 0
    this.last = { lean, height }
    const wind = smooth(0, 8, d.speed), leaning = f.hipPitch + f.pitch
    for (let left = min(dt, 0.1); left > 0; left -= 1 / 120) {
      const h = min(left, 1 / 120)
      this.hair.back.step(clamp(f.headPitch * -0.9 + 22 * wind - bob * 20 + 3 * sin(d.time * 6.1) * wind, -30, 70), h)
      this.hair.side.step(clamp(-sideways * 5 - lean * 10 + 5 * sin(d.time * 3.7) * wind, -45, 45), h)
      this.tie.up.step(clamp(leaning * (0.45 - 0.2 * wind) - bob * 25, 4, 60), h, 40, 6)
      this.tie.side.step(clamp(lean * 14 + 24 * wind * sin(d.time * 0.6 + 1), -34, 34), h, 40, 6)
    }
    // Positive blows the ponytail out behind.
    this.bones.Hair!.quaternion.setFromAxisAngle(Z, this.hair.side.at * D).multiply(q.setFromAxisAngle(X, this.hair.back.at * D))
    // The wind runs down the tie in waves. It only ever lifts off the shirt, so it can't go through it.
    const { up, side, turns } = this.tie, gust = 0.12 + 0.88 * wind, beat = d.time * 9
    for (const [i, name] of ['Tie', 'Tie2', 'Tie3'].entries()) {
      const across = side.at * (0.6 + 0.35 * i) + gust * 8 * i * sin(beat * 0.7 - i), off = max(4, up.at) + abs(across) * 0.2 + gust * (7 + 15 * i) * (0.5 + 0.5 * sin(beat - i * 1.4))
      turns[i]!.setFromAxisAngle(Z, across * D).multiply(q.setFromAxisAngle(X, -off * D))
      this.bones[name]!.quaternion.copy(turns[i]!); if (i) this.bones[name]!.quaternion.premultiply(q.copy(turns[i - 1]!).invert())
    }
  }
}
