import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modules } from './harness.mjs'

/** An hour in every season with no hands. Each park has its own file, so that they run side by side. */
export async function glow(id) {
  const { server, result: [{ PARKS }, { Park }, { Light, SEASON_IDS }, { Skate, SIDE, STEP }] } = await modules(['sim/Parks', 'sim/Park', 'sim/Shade', 'sim/Skate'])
  await server.close()
  const park = new Park(PARKS[id]), REST = { carve: 0, crouch: false }
  for (const season of SEASON_IDS) test(`${id} in ${season}: the glow comes and goes with no hands`, () => {
    const light = new Light(park, season), skate = new Skate(park, light), seen = new Set()
    let golden = 0, first, bumps = 0
    for (let i = 0; i < 3600 / STEP; i++) {
      skate.step(REST)
      if (skate.golden) { golden++; first ??= skate.time }
      bumps += skate.happened.filter(h => h.kind === 'bump').length; skate.happened.length = 0
      seen.add(skate.lane.path)
      assert(Math.abs(skate.across) <= SIDE + 0.11 && Number.isFinite(skate.s + skate.speed + skate.glow))
      if (skate.time > 5) assert(skate.speed > 3 && skate.speed < 8, `speed ${skate.speed}`)
    }
    const share = golden * STEP / 3600
    console.log(`  ${id} ${season}: fills in ${(1 / light.fill).toFixed(0)} s, cools in ${(1 / light.cool).toFixed(0)} s, golden ${(share * 100).toFixed(0)}%, first after ${first?.toFixed(0)} s, ${(skate.distance / 3600).toFixed(1)} m/s, ${bumps} bumps`)
    assert(share > 0.25 && share < 0.8, `golden ${share}`)
    assert(first < 120, `first golden after ${first}`)
    assert.equal(seen.size, park.paths + 1)
    assert.equal(bumps, 0)
  })
}
