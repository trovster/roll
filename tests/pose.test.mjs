import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { modules } from './harness.mjs'

const { server, result: [{ Kit }, { BODY_IDS, figure, joints }, { Pose, STILL }, { SKATES, SKATE_IDS }] } = await modules(['skater/Kit', 'skater/Body', 'skater/Pose', 'skater/Skates'])
await server.close()

const wave = (t, every, low = 0, high = 1) => low + (high - low) * (0.5 - 0.5 * Math.cos(t / every * Math.PI * 2))
/** Every movement, alone and running into one another. */
const MOVES = {
  striding: t => ({ speed: wave(t, 7, 3, 7.5), stride: t * 0.5, striding: 1, pushed: t % 3 }),
  coasting: () => ({ speed: 5 }),
  carving: t => ({ speed: 6, lean: wave(t, 3, -1.1, 1.1), striding: wave(t, 5), stride: t * 0.5, look: wave(t, 4, -1, 1) }),
  crouching: t => ({ speed: 6, crouch: wave(t, 3), lean: wave(t, 5, -1, 1), stride: t * 0.5, striding: wave(t, 4) }),
  braking: t => ({ speed: wave(t, 5, 0, 7), brake: wave(t, 3), crouch: wave(t, 7), lean: wave(t, 5, -1, 1), stride: t * 0.5, striding: wave(t, 4) }),
  landing: t => ({ speed: 6, landed: t % 1, lean: wave(t, 5, -1, 1), stride: t * 0.5, striding: wave(t, 4) }),
  standing: t => ({ still: 1, lace: (t / 4) % 1 }),
  setting: t => ({ still: wave(t, 4), speed: wave(t, 4, 0, 5), stride: t * 0.45, striding: wave(t, 4) }),
}
for (const kind of SKATE_IDS) for (const body of BODY_IDS) test(`${body} on ${kind}: the wheels stay on the ground and the joints bend the right way`, () => {
  const kit = new Kit(); joints(kit, body)
  // The kit wants something to skin.
  kit.ball('plain', 'Pelvis', 1, [0, 1, 0], [0.1, 0.1, 0.1])
  const { bones } = kit.build(), pose = new Pose(bones, kind), p = new Vector3(), { wheels, radius } = SKATES[kind]
  const at = (name, x = 0, y = 0, z = 0) => p.set(x, y, z).applyMatrix4(bones[name].matrixWorld).clone()
  let worst = 0, where = ''
  // Places on a tie, and the shirt behind each, held by the joints that move them.
  const { torso, tie } = figure(body), rest = {}
  bones.Root.updateMatrixWorld(true)
  for (const name of ['Pelvis', 'Spine', 'Chest', 'Tie', 'Tie2', 'Tie3']) rest[name] = bones[name].getWorldPosition(new Vector3())
  const held = (name, point) => new Vector3(...point).sub(rest[name]).applyMatrix4(bones[name].matrixWorld)
  const shirt = y => { const point = torso(0, y, 0.005), [a, b, t] = tie.torso(...point); return held(a, point).lerp(held(b, point), t) }
  for (const [name, move] of Object.entries(MOVES)) for (let t = 0; t < 12; t += 1 / 60) {
    pose.update({ ...STILL, still: 0, time: t, ...move(t) }, 1 / 60)
    bones.Root.updateMatrixWorld(true)
    // The lowest point of any wheel.
    const low = Math.min(...['L', 'R'].flatMap((s, i) => wheels.map(w => p.set(...w).applyMatrix4(pose.wheels[i]).applyMatrix4(bones['Foot_' + s].matrixWorld).y - radius))), off = Math.abs(low)
    if (off > worst) { worst = off; where = `${name} at ${t.toFixed(2)}` }
    for (const s of ['L', 'R']) {
      const hip = at('Thigh_' + s), knee = at('Shin_' + s), foot = at('Foot_' + s), toe = at('Foot_' + s, 0, 0, 1).sub(foot)
      const line = foot.clone().sub(hip).normalize(), bend = knee.sub(hip); bend.addScaledVector(line, -bend.dot(line))
      assert(bend.dot(toe) > -0.004, `${name}: the ${s} knee bends backwards at ${t}`)
      const arm = at('Arm_' + s), elbow = at('Elbow_' + s), hand = at('Hand_' + s)
      const upper = elbow.clone().sub(arm).normalize(), lower = hand.sub(elbow).normalize(), front = at('Arm_' + s, 0, 0, 1).sub(arm)
      assert(lower.sub(upper.clone().multiplyScalar(lower.dot(upper))).dot(front) > -0.01, `${name}: the ${s} elbow bends backwards at ${t}`)
      assert(Number.isFinite(hand.x + knee.x))
    }
    const front = at('Chest', 0, 0, 1).sub(at('Chest'))
    for (const [name, y] of [['Tie', 1.4], ['Tie2', 1.29], ['Tie3', 1.19], ['Tie3', 1.12]]) assert(held(name, torso(0, y, 0.013)).sub(shirt(y)).dot(front) > 0.002, `the tie goes through the shirt at ${y} m, ${t} s`)
  }
  assert(worst < 0.005, `the lowest wheel is ${(worst * 1000).toFixed(1)} mm from the ground: ${where}`)
})
