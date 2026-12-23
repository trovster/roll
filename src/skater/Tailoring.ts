import { lerp, smooth } from '../sim/Noise.ts'
import { skin } from './Body.ts'
import type { Figure } from './Body.ts'
import { cloth, TAU } from './Kit.ts'
import type { Kit, Shade, Surface, V3 } from './Kit.ts'

const { PI, sin, cos, abs, max } = Math
const sides = [1, -1] as const
type Ease = number | ((y: number, a: number) => number)

/** A trouser pattern. Each outside panel opens out from a circular leg to half
 * the waistband. The two inside edges meet on the same curved crotch seam. */
export function trousers(
  kit: Kit,
  f: Figure,
  slot: 'plain' | 'second' | 'main',
  shade: Shade,
  hem: number,
  waist: number,
  ease: Ease,
  belt: number,
  crease: number,
) {
  const count = 32,
    crotch = 0.818
  const panels = (s: 1 | -1): Surface => {
    const leg = f.leg(s)
    return (a, y, off = 0) => {
      const w = typeof ease === 'number' ? ease : ease(y, a)
      const fold =
        crease *
        (0.64 * sin(6 * a + y * 13) +
          0.4 * sin(9 * a - y * 27) +
          sin(85 * y + 2 * cos(3 * a + 11 * y)) * (0.32 + 0.68 * smooth(0.2, 0, abs(y - 0.47))))
      const p = leg(a, Math.min(y, 0.83), w + fold + off)
      // Allow for the sweep of the hip above the thigh.
      p[0] += s * 0.002 * smooth(0.72, 0.82, y) * max(0, s * sin(a))
      if (y <= 0.715) return p
      // The inside quarter turns into the bridge between the front and back.
      const angle = (((s * a + PI / 4) % TAU) + TAU) % TAU,
        edge = PI * 1.5
      const outer = angle <= edge
      const u = outer ? angle / edge : 1 - (angle - edge) / (TAU - edge)
      const height = outer ? lerp(crotch, 0.908, sin(PI * u) ** 0.65) : crotch
      const blend = smooth(0.715, height, y)
      const q = f.torso(outer ? s * u * PI : 0, max(0.893, y), belt + off)
      q[2] += 0.016 * smooth(0.89, 0.818, y) * max(0, -cos(PI * u))
      if (!outer) {
        q[0] = 0
        q[2] = lerp(q[2], f.torso(PI, max(0.893, y), belt + off)[2] + 0.016 * smooth(0.89, 0.818, y), u) - 0.004 * sin(TAU * u)
      }
      return [lerp(p[0], q[0], blend), y, lerp(p[2], q[2], blend)]
    }
  }
  for (const s of sides) {
    const on = panels(s),
      tie = f.tie.leg(s),
      n = max(5, Math.ceil((crotch - hem) / 0.014))
    kit.grid(
      slot,
      tie,
      shade,
      count,
      n + 1,
      (u, v) => {
        const a = s * (TAU * u - PI / 4),
          y = lerp(hem, crotch, max(0, v * (n + 1) - 1) / n)
        return on(a, y, v === 0 ? -0.007 : 0)
      },
      { round: true, flip: s < 0 },
    )
    kit.grid(slot, tie, shade, 24, 12, (u, v) => on(s * (u * 1.5 * PI - PI / 4), lerp(crotch, 0.92, v)), { flip: s < 0 })
  }
  kit.wear(slot, f.tie.torso, shade, f.torso, 0.92, waist, belt, { nu: 48, nv: 8, tuck: 0 })
  return panels
}

/** Bound armholes and a scooped neck. Each strap rolls over the shoulder from
 * the front to the back, including the piping along both edges. */
export function vest(kit: Kit, f: Figure, hem: number, off: number, sport = false) {
  const trim = sport ? 'second' : 'main'
  const base = 1.306,
    height = 1.451
  kit.wear('skin', f.tie.torso, 1, f.torso, base - 0.006, 1.496, 0, { nu: 48, nv: 16, tuck: 0 })
  kit.wear('main', f.tie.torso, cloth, f.torso, hem, base, off, { nu: 48, nv: 22, tuck: 0 })
  skin(kit, f, 'arm', 0.872, 1.454)
  for (const s of sides) {
    function panel(back: boolean, u: number, v: number) {
      const y = lerp(base, height, v)
      const inside = (back && sport ? 0.3 : 0.57) * smooth(back ? 0.58 : 0.27, 1, v) ** 0.3
      const outside = PI / 2 - (back && sport ? 0.73 : 0.57) * smooth(0.04, 0.92, v)
      const a = lerp(inside, outside, u)
      return f.torso(s * (back ? PI - a : a), y, off)
    }
    const shoulder = (u: number, t: number): V3 => {
      const a = panel(false, u, 1),
        b = panel(true, u, 1)
      const x = lerp(a[0], b[0], t),
        z = lerp(a[2], b[2], t)
      let low = height,
        high = 1.498
      // Invert the torso cross-section to find the height over this shoulder.
      for (let i = 0; i < 10; i++) {
        const y = (low + high) / 2,
          [rx, , oz] = f.torso(PI / 2, y, off),
          rz = f.torso(0, y, off)[2] - oz
        if (abs(x / rx) ** (2 / 0.9) + abs((z - oz) / rz) ** (2 / 0.9) > 1) high = y
        else low = y
      }
      return [x, low, z]
    }
    if (s === 1) {
      for (const back of [true, false]) kit.ball(trim, 'Chest', 0.78, panel(back, 0, back ? 9 / 16 : 0.25), [off, off, off], undefined, 10)
    }
    kit.grid('main', f.tie.torso, cloth, 12, 16, (u, v) => panel(false, u, v), { flip: s < 0 })
    kit.grid('main', f.tie.torso, cloth, 12, 16, (u, v) => panel(true, u, v), { flip: s > 0 })
    kit.grid('main', 'Chest', cloth, 12, 12, shoulder, { flip: s < 0 })
    for (const u of [0, 1]) {
      const part = (back: boolean) => Array.from({ length: 17 }, (_, i) => panel(back, u, i / 16))
      const edge = [
        ...part(false).slice(u ? 1 : 4),
        ...Array.from({ length: 11 }, (_, i) => shoulder(u, (i + 1) / 12)),
        ...part(true)
          .slice(u ? 1 : 9)
          .reverse(),
      ]
      kit.line(trim, f.tie.torso, 0.78, edge, sport ? 0.0065 : 0.004, { steps: 44 })
    }
  }
}

/** A crew neck with a doubled hem. Return the cloth surface for printed panels. */
export function tee(kit: Kit, f: Figure, loose = 1) {
  const street = loose > 1,
    hem = street ? 0.862 : 0.905,
    sleeve = street ? 1.215 : 1.262
  const on: Surface = (a, y, o = 0) => {
    const hang = smooth(1.29, 1.035, y)
    const folds = (0.0024 * sin(6 * a + 9 * y) + 0.0016 * cos(9 * a - 7 * y) + 0.0018 * sin(42 * y + 2 * sin(3 * a))) * hang
    const ease = 0.009 + loose * (0.004 + hang * (0.014 + 0.014 * smooth(0.93, 1.07, y))) + folds
    return f.torso(a, y, ease + o)
  }
  kit.wear('main', f.tie.torso, cloth, on, hem, 1.489, 0.0001, { nu: 48, nv: 40, tuck: 80 })
  kit.strip('main', f.tie.torso, 0.8, on, 0, TAU, hem, 0.009, 0.0015, 48)
  const neck = (a: number) => 1.475 - 0.008 * cos(a)
  kit.grid(
    'main',
    'Chest',
    0.69,
    48,
    7,
    (u, v) => {
      const a = u * TAU,
        y = lerp(neck(a), 1.492, v)
      return f.torso(a, y, lerp(street ? 0.019 : 0.015, -0.015, v * v) + 0.003 * sin(PI * v))
    },
    { round: true },
  )
  for (const s of sides) {
    const arm = f.arm(s),
      tie = f.tie.arm(s)
    const fabric: Surface = (a, y, o = 0) => arm(a, y, o + 0.009 + (0.008 + 0.006 * loose) * smooth(1.43, sleeve, y) + 0.002 * cos(a * 5 + 9 * y))
    kit.wear('main', tie, cloth, fabric, sleeve, 1.455, 0.001, { nu: 28, nv: 18, tuck: 12 })
    kit.strip('main', tie, 0.82, fabric, 0, TAU, sleeve, 0.008, 0.002, 28)
  }
  skin(kit, f, 'arm', 0.872, sleeve + 0.04)
  return on
}
