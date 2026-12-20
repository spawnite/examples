import {
    definePaintedSurface,
    foliage,
    type ModelMaterial,
    paintedSurface,
} from "@spawnite/engine";

//  What the floor's painted models wear: the engine's painted surface over
//  their corner colours and baked `_OCCLUSION`, and the plants the foliage
//  material outside it for their wind and backlight. The models are built
//  to its contract by `models/floor_kit.py`.

/** The chips: their corner colours and occlusion, no map, so
 *  the grain's settings do not apply. */
export const floorStone: ModelMaterial = paintedSurface;

/** The boulders: their corner colours times a painted stone map, its
 *  strokes whole in the sun and under a lamp, flattening from 30 to 160 m,
 *  so a boulder reads as brushwork at the feet and as painted planes across
 *  the stand, as the anchor's step D paints its far stones. */
export const floorRock: ModelMaterial = definePaintedSurface({
    grain: { contrast: 1, fadeNear: 30, fadeFar: 160 },
});

/** The undergrowth masses: a neutral grey-green a step darker at the foot
 *  than at the crown, so a mass in shade keeps its form; at `#56707a` the
 *  foot read near black on the duff under the stand, `#6c7c7c` leaned the
 *  shade blue, and `#747c70` still read as a dark socket in deep shade.
 *  Their leaf clusters' grain kept near the camera and flattened past
 *  30 m, and an olive green only where the sun falls, where a lemon yellow
 *  read as one stamp across the stand and an ochre `#8a7c30` as straw. */
const massSurface = definePaintedSurface({
    gradient: {
        bottomColor: "#949c8c",
        topColor: "#ffffff",
        bottomHeight: 0,
        topHeight: 0.5,
    },
    grain: { contrast: 0.8, fadeNear: 10, fadeFar: 30 },
    sunlit: { color: "#7c8436", share: 0.6 },
});
export const floorMass: ModelMaterial = (original) =>
    foliage(massSurface(original));

/** The lawn's painted grass clumps: their corner colours dark at the root
 *  and light at the tips, a deep olive in shade and yellow-green where the
 *  sun falls, as the noon stand's lit grass; foliage outside for the wind
 *  and the light through the blades. */
const grassSurface = definePaintedSurface({
    sunlit: { color: "#a39a34", share: 0.6 },
});
export const floorGrass: ModelMaterial = (original) =>
    foliage(grassSurface(original));

/** Each floor model's material by its id, which `src/models.ts` registers,
 *  so a map's prop and every scene draw the floor as the dressing does. */
export const floorMaterials: Record<string, ModelMaterial> = {
    "rock-painted-a": floorRock,
    "rock-painted-b": floorRock,
    "rock-painted-c": floorRock,
    "rock-painted-d": floorRock,
    "rock-painted-e": floorRock,
    "rock-painted-f": floorRock,
    "rock-painted-a-far": floorRock,
    "rock-painted-b-far": floorRock,
    "rock-painted-c-far": floorRock,
    "chips-painted": floorStone,
    "bilberry-painted-a": floorMass,
    "bilberry-painted-b": floorMass,
    "bilberry-painted-far": floorMass,
    "bilberry-painted-b-far": floorMass,
    "bilberry-painted-c": floorMass,
    "bilberry-painted-c-far": floorMass,
    "grass-clump-painted-a": floorGrass,
    "grass-clump-painted-a-far": floorGrass,
    "grass-clump-painted-b": floorGrass,
    "grass-clump-painted-b-far": floorGrass,
    "grass-clump-painted-c": floorGrass,
};
