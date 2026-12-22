import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [{ PARKS }, { Park }, { Light }, { Skate, STEP, TOP, CRUISE }] } = await modules(['sim/Parks', 'sim/Park', 'sim/Shade', 'sim/Skate'])
await server.close()
const park = new Park(PARKS.bandstand), light = new Light(park, 'summer'), REST = { carve: 0, crouch: false, brake: false }
/** Skates for some seconds, calling `each` before every step. */
const roll = (skate, seconds, hands = REST, each) => { for (let i = 0; i < seconds / STEP; i++) { each?.(i); skate.step(hands) } }

test('pushing again and again tops out, and never crouches', () => {
  for (const every of [6, 15, 42]) {
    const skate = new Skate(park, light)
    roll(skate, 20, REST, i => { if (i % every === 0) skate.push(); assert(skate.speed <= TOP + 0.4 && skate.crouch === 0) })
    assert(skate.speed > TOP - 0.5, `${skate.speed} m/s`)
  }
})
test('slowing down stops them, and letting go sets them off again', () => {
  const skate = new Skate(park, light)
  roll(skate, 6); const fast = skate.speed
  roll(skate, 0.5, { ...REST, brake: true }); assert(skate.speed < fast - 1)
  roll(skate, 4, { ...REST, brake: true }); assert.equal(skate.speed, 0); assert(skate.crouch === 0)
  const { distance } = skate; roll(skate, 1, { ...REST, brake: true }); assert.equal(skate.distance, distance)
  roll(skate, 6); assert(skate.speed > CRUISE - 0.6)
})
