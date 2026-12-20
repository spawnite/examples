The floor is Last Light's ground and the low plants on it, drawn in the painted register: colour in broad masses by day, painted detail near the player and inside a lantern's pool.

## The covers

The map `forest-edge` paints each cell with one of its ground materials, its covers. Every cover multiplies one painted texture by its tint:

- `public/assets/floor/painted-field.webp`, 1024 px and tileable, for the field: soil under the bases of short blades, with soft bare patches and grit.
- `public/assets/floor/painted-path.webp`, worn soil with sparse needles and grit, for the track.
- `public/assets/forest/granite-ground.webp`, for the granite: broad plates in the boulders' own colours, thin joints with a worn lip, and lichen and moss in the joints, painted by `models/granite-ground.py`.
- `public/assets/floor/painted-sand.webp`, the lake's sand: low ripples over fine grain with a few small pebbles.

Each texture but the granite's is near light grey, so the tint in `src/maps/forest-edge.json` gives the cover its colour; the granite's cool grey tint only sets a sunlit face at the boulders' value. No cover carries a normal, height or occlusion map, and its bumps are 0, so the ground reads as flat colour at a distance and as brushwork at the feet. Set D's floor is one field over one ground: every cover but the ochre track, the granite, the sand and the lake's bed takes `edge-grass` as its `from`. The stand's ground takes its own covers, as [the woodland floor](#the-woodland-floor) says. The track's red-brown ochre shows its grain whole in the sun, so it reads as worn soil against the field. The map keeps one cover for each look: two that drew alike are one, so the ground's materials stay under the engine's limit.

Every field cover grows the grass of `edge-grass`. It is one fine blade of 0.16 m, 2.2 cm across and near upright, the engine's own curved blade grown single to the feet, on a warm yellow-green ramp from a deep olive root in the field's own hue. Near the camera the ground between the blades takes the root's colour, so the near field reads in the far field's hue. Its tips are held back, a tenth of its blades are dry, and it sways in the look's wind. The ground under the near blades keeps a little over half its own colour, so the soil shows between them near the camera; past the blades it takes the field's colour. The field grows at a density of 1.

Daisy and buttercup cards from the asset library take 0.6% and 0.5% of the blades, spread blade by blade with a clumping of 0, and cast no shadow. The flowers gather in the field's patches, as [the field's patches](#the-fields-patches) say, and along the track, so the claim's meadow holds a few and no carpet. `flower-verge` lies over the field from 1.5 to 4.5 m off the track's middle, its edge broken by a noise, with daisies at 6% and buttercups at 4%, as a meadow's flowers gather at a path's edge where the grass is trodden short.

The blades reach 40 m at High and 28 m at Medium, as `src/app/app.tsx` sets, and each blade and flower fades out over the engine's 8 m [`fadeMargin`](https://wiki.spawnite.com/engine/graphics/ground-and-foliage/) before it goes, a flower dissolving at its full height. The covers' far cards carry the field past them in the ground's far colour, an olive gold. The daisies and buttercups ride on them as heads on their share of the cards' strands, so the slope reads as one meadow from the boots to the far side.

### The field's patches

The field is no one tone: four covers lie over it in patches 10 to 25 m across, by a low-frequency noise, each blended into the field as an overlay. Each patch is a cover whose blades take their own colours, so every view of the field and any bake of it reads the patches from the map:

- `tall-grass`: a lush patch, a deeper green 0.2 m tall with its tips less yellow, and daisies at 0.3%.
- `wild-grass`: a dry patch, a warmer straw-green 0.13 m tall, thinner, a third of it dry, with buttercups at 1.2% and daisies at 0.3%.
- `short-grass`: a clover patch, short and bright, with white heads at 2% and buttercups at 0.75%, so the track's verge keeps the lead in flowers.
- `herb-lawn`: bare ground, a short grass at 0.7 of the field's density over open soil.

All four are lawn to the floor's plants, as `edge-grass` is. The patches' colours sit far apart in linear light: the exposure lays the sunlit field in the tone curve's shoulder, where a step of a fifth reads as none.

### The woodland floor

Under the stand the floor is woodland ground, as Firewatch's pine floor is needle-brown with dry grass in its sun and Valheim's darkens under its canopy. Its covers all draw `public/assets/floor/painted-duff.webp`, a needle duff painted by `scripts/floor/paint-duff.ts`. Its humus hollows hold moss, and its pale drifts of dry needles lie 0.5 to 3 m across. The ground's grain keeps them when it flattens the needles in the sun and at a distance, so the floor stays mottled at every level. Its covers:

- `forest-ground`: the stand's lit floor, a yellow-brown duff away from the track's red ochre. Dry straw tufts of 0.15 m stand on it in clumps, with bare duff some 2.5 m across between them. Its ground blend is 0, so past the blades' reach the ground keeps its duff and moss rather than turning to the straw's colour, at Low from 20 m and at High from 40 m.
- `needle-duff`: the stand's shaded floor, an olive moss-duff at about the lit floor's value, so a patch of it in the sun reads as moss and not as a shadow. Short dry blades stand on it in tufts some 3 m apart, and no flower.
- `thicket-litter`: the same duff a step darker, with almost no blade, under a thicket of young spruce and in a ring at each trunk's foot.
- `deep-duff`: the same duff a dark green-brown, from about 150 m where a closed view of the stand lies, over nine tenths of its lit floor too. Its floor lies half a step deeper in shade than the bowl's, so the Deep's far slope reads from the spawn as shade under one canopy.

The map's paint reads the planting's canopy, including the stand, young spruces and the clearing's hand trees. A point is woodland floor when the adults' crowns cover more than about a tenth of the ground within 12 m of it, whatever the sun at the point. So a sunlit gap between trunks is lit duff, never a band of meadow. A sun pool open to the sky, and the drip line where less than about 0.8 of the floor's light reaches, take the woodland floor by the light, as `createFloorLight` in `src/forest/biome.ts` gives it.

On the woodland floor the shaded duff takes the ground where less than about a third of the light reaches. It also lies over the lit floor in patches some 5 m across, so no lit band runs whole. Each young clump of the bowl lies on a bed of the shaded duff from its pines' spread to about 2 m past it. The Deep's lit floor lies under its own duff. The meadow runs to the stand's edge, and the hero clearing keeps its meadow to the trunks, as the spawn's reference draws it.

The live floor canopy follows the current planting. Forest Edge's authored paint predates the cut to the shared planting, so some old litter rings remain in spaces the current trees leave open. The map's tests check its authored meadow and woodland floor and the live canopy separately.

### The litter

The ground's litter lies as the engine's decals, flat pieces scattered over a cover from one sheet, `public/assets/floor/decal-duff.webp` with its normal map. Its 4 by 4 pieces of 256 px are needle scatters, spruce cones, forked twigs, bark flakes, lichen pebbles and moss cushions, in the painted register. [The catalog](../../public/assets/catalog.json) records how the sheet was made. The litter gathers under the trees, as Valheim's debris does: `thicket-litter` lies in a ring round stand trunks 8 m and taller, from 0.3 m past its drawn foot and about 1 m wide, its edge broken by a noise. It carries 3 pieces a square metre, so the cones and needles lie thick at a trunk's foot without one piece repeating at a glance. The shaded duff carries 0.7, the lit floor 0.5, the herb lawn's bare ground 0.8 and the track 3.5. Each piece is 0.16 to 0.36 m across, and 0.14 to 0.3 m on the track. A piece hides nobody, and the decals thin out on slopes past 35 degrees.

The field's bare scatter, `edge-grass`'s `bareShare`, is 0.02 at a `bareSpread` of 0.8, fine enough to read as soil between blades rather than as brown smudges on the slope.

### The shore

Where the field meets the lake, a sand beach runs 1 to 2.2 m up from the water, its width drawn along the shore by a noise. Its first 0.2 m over the water is `wet-sand`, the same sand darker and a little more saturated, mixed in to 0.45 m, and `lake-sand` fades into the field over the metre past it. Past the beach, every cell within 4 m of the water is `shore`: the field's ground tinted a sandy olive under a sparse short grass of 0.07 m with no flowers.

Under the water, the bed is `wet-sand` to 4 m out and `lake-bed`, a dark silt, past it, so no grass grows under the water. The points under the water's first 0.8 m step down, by 0.3 m at the water's edge and none at 0.8 m, so the waterline, the edge of the water's reflection with no foam line, lies on a short steep step and reads crisp. The water lets 0.55 of the bed's light through, so the sand under it reads wet too, in a band as wide as the bed shows. The claims' roads, which meet the water on the map's axes, keep their grade. The woodsman wades in to his waist, the forest edge's `wadeDepth` of 0.9 m where the engine's default is 0.5, and stops where the water is that deep, about 3 m past the sand.

### The route's places

Between the spawn and the shore the track passes two places the map lays out with its props, covers and heights:

- The woodcutter's lot, on a bench beside the bend about 35 m down: two cut stumps with their chips, two logs piled, two stones, on bare ground and clover.
- The outcrop, about 60 m down: three granite rocks standing together as one group on a dry patch between the track and the lake's bank.

## The models

`models/floor_kit.py` builds every floor model in Blender, and one script per model under `models/` calls it. `spawnite model make <name>` runs a script and writes `public/assets/<name>.glb`. Every model is shaded smooth, coloured in its corner colours, and carries the painted surface's `_OCCLUSION` attribute. The plants carry the foliage material's four `_WIND` weights too, which the kit writes as four floats and a gltf-transform pass packs into one.

`src/forest/floorMaterials.ts` dresses every floor model in the engine's painted surface, and the plants in the foliage material over it. `src/models.ts` registers each model with its material, so a map's prop wears it as the dressing's copies do. A mass's painted image shows as grain near the camera and under a lamp, and flattens into its mass farther out. The masses are a neutral grey-green in shade and under a lamp. Their painted surface turns olive green where the sun falls.

Each plant card keeps its own face normal, so the sun's shadow offsets off the card, and carries its lobe's or its clump's normal as `_CROWN_NORMAL`, which the foliage material lights it by, so a mass lights as one shape. A mass's lobes differ in size and lean out; a third of its cards sit a layer deeper and darker, and each lobe's crown is a lighter green, so every mass has a dark core and lit tips. Each lobe's heart, a little over half the lobe, sits inside the leaves and is drawn in at its foot. A share of its rim cards stand at the ground leaning out, so a mass meets the floor with leaves and no dark socket shows under it.

A mass's cards are cut from `models/textures/bilberry-sprigs.png`, which `scripts/floor/paint_sprigs.py` paints leaf by leaf. It holds four clumps of sprigs, upright, fanned, tall and arching, each leaf a body and a lighter lit half, dark near the clump's foot and lit at the tips. A card's corner colour is its target over the image's light tips, so a card's tips meet the mass's colours and its foot lies a step darker. It is a 256-colour PNG, a fifth of the bytes, within three levels of the painting.

The rules' granite stands as a few clusters on open ground, a cell's chance 0.19 times its rockiness on a 12 m lattice. A steep face past the map's 42 degrees takes a cluster at every point of a 5 m lattice of its own, smaller boulders laid low as ledges, so a face reads as broken rock. The boulders keep off the track: a cluster's boulder within its reach, 1.75 m a unit of its scale, plus 1.5 m of the track's middle is left out. The boulders multiply their corner colours by a painted stone map, which wraps round each stone and lies over its top from above, as [the props page](props.md) says. `floorRock` shows its strokes whole in the sun and under a lamp, flattening from 30 to 160 m, so a boulder across the stand still reads as painted planes. A boulder's lit top is held a step under white, so a lamp at arm's reach lights it warm.

A steep face grows a sparse dry grass over its granite. The cells within 4 m of the track past 42 degrees are painted the dry `wild-grass` patch, so the shoulder the track crosses reads as meadow and not as a slab.

| Model                                        | What it is                                                                                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rock-painted-a` to `rock-painted-f`         | Six boulders, 0.4 to 1.9 m tall, of broad planes with a warm top and a moss cap.                                                                   |
| `rock-painted-a-far` to `rock-painted-c-far` | The Forest Edge's scattered boulders past 30 m. Each uses a quarter of the triangles and grows 2%. The clearing's map props keep their near level. |
| `chips-painted`                              | Nine bark chips, their split faces pale, for the track and the ground under the trees.                                                             |
| `bilberry-painted-a`, `-b`                   | Masses 0.59 and 0.48 m tall, 0.88 and 0.66 m across: three and two lobes of sprig clumps, `bilberry-sprigs.png`.                                   |
| `bilberry-painted-c`                         | A wide mass, 0.51 m tall and 1.05 m across: four lobes spread out.                                                                                 |
| `bilberry-painted-far`, `-b-far`, `-c-far`   | Each mass past 14 m: the near level's cards with a share of the inner ones left out, every kept card in its place, on coarser hearts.              |

## Where they stand

`src/forest/ForestDressing.tsx` places the floor's pieces, each from the map's seed or by hand, so a piece stands in the same place for every player and on every visit. No piece stands in the valley's lake, and distance changes a piece's level and never its place. Granite, young spruces and fallen logs stand among the mature trees.

- **Boulders.** The rules' granite boulders, which keep off the track, as [the models](#the-models) say, and the clearing's three boulders by hand. Each of those stands as `rock-painted-c` at its own proportions, its foot held into the slope. A boulder squashed in height reads as a flat-topped slab.
- **Young spruces.** Two shapes stand, 2.4 and 3.8 m at their own size, and a tree under 2 m draws either one scaled down by its seeded pick, so the short growth keeps full boughs. A young spruce's lower boughs reach about a quarter of its height outward. `isClearOfWalks` in `src/forest/walks.ts` keeps the crown the camera's reach off each line a player walks. The reach is 5.04 m, the camera's 5 m distance with its shoulder, from `src/scenes/forestEdgeCamera.ts`. The lines are the track, its run on over the bank to the water and the water's edge in the lit land. The camera keeps that one distance, since Last Light has no zoom, so no young growth stands between the camera and the woodsman, and none fades to clear the view.
- **The Forest Edge bowl's understory.** Between the bowl's trunks, 22 to 150 m from the spawn, young pines stand in clumps of two to four, 1.8 to 5.2 m tall, at the drip line of four adults in five, as `bowlUnderstory` in `src/forest/biome.ts` sets them. Clumps stand 7 m apart, so a sight line crosses the bowl at eye height. A clump near a walked line loses each pine within the camera's reach of it. A log can lie across the slope beside a clump.

On the Forest Edge, `log-fallen` draws at every quality level and distance. The Valley switches its scattered logs at 25 m and its scenery granite at 30 m. [Valley scene](../scene/valley.md#what-is-in-it)
