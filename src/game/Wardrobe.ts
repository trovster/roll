import { PARKS, PARK_IDS } from '../sim/Parks.ts'
import type { ParkId } from '../sim/Parks.ts'
import { SEASON_IDS } from '../sim/Shade.ts'
import type { Season } from '../sim/Shade.ts'
import { BODY_IDS, HELMETS, HELMET_IDS, OUTFITS, OUTFIT_IDS, SKATES, SKATE_IDS } from '../skater/Skater.ts'
import type { Look, OutfitId } from '../skater/Skater.ts'
import { TRAIL_IDS } from './Effects.ts'
import type { TrailId } from './Effects.ts'
import { SEASONS } from './Seasons.ts'

export interface Choice extends Look { trail: TrailId; season: Season; park: ParkId; /** The two colours of each outfit that isn't in its own. */ colours: Partial<Record<OutfitId, [string, string]>> }
export type Tab = 'skater' | 'skates' | 'helmet' | 'outfit' | 'season' | 'park'

const LOOK = 'roll:look', FAR = 'roll:distance'
type Tone = readonly [hex: string, name: string]
const SKIN: Tone[] = [['#fbdcc6', 'Porcelain'], ['#f3c39f', 'Peach'], ['#dea47c', 'Honey'], ['#c4845b', 'Caramel'], ['#9c6341', 'Chestnut'], ['#734632', 'Umber'], ['#4d3025', 'Ebony']]
const HAIR: Tone[] = [['#211b1d', 'Black'], ['#4a2d20', 'Dark brown'], ['#80502f', 'Brown'], ['#b9803f', 'Sandy'], ['#e9ca7d', 'Blond'], ['#b8452a', 'Red'], ['#a3a5ab', 'Grey'], ['#ee72ab', 'Pink']]
const PAINT: Tone[] = [['#fbf4e6', 'Cream'], ['#2b2f3d', 'Black'], ['#e2382f', 'Red'], ['#ff7a2f', 'Orange'], ['#ffc83d', 'Yellow'], ['#3fae62', 'Green'], ['#19c4b7', 'Turquoise'], ['#2f7fd0', 'Blue'], ['#8b4fd0', 'Purple'], ['#ff4f9a', 'Pink']]
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const apart = (a: string, b: string) => { const q = rgb(b); return rgb(a).reduce((s, v, i) => s + (v - q[i]!) ** 2, 0) }

/** One total opens everything: metres skated, where golden metres count twice. */
export const UNLOCKS = [
  { at: 2000, what: 'trail', id: 'petals', title: 'Petals for your wheels', where: 'Choose them under Skates.' },
  { at: 4000, what: 'park', id: 'riverside', title: 'A new park: Riverside', where: 'A long promenade, with bridges over the water.' },
  { at: 7000, what: 'outfit', id: 'disco', title: 'A new outfit: 70s disco', where: 'It’s waiting under Outfit.' },
  { at: 10000, what: 'trail', id: 'rainbow', title: 'A rainbow for your wheels', where: 'Choose it under Skates.' },
  { at: 14000, what: 'park', id: 'arboretum', title: 'A new park: The Arboretum', where: 'Hills, tall trees and a glasshouse.' },
  { at: 18000, what: 'outfit', id: 'raincoat', title: 'A new outfit: raincoat', where: 'Just in case. It’s under Outfit.' },
  { at: 23000, what: 'lights', id: 'on', title: 'Wheels that light up', where: 'Switch them on under Skates.' },
] as const
export const unlocked = (total: number) => UNLOCKS.filter(u => u.at <= total)

const some = <T>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)]!
const pick = <T>(from: readonly T[], value: unknown) => from.find(v => v === value)
const colour = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined

/** Anyone at all, in summer. */
function stranger(): Choice {
  const outfit = some(OUTFIT_IDS.filter(id => !UNLOCKS.some(u => u.id === id)))
  return { body: some(BODY_IDS), skates: some(SKATE_IDS), outfit, skin: some(SKIN)[0], hair: some(HAIR.slice(0, 6))[0], helmetStyle: 'urban', helmet: some(PAINT)[0], main: OUTFITS[outfit].main, second: OUTFITS[outfit].second, boots: some(PAINT.slice(0, 1).concat(PAINT.slice(2)))[0], wheels: some(PAINT.slice(2))[0], lights: false, trail: 'none', season: 'summer', park: 'bandstand', colours: {} }
}
export function readChoice(): Choice {
  const choice = stranger()
  try {
    // Anything missing or unknown keeps its random value.
    const kept = JSON.parse(localStorage.getItem(LOOK) ?? 'null') as Record<string, unknown> | null
    if (!kept) return choice
    const lists = { body: BODY_IDS, helmetStyle: HELMET_IDS, skates: SKATE_IDS, outfit: OUTFIT_IDS, trail: TRAIL_IDS, season: SEASON_IDS, park: PARK_IDS } as const
    for (const [k, list] of Object.entries(lists)) Object.assign(choice, { [k]: pick<string>(list, kept[k]) ?? choice[k as keyof Choice] })
    for (const k of ['skin', 'hair', 'helmet', 'boots', 'wheels'] as const) choice[k] = colour(kept[k]) ?? choice[k]
    for (const id of OUTFIT_IDS) { const pair = (kept.colours as Record<string, unknown[]> | undefined)?.[id], a = colour(pair?.[0]), b = colour(pair?.[1]); if (a && b) choice.colours[id] = [a, b] }
    choice.lights = kept.lights === true
  } catch { /* Storage may be disabled, or hold something else. */ }
  ;[choice.main, choice.second] = choice.colours[choice.outfit] ?? [OUTFITS[choice.outfit].main, OUTFITS[choice.outfit].second]
  return choice
}
export function saveChoice(choice: Choice) { try { localStorage.setItem(LOOK, JSON.stringify(choice)) } catch { /* Storage may be disabled. */ } }
export function readTotal() { try { const n = Number(localStorage.getItem(FAR)); return Number.isFinite(n) && n > 0 ? n : 0 } catch { return 0 } }
export function saveTotal(total: number) { try { localStorage.setItem(FAR, String(Math.round(total))) } catch { /* Storage may be disabled. */ } }

/** The panel of choices beside the skater. Every one shows at once. */
export class Wardrobe {
  tab: Tab = 'outfit'
  readonly choice: Choice
  private root: HTMLElement
  private changed: (what: 'look' | 'place' | 'tab') => void
  private open: ReturnType<typeof unlocked>

  constructor(root: HTMLElement, choice: Choice, total: number, changed: Wardrobe['changed']) {
    this.root = root; this.choice = choice; this.changed = changed; this.open = unlocked(total)
    this.fill()
    const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')]
    for (const tab of tabs) {
      tab.addEventListener('click', () => { this.show(tab.dataset.tab as Tab); this.changed('tab') })
      tab.addEventListener('keydown', e => {
        const shown = tabs.filter(t => !t.hidden), step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
        if (!step) return
        const next = shown[(shown.indexOf(tab) + step + shown.length) % shown.length]!
        next.focus(); next.click()
      })
    }
    this.show(this.tab)
  }
  /** Shows what's been opened since the last look. */
  refresh(total: number) { this.open = unlocked(total); this.fill(); this.show(this.tab) }
  show(tab: Tab) {
    this.tab = tab
    for (const t of this.root.querySelectorAll<HTMLButtonElement>('[role=tab]')) { const on = t.dataset.tab === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1 }
    for (const sheet of this.root.querySelectorAll<HTMLElement>('[role=tabpanel]')) sheet.hidden = sheet.id !== `sheet-${tab}`
  }
  private has(what: string, id: string) { return !UNLOCKS.some(u => u.what === what && u.id === id) || this.open.some(u => u.what === what && u.id === id) }

  private fill() {
    const { choice } = this, parks = PARK_IDS.filter(id => this.has('park', id)), trails = TRAIL_IDS.filter(id => this.has('trail', id))
    const set = (sheet: Tab, ...groups: (HTMLElement | undefined)[]) => this.root.querySelector(`#sheet-${sheet}`)!.replaceChildren(...groups.filter(g => !!g))
    set('skater', this.words('body', 'Skater', [['woman', 'Woman'], ['man', 'Man']]), this.tones('skin', 'Skin', SKIN), this.tones('hair', 'Hair', HAIR))
    set('skates', this.words('skates', 'Skates', SKATE_IDS.map(id => [id, SKATES[id].name])), this.tones('boots', 'Boots', PAINT), this.tones('wheels', 'Wheels', PAINT),
      this.has('lights', 'on') ? this.words('lights', 'Lights', [['', 'Lights off'], ['on', 'Lights on']]) : undefined,
      trails.length > 1 ? this.words('trail', 'Trail', trails.map(id => [id, { none: 'No trail', petals: 'Petals', rainbow: 'Rainbow' }[id]])) : undefined)
    set('helmet', this.words('helmetStyle', 'Helmet style', HELMET_IDS.map(id => [id, HELMETS[id]])), this.tones('helmet', 'Helmet colour', PAINT))
    set('outfit', this.words('outfit', 'Outfit', OUTFIT_IDS.filter(id => this.has('outfit', id)).map(id => [id, OUTFITS[id].name])), this.tones('main', 'Main colour', PAINT), this.tones('second', 'Second colour', PAINT))
    set('season', this.words('season', 'Season', SEASON_IDS.map(id => [id, SEASONS[id].name])))
    set('park', this.words('park', 'Park', parks.map(id => [id, PARKS[id].name])), Object.assign(document.createElement('p'), { textContent: PARKS[choice.park].about }))
    this.root.querySelector<HTMLElement>('[data-tab=park]')!.hidden = parks.length < 2
  }
  private group(kind: string, name: string) {
    const set = document.createElement('fieldset'), legend = Object.assign(document.createElement('legend'), { textContent: name }), list = document.createElement('div')
    set.className = kind; set.append(legend, list)
    return { set, list }
  }
  private option(key: string, value: string, checked: boolean) {
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: key, value, checked })
    input.addEventListener('change', () => this.choose(key, value))
    return input
  }
  private words(key: 'body' | 'helmetStyle' | 'skates' | 'outfit' | 'season' | 'park' | 'trail' | 'lights', name: string, options: readonly (readonly [string, string])[]) {
    const { set, list } = this.group('words', name), now = key === 'lights' ? (this.choice.lights ? 'on' : '') : this.choice[key]
    for (const [id, text] of options) { const label = document.createElement('label'), span = Object.assign(document.createElement('span'), { textContent: text }); if (key === 'season') span.style.setProperty('--leaf', id === 'winter' ? SEASONS.winter.water : SEASONS[id as Season].leaves[0]!); label.append(this.option(key, id, id === now), span); list.append(label) }
    set.dataset.key = key
    return set
  }
  private tones(key: 'skin' | 'hair' | 'helmet' | 'main' | 'second' | 'boots' | 'wheels', name: string, tones: Tone[]) {
    const { set, list } = this.group('tones', name)
    // An outfit's own colours may not be in the list, so they take the place of the nearest.
    const own = key === 'main' || key === 'second' ? OUTFITS[this.choice.outfit][key] : undefined, near = own ? tones.reduce((a, b) => apart(a[0], own) < apart(b[0], own) ? a : b) : undefined, all = tones.map((t): Tone => own && t === near ? [own, t[1]] : t)
    for (const [hex, title] of all) { const label = Object.assign(document.createElement('label'), { title }), input = this.option(key, hex, this.choice[key] === hex), dot = document.createElement('span'); input.setAttribute('aria-label', title); dot.style.background = hex; label.append(input, dot); list.append(label) }
    set.dataset.key = key
    return set
  }
  private choose(key: string, value: string) {
    const { choice } = this
    if (key === 'lights') choice.lights = value === 'on'; else Object.assign(choice, { [key]: value })
    if (key === 'main' || key === 'second') choice.colours[choice.outfit] = [choice.main, choice.second]
    if (key === 'outfit') { [choice.main, choice.second] = choice.colours[choice.outfit] ?? [OUTFITS[choice.outfit].main, OUTFITS[choice.outfit].second]; for (const k of ['main', 'second'] as const) this.root.querySelector(`[data-key=${k}]`)!.replaceWith(this.tones(k, k === 'main' ? 'Main colour' : 'Second colour', PAINT)) }
    if (key === 'park') this.root.querySelector('#sheet-park p')!.textContent = PARKS[choice.park].about
    saveChoice(choice)
    this.changed(key === 'season' || key === 'park' ? 'place' : 'look')
  }
}
