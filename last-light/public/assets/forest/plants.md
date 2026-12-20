# Forest plants

The forest edge's ground plants. `shrub-broadleaf-a.glb`, `shrub-broadleaf-b.glb`, `shrub-alder.glb`, `grass-tall.glb` and the three `fern-lady-*.glb` sit in this folder, with their rows in [the game's catalog](../catalog.json). `fern-scan-a.glb`, `fern-scan-b.glb`, `fern-lady.glb`, `fern-bracken.glb`, `sapling-leafy.glb`, `plant-broadleaf.glb`, `sapling-fir.glb` and `grass-clump.glb` are in the asset library's `forest` pack, with their rows in its catalog. The game names them through `@spawnite/assets/models`. The young spruces are with [the trees](trees.md). Each file's row gives its plant, its size, its triangles and its source. Each stands on its foot at the origin, with its lowest point at height 0, in metres at scale 1.

Every file carries the foliage vertex attributes: `_CROWN_NORMAL` out of the plant's centre, `_WIND` with a phase per frond or stem, `_BOUGH_PIVOT` at each frond's or stem's root, and `_OCCLUSION` for the interior's darkness. `grass-clump.glb` also carries `_RAMP`, 0 at a blade's root and 1 at its tip, for the grass's root-to-tip colour. Leaves are alpha-cut at 0.5 and double-sided. The stems of the three shrubs and the fir's trunk are a second, opaque material named `bark`; `grass-tall.glb` has none.

The two broadleaf shrubs are masses, knee and waist high: many arching canes from one root, the thimbleberry's lobed leaves dense on the outer shell and few inside, so the silhouette reads and the heart stays dark. They carry the same leaf atlas as `sapling-leafy.glb` and `plant-broadleaf.glb`, and the same attributes, with `_CROWN_NORMAL` the leaf's own normal blended half toward the mass's.

`shrub-alder.glb`, a Sitka alder, and `grass-tall.glb`, a seed-headed meadow clump, break the open slopes at 1.3 and 0.9 m, the heights the lawn's blades cannot reach. Their rows in the catalog give how each is built and its colour factor.

The ferns are three species on three frond atlases:

- `fern-lady.glb`, a lady fern in a vase of lacy fronds, and `fern-scan-a.glb`, a broader, lower lady fern clump.
- `fern-scan-b.glb`, a low sword fern rosette of narrow, leathery fronds, bluer than the lady ferns.
- `fern-bracken.glb`, young bracken fronds, each a stalk bending to hold its broad triangular blade near level.

The two `fern-scan-*` names are the earlier files' and name no scan. Each frond is a strip cut to its drawn leaf, its pinnae rising from the rachis and drooping to their tips, and the fronds stand in two or three tiers at different angles. A normal map domes each leaflet, and `_OCCLUSION` darkens the clump's heart and base, which also gates the light through the leaf.

The three small lady ferns are darker clumps for a lawn's edge on the same lady fern atlas, so a clearing's ferns vary in shape and stay under the grass's tallest blades:

- `fern-lady-a.glb`: a low rosette, 0.95 m across.
- `fern-lady-b.glb`: an upright vase, 0.72 m across.
- `fern-lady-c.glb`: a one-sided clump, 1.1 m across.

The forest edge's clumps stand the lady fern at 1.3 to 1.5 times its size, 1.3 to 1.5 m across; the three are 0.5 to 0.85 of that, at scale 0.9 to 1.1. Their atlas, `fern-lady-small.webp`, is the lady fern's at 0.8 of its colour, with its normal map `fern-lady-small-normal.webp`; the three name both by uri, so copy them with them.

The floor litter patches, `litter-mulch.glb` and `litter-needles.glb`, are flakes cut from the map's decal atlas, `decal-wood-chips.webp`, so they match the trail's decals. The mulch holds wood chips and bark flakes, and the needle litter holds needles with a twig and cones. Each patch is densest in its middle and thins to a wandering rim, so patches laid side by side and the grass between them read as one layer. A patch lies on the ground from its origin up to 7 cm, so stand it at the ground's height rather than sunk.

The atlases are authored at the target albedo of the forest's foliage contract, so the scene sets no tint on them. In linear values, leaves are (0.29, 0.30, 0.08) and grass (0.367, 0.309, 0.069). The fir's needles take the spruces' grade, as [the trees' page](trees.md#departures-from-the-albedo-table) says, so a sapling reads as the same species. The lady ferns and the bracken are (0.152, 0.2, 0.036), the dark, cool end of the contract's fern row (0.19, 0.228, 0.043) plus or minus 20%, since the walked forest's floor is darker than the reference's sunlit slope. The sword fern is (0.152, 0.205, 0.045), in the same range and bluer, as an evergreen sword fern is.

The atlases are generated, so every plant's row carries the `platform` licence, which [the assets page](https://wiki.spawnite.com/platform/assets/) defines.

The floor by substrate, for the biome rules to place:

- **Herb cards** for a lawn's cover, one sprig each at the engine's 128 by 512: `herb-clover.webp`, `herb-strawberry.webp`, `herb-plantain.webp` and `herb-round.webp`. A cover grows one as a variety with taper 0 and a width of its height times the ratio its catalog row gives, such as 0.585 for the clover.
- **Needle duff** for the ground under a closed canopy: `needle-duff.webp` and its normal, height, roughness and occlusion maps, a 2 m tile of needles with moss cushions in patches. The moss stands higher than the needles, so where the duff meets the lawn the ground's height blend keeps the moss and drops the needles first.
- **Needle litter decals** for the floor under crowns: `decal-needle-litter.webp` and its normal map, a 4 by 4 sheet of fallen needles, cones, twigs with needles and bark flakes, for a material's `decals` as `decal-forest-floor.webp` is used.
- **Contact pieces** for the foot of a rock or a log, each lying on the ground from height 0 with the edge that meets the stone or the wood toward -Z. `moss-skirt-arc.glb` goes round a rock, `moss-skirt-band.glb` along a log, and `moss-cushions.glb` breaks their ends. `contact-growth.glb` holds herb cards on `contact-herbs.webp`. The skirts share the dead wood's `deadwood-moss.webp` and its normal map by uri. They read only where the cover within a metre of the edge is cut short.
