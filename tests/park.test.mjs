import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [{ PARKS, PARK_IDS }, { Park, WIDTH }, { Light, lightAt, SEASON_IDS }, { lay }] } = await modules(['sim/Parks', 'sim/Park', 'sim/Shade', 'game/ParkView'])
after(() => server.close())
const parks = Object.fromEntries(PARK_IDS.map(id => [id, new Park(PARKS[id])]))

for (const id of PARK_IDS) {
  const park = parks[id]
  test(`${id}: paths are smooth, apart, and clear of trees`, () => {
    const paths = park.lanes.filter(l => l.path >= 0 && l.id % 2 === 0)
    for (const lane of park.lanes) {
      const p = lane.points
      for (let i = 12; i < p.length - 12; i += 2) {
        const a = Math.atan2(p[i] - p[i - 12], p[i + 1] - p[i - 11]), b = Math.atan2(p[i + 12] - p[i], p[i + 13] - p[i + 1]), turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
        assert(3 / Math.max(turn, 1e-6) > 11.5, `path ${lane.path} bends at ${(3 / turn).toFixed(1)} m near ${p[i].toFixed(0)}, ${p[i + 1].toFixed(0)}`)
      }
      assert.equal(lane.next.length, lane.path < 0 ? 1 : 2)
      // Every lane starts exactly where the last one ended, pointing the same way.
      for (const next of lane.next) {
        const end = park.at(lane, lane.length), start = park.at(next, 0), turn = end.heading - start.heading
        assert(Math.hypot(end.x - start.x, end.z - start.z) < 1e-6)
        assert(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.06, `a kink of ${turn} after lane ${lane.id}`)
      }
    }
    for (const a of paths) for (const b of paths) if (a.path < b.path) for (let i = 0; i < a.points.length; i += 4) for (let j = 0; j < b.points.length; j += 4)
      assert(Math.hypot(a.points[i] - b.points[j], a.points[i + 1] - b.points[j + 1]) > WIDTH, `paths ${a.path} and ${b.path} meet`)
    for (const t of park.trees) assert(park.clear(t.x, t.z) > WIDTH / 2 + 1.3)
    // Water never covers a path, except under a bridge.
    if (!park.data.river) for (const { points: p } of paths) for (let i = 0; i < p.length; i += 2) assert(park.shore(p[i], p[i + 1]) > WIDTH / 2 + 0.5)
  })
  test(`${id}: every path leads to every other, both ways`, () => {
    for (const from of park.lanes) {
      const seen = new Set([from]), list = [from]
      while (list.length) for (const n of list.pop().next) if (!seen.has(n)) { seen.add(n); list.push(n) }
      assert.equal(new Set([...seen].filter(l => l.path >= 0)).size, park.paths * 2)
    }
  })
}
test('puddles and frost lie on top of the path, even on a hill', () => {
  for (const park of Object.values(parks)) for (const spot of park.spots) for (const r of [1.05, 1.75]) {
    const e = lay(park, spot, r).elements
    // The outline of a patch is uneven, and reaches 1.18 at its widest.
    for (let t = 0; t < 6.28; t += 0.2) for (const k of [0.6, 1.18]) {
      const u = Math.cos(t) * k, v = Math.sin(t) * k, x = e[0] * u + e[8] * v + e[12], y = e[1] * u + e[9] * v + e[13], z = e[2] * u + e[10] * v + e[14], over = y - park.height(x, z)
      assert(over > 0 && over < 0.045, `${over.toFixed(3)} m over the path near ${x.toFixed(0)}, ${z.toFixed(0)}`)
    }
  }
})
test('the light map matches the shadows of the trees', () => {
  const park = parks.bandstand
  for (const season of SEASON_IDS) {
    const light = new Light(park, season)
    let map = 0, real = 0, agree = 0, n = 0
    for (const { points: p, path } of park.lanes) if (path >= 0) for (let i = 0; i < p.length; i += 6) { const a = light.at(p[i], p[i + 1]), b = lightAt(park, season, p[i], p[i + 1]); map += a; real += b; agree += Math.abs(a - b) < 0.5; n++ }
    assert(Math.abs(map - real) / n < 0.12, `${season}: ${map / n} against ${real / n}`)
    assert(agree / n > 0.85, `${season}: only ${agree / n} agree`)
  }
})
