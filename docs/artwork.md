# Roll artwork

```sh
node scripts/logo.mjs    # the logo, the loading screen and the icon, as SVG
npm run artwork          # the icons, the social card and the launch images
npm run startup          # only the launch images
```

`npm run artwork` starts its own dev server and needs Playwright's headless Chromium or Chrome (set `CHROME_BIN` to point elsewhere). The launch images need Python with Pillow.

- **Logo** (`public/assets/ui/logo.svg`, and a copy in `brand/`): the name written in one coral lace with cream stitching. The *o* is a wheel, and the lace ends in a bow. `scripts/logo.mjs` draws it.
- **Loading screen** (`brand/splash.svg`): the same logo. The build puts it into `index.html`, where a script threads the lace across a faint copy of itself as the game arrives. `brand/splash.webp` is the same thing as pixels, for the launch images.
- **Icons** (`public/assets/ui/`): the *o* wheel from the logo on the page colour, from `brand/icon.svg`. They are square and full-bleed, because iOS and Android cut their own corners.
- **Social card** (`public/assets/img/og-image.jpg`): past the pond in autumn, in golden light, from the running game. The script decides when time passes and what chance does, so it comes out the same every time. The skater and the camera are set in part 3 of `scripts/artwork.mjs`.
- **iOS launch images** (`public/assets/startup/`): the faint logo on the page colour, as the loading screen starts. They aren't committed; the workflow makes them before each build. The matching `<link>` tags are in `index.html`, so add new devices to both.

The logo is `min(70vw, 420px, 120vh)` wide and dead centre in the launch images and `#splash`, so launching runs straight into loading. That width, and how faint the logo starts, are in `index.html` and `scripts/startup-images.py`.

## Colours

| | |
| --- | --- |
| Sunny yellow (page, launch and theme colour) | `#ffc65c` |
| Coral (logo, main button) | `#d8432f` |
| Cream (stitching, panels) | `#fff6e6` |
| Plum (lettering, choices) | `#3d2340` |

Each season's colours are in `src/game/Seasons.ts`, and the clothes' and skaters' are in `src/game/Wardrobe.ts`.
