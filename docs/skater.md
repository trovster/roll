# Roll skaters

![All nine looks, rendered with the game rigs in Blender](renders/wardrobe.webp)

The **Helmet** tab changes the shape and colour independently. Drag the skater to see the sides and back. Old saves keep their paint and start with Urban. All four styles are available from the first skate.

![Urban, full face, mountain and road helmets](renders/helmets.webp)

| Shape | Construction | Preview query |
| --- | --- | --- |
| Urban | Short round shell, recessed vents, strap adjusters | `?helmet=urban&outfit=street` |
| Full face | Extended sides, peak, vented chin bar and grille | `?helmet=full-face&outfit=derby` |
| Mountain | Deep rear shell and projecting peak | `?helmet=mountain&outfit=winter` |
| Road | Longitudinal channels and a tapered tail | `?helmet=road&outfit=training` |

![Inline and quad skate close-up](renders/skates.webp)

## Rebuild the models

Use Node 24 and Blender on the command line. The Blender scripts were tested in 5.3.1. Run from the repository root after `npm ci`. The ordinary game build uses the checked-in helmet file and runs without Blender.

```sh
npm run helmets
npm run models
npm run turnarounds
```

- `npm run helmets` runs `scripts/skater/helmets.py`. It shapes the crowns, liners, visors and chin guard, cuts the vents, bevels the edges and splits sharp normals. It saves the separate parts in `models/Helmets.blend` and writes `public/assets/models/helmets.bin` for the game. Each part has a finish index, a vertex count, an index count, signed XYZ positions in tenths of a millimetre and triangle indices. All entries are little-endian 16-bit values. The origin is at brow height.
- `npm run models` poses both skaters in each of the nine outfits, writes 18 rigged GLBs, imports them into Blender and renders the sheets with Cycles. It saves the editable studio as `models/Roll.blend`. The back row is visible in the viewport and hidden from the lineup render. Each armature has 24 bones and eight wheels parented to the feet. The GLBs contain a standing pose. The skating animation runs in the game.
- `npm run turnarounds` opens both Blender files. It exports four individual shell GLBs and renders front, side, back and three-quarter views of each helmet and both new outfits in `models/views/`. Each folder holds a single subject against transparency. The helmet straps are fitted to each skater in the game.
- The large exports in `models/` stay local. Copy any hand-edited files before regenerating. The PNGs include `helmets-woman`, `helmets-man`, `skates`, `wardrobe` and two sets of three outfit sheets named for the leftmost look.

## Change a look

The game loads the four shells once. `src/skater/Helmets.ts` attaches one to the head, fits its width and adds straps. Keep the order in `HELMET_IDS` and the finish table aligned with the Blender exporter. The game groups the parts with the rest of the skinned mesh so each change of paint only updates materials.

The face and hair are in `Head.ts`. The shoulder panels and trouser seams in `Tailoring.ts` follow the same body surfaces and weights as their piping, pockets and printed graphics. Add outfits and their two default colours in `Outfits.ts`. The export combinations are in `scripts/skater/export.mjs`. Update the studio lineup in `scripts/skater/studio.py` to include new looks.

`npm test` builds all 144 combinations, checks their geometry, joint weights and helmet bounds, and samples lacing, striding, crouching and spinning. The pose tests separately check wheel contact and joint movement.
