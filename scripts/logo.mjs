// Writes the logo, the icon and the loading screen from one drawing, so that they always match: node scripts/logo.mjs
import { writeFileSync } from 'node:fs'

const INK = '#d8432f', LIGHT = '#fff6e6', PAGE = '#ffc65c'
/** One lace: it writes "roll", with a wheel for the o, and ends in a bow. */
const LACE = ['M26 196C62 194 84 158 95 112C99 95 113 95 118 108C125 126 148 124 160 116C142 158 140 196 170 196C190 196 200 180 204 160',
  'M306 118C340 126 370 88 370 48C370 14 334 16 330 54C325 104 326 196 362 196C396 196 412 154 420 112C430 90 450 74 450 46C450 14 414 16 410 54C405 104 406 196 442 196C480 196 512 182 534 156']
const BOW = 'M540 150C564 100 634 86 632 126C630 160 570 162 540 150M540 150C524 108 478 78 474 108C472 138 514 156 540 150M540 150C556 172 584 186 614 188M540 150C542 178 534 204 518 224'
const [x, y, r] = [262, 146, 52]
const drawing = `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <g stroke="${INK}" stroke-width="30">${LACE.map(d => `<path d="${d}"/>`).join('')}<circle cx="${x}" cy="${y}" r="${r}"/><path d="${BOW}" stroke-width="17"/></g>
    <g stroke="${LIGHT}" stroke-width="5">${LACE.map(d => `<path d="${d}" stroke-dasharray="17 11"/>`).join('')}<circle cx="${x}" cy="${y}" r="${r}" stroke-dasharray="25.8 15.04"/></g>
  </g>
  <circle cx="${x}" cy="${y}" r="17" fill="${INK}"/><circle cx="${x}" cy="${y}" r="7" fill="${LIGHT}"/>
  <circle cx="540" cy="150" r="14" fill="${INK}"/><circle cx="540" cy="150" r="5" fill="${LIGHT}"/>`
const svg = (box, size, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" ${size}>\n  ${body}\n</svg>\n`
const logo = svg('0 0 656 250', 'width="656" height="250"', drawing)
for (const file of ['public/assets/ui/logo.svg', 'brand/logo.svg', 'brand/splash.svg']) writeFileSync(file, logo)

// The icon is the wheel from the logo, tied with the bow, over three retro stripes.
const spokes = Array.from({ length: 5 }, (_, i) => `<rect x="-17" y="-128" width="34" height="80" rx="17" fill="${PAGE}" transform="rotate(${i * 72})"/>`).join('')
writeFileSync('brand/icon.svg', svg('0 0 512 512', 'width="512" height="512"', `<rect width="512" height="512" fill="${PAGE}"/>
  <g fill="none" stroke-width="30"><path d="M-20 398H532" stroke="#ff8a3c"/><path d="M-20 430H532" stroke="#ff6f91"/><path d="M-20 462H532" stroke="#19a99e"/></g>
  <g transform="translate(256 236)"><circle r="186" fill="${INK}"/><circle r="152" fill="none" stroke="${LIGHT}" stroke-width="15" stroke-linecap="round" stroke-dasharray="59 36.5"/>${spokes}<circle r="54" fill="${LIGHT}"/><circle r="25" fill="${INK}"/></g>`))
