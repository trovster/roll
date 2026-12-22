![Roll: Lace up, slow down.](public/assets/img/og-image.jpg)

# Roll

> **Lace up, slow down.**

A relaxing skating game, built with three.js. Dress your skater, pick a season and roll through the park, in and out of the sun. There's no score, no timer and no way to fail.

Choose inline skates or quads, one of five outfits (80s neon, roller derby, summer, winter or business) and the colours of everything. Then let go and they'll skate by themselves for as long as you like to watch, or take over whenever you want.

Sunshine fills the small sun in the corner and shade cools it. Fill it up and everything turns golden. Each season brings its own things to roll through: puddles and petals, sprinklers and their rainbows, piles of leaves, or frost.

| | Touch | Mouse | Keyboard |
| --- | --- | --- | --- |
| Push off | Tap | Click | ↑ or W |
| Carve | Slide your thumb left or right | Drag left or right | ← / → or A / D |
| Slow down | Slide down and hold | Drag down and hold | ↓ or S |
| Hop | Flick up | Flick up | Space |
| Crouch and coast | Hold | Hold | Hold C |
| Spin | Hop from a crouch | Hop from a crouch | Hop from a crouch |
| Pause / take a photo | Buttons, top right | Buttons, top right | P or Escape / F |
| Mute | Button, top right | Button, top right | M |

The path steers for you, so carving only moves you from side to side. Where it divides, the side you're on is the way you'll go. Nothing is ever in the way, and the ducks and pigeons look after themselves.

The further you skate, the more there is to choose from: two more parks, two more outfits, trails for your wheels, and wheels that light up. Distance in golden light counts twice.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. `npm test` checks the parks, the light, the skating, the gestures and the skater's pose, including an hour of hands-off skating in every park and season. `npm run build` type-checks and builds `dist/`.

Add these to the URL to jump to a view:

- `?season=spring|summer|autumn|winter`, `?park=bandstand|riverside|arboretum` and `?outfit=neon|derby|summer|winter|business|disco|raincoat` choose for you.
- `?at=` skips the wardrobe: `pond`, `tunnel`, `woods`, `bandstand` or `lawn` in Bandstand Park, `bridge`, `promenade` or `boathouse` in Riverside, and `glasshouse`, `woods` or `pond` in the Arboretum. `?at=4,60` starts 60 metres along lane 4.
- `?glow=1` is always golden.
- `?touch` shows the touch wording on a computer.
- `?stats` shows the frame rate and skating numbers.

`window.game` is available in development. To open everything, run `localStorage.setItem('roll:distance', 23000)` in the console and reload.

## How it works

A park is a small network of paths where every junction joins exactly three, so there's only ever one question, left or right, and no dead ends. `src/sim/Shade.ts` works out one map of light for each park and season from the trees and the sun. The ground is painted from it and the glow reads it, so what you see is always what you feel.

The skater is code, not a model. `src/skater/` builds one figure with a skeleton from the chosen body, outfit and skates, and works out every pose from how they're moving. To add an outfit, add a function to `Outfits.ts`. To add a park, add its junctions and paths to `src/sim/Parks.ts`; the tests check that it joins up and that enough of it is sunny.

- `src/sim/`: the parks, the light and the skating. It doesn't use three.js and runs on a fixed 60 Hz step, so tests can replay it exactly.
- `src/skater/`: the body, skates, outfits and movement.
- `src/game/`: the seasons, the daylight, everything in the park, the effects, the controls, the wardrobe, the synthesised sound and music, and the camera and game loop (`Game.ts`).

If a device can't keep up, the game draws fewer pixels.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` tests, builds and deploys the game on every push to `main`. Set the repository's Pages source to **GitHub Actions**. It gets the public URL and base path from GitHub, so it works at a repository path and at a custom domain. To build for a particular URL by hand:

```sh
VITE_SITE_URL=https://example.com/roll/ npm run build -- --base=/roll/
```

The build also emits `sw.js`, which stores the whole game so that it plays offline after the first visit (on https or localhost).

## Assets

The skater and the parks are built in code, and the sound and music are synthesised, so there are no models, textures or recordings to download. The logo, icons and social card are described in [docs/artwork.md](docs/artwork.md). The lettering in the game is [Fredoka](https://github.com/hafontia/Fredoka-One) (SIL Open Font License). The licences are in `public/assets/licenses/`.
