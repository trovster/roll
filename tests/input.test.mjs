import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [{ Gesture }] } = await modules(['game/Input'])
await server.close()

/** Plays points [ms, x, y] through a gesture and lets go after the last. Says what happened, and how it looked just before letting go. */
function play(points, up = points.at(-1)[0] + 5) {
  const acts = [], g = new Gesture(what => acts.push(what)), [[t0, x0, y0], ...rest] = points
  g.press(x0, y0, t0 / 1000)
  let deepest = 0, crouched = false
  const note = () => { if (Math.abs(g.carve) > Math.abs(deepest)) deepest = g.carve; crouched ||= g.crouch }
  for (const [t, x, y] of rest) { g.move(x, y, t / 1000); note() }
  g.wait(up / 1000); note()
  const before = { carve: g.carve, crouch: g.crouch, brake: g.brake }
  g.release(up / 1000)
  return { acts, before, deepest, crouched, g, up }
}
const line = (ms, dx, dy, steps = 12) => Array.from({ length: steps + 1 }, (_, i) => [ms * i / steps, 200 + dx * i / steps, 500 + dy * i / steps])

test('a tap pushes, even with a slightly shaky finger', () => {
  for (const [ms, dx, dy] of [[40, 0, 0], [110, 3, -4], [180, -6, 5], [300, 2, 3]]) { const r = play(line(ms, dx, dy)); assert.deepEqual(r.acts, ['push']); assert(!r.crouched && !r.deepest) }
})
test('a hold crouches until it ends, and never pushes', () => {
  const r = play([[0, 200, 500], [90, 202, 501]], 900)
  assert.deepEqual(r.acts, []); assert(r.before.crouch); assert(!r.g.crouch)
})
test('you can carve without standing up, and hop from there', () => {
  const g = play([[0, 200, 500], [400, 201, 500], [500, 240, 500], [600, 260, 500]]); assert(g.before.crouch && g.before.carve > 0.7); assert.deepEqual(g.acts, [])
  const h = play([[0, 200, 500], [400, 201, 500], [430, 201, 480], [460, 203, 455], [490, 204, 430]]); assert(h.crouched); assert.deepEqual(h.acts, ['hop'])
})
test('a drag carves as far as the thumb has gone, either way, and stops when it lets go', () => {
  assert.equal(play(line(600, 40, 5)).before.carve, 0.5); assert.equal(play(line(600, -200, 30)).before.carve, -1)
  const r = play(line(600, 60, 0)); assert.deepEqual(r.acts, []); assert.equal(r.g.carve, 0); assert(!r.crouched)
  // From a long way over, turning back is felt at once.
  const back = play([...line(500, 220, 0), [560, 380, 500], [620, 320, 500]]); assert(back.before.carve < -0.1)
})
test('a quick swipe is a short carve', () => {
  const r = play(line(120, -70, -8)); assert.deepEqual(r.acts, []); assert.equal(r.g.carve, -1)
  r.g.wait(r.up / 1000 + 0.3); assert.equal(r.g.carve, -1); r.g.wait(r.up / 1000 + 0.6); assert.equal(r.g.carve, 0)
})
test('a flick upwards hops once, straight or slanted', () => {
  for (const [ms, dx, dy] of [[90, 0, -90], [140, 45, -120], [110, -50, -80], [200, 10, -160]]) assert.deepEqual(play(line(ms, dx, dy)).acts, ['hop'], `${ms} ms, ${dx}, ${dy}`)
})
test('pulling down slows down until the thumb goes back up or lets go', () => {
  const r = play([...line(300, 6, 90), [900, 205, 590]]); assert.deepEqual(r.acts, []); assert(r.before.brake && !r.before.crouch); assert(!r.g.brake)
  assert(!play([...line(300, 6, 200), [500, 205, 630]]).before.brake); assert(!play(line(500, 110, 70)).before.brake)
})
test('slow, sideways or downward movements never hop', () => {
  for (const [ms, dx, dy] of [[900, 0, -120], [120, 90, -50], [120, 0, 120]]) assert.deepEqual(play(line(ms, dx, dy)).acts, [], `${ms} ms, ${dx}, ${dy}`)
})
