import { SurfaceType, type SurfaceName } from "@spawnite/engine";
import { ShadeKind, shadeSurfaces } from "../night/shades";

//  What each of the game's models is made of, as a shot's impact plays it,
//  read from the family its id names: a spruce's wood, a boulder's rock, a
//  fern's leaves. `models.ts` registers each model with its surface, so a
//  dressing's copy, a gathering node and a home piece read it.

/** Each family's surface, by the words its ids start with, the first
 *  match winning. Stone is read first, so a stone wall or a pack of
 *  stone is rock, wherever the word stands in its id. */
const families: readonly (readonly [RegExp, SurfaceName])[] = [
    [/(^|-)(stones?|rocks?|boulder|pebbles|coal)(-|$)/, SurfaceType.Rock],
    //  Before the wood family, which every other pack piece takes, the
    //  outfits' rucksacks among them.
    [
        /^(cargo-sack|pack-rucksack(-trapper|-warden)?|bandage-roll)$/,
        SurfaceType.Fabric,
    ],
    //  What the keeper holds: the hammer's iron head, the tonic's glass
    //  and the flare's resin-soaked stick.
    [/^build-hammer$/, SurfaceType.Metal],
    [/^tonic-bottle$/, SurfaceType.Glass],
    [/^hand-flare$/, SurfaceType.Wood],
    [/^working-hoist$/, SurfaceType.Wood],
    [
        /^(spruce|sapling|living-birch|blackwood-trunk|heartwood-trunk|register-spruce|hero-pine|landmark-pine|landmark-chest|snag|deadfall|log|stump|fence|home|watchpost|lantern-post|road-post|camp|mark|pack|litter-(bark|cones|twigs)|chips|wood)(-|$)/,
        SurfaceType.Wood,
    ],
    [/^pine-fort-palisade-collision$/, SurfaceType.Wood],
    [/^heart-stump(-far|-collision)?$/, SurfaceType.Wood],
    [
        /^(bilberry|fern|register-fern|shrub|grass|moss|ground-leafy|contact-growth|litter-(mulch|needles))(-|$)/,
        SurfaceType.Foliage,
    ],
    [
        /^(hand-lamp|hand-lantern|lantern-hood|register-lantern|revolver|blackwood-rifle|rifle|pick)(-|$)/,
        SurfaceType.Metal,
    ],
    [/^pine-fort-brazier$/, SurfaceType.Metal],
    [/^watcher$/, shadeSurfaces[ShadeKind.Watcher].body],
    //  The Ashen looks: the common and the runner, which is a common, the
    //  thrower, the heavy and the warden.
    [/^ashen(-runner)?$/, shadeSurfaces[ShadeKind.Shade].body],
    [/^ashen-thrower$/, shadeSurfaces[ShadeKind.Caster].body],
    [/^ashen-heavy$/, shadeSurfaces[ShadeKind.Breaker].body],
    [/^ashen-warden$/, shadeSurfaces[ShadeKind.Warden].body],
];

/** The surface the model under `id` is made of, or undefined for an id
 *  no family names, which the models' test refuses. */
export function findModelFamilySurface(id: string): SurfaceName | undefined {
    return families.find(([pattern]) => pattern.test(id))?.[1];
}
