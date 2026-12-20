import type { GroundPaintPositions } from "@spawnite/engine";
import { Color } from "three";
import { sampleNoise } from "../forest/biome";
import { Band, readValleyBand } from "../gathering/bands";
import { designMapValley, designValley, type Valley } from "../lantern/valley";

//  The Deep as a burn: a great fire burned the valley from the outside in
//  and stopped at the line, so deeper burned hotter. Each band past the
//  line burned by one of these, which its trees' bark and crowns, its floor
//  and its air read. Every tree and crown stands in every band.

/** How hot a band burned. */
export enum Burn {
    /** The woods inside the line, unburnt. */
    None = "none",
    /** A ground fire under a living stand: trunks charred to about head
     *  height, the litter burnt black, a share of the crowns browned.
     *  Band 1. */
    Foot = "foot",
    /** A crown fire: trunks charred whole, the needles scorched brown, the
     *  floor grey ash. Band 2. */
    Whole = "whole",
    /** The fire's heart: trunks charred whole, the needles scorched dark,
     *  the floor the palest ash. Bands 3 and 4. */
    Heart = "heart",
}

/** How hot `band` burned. */
export function readBandBurn(band: Band): Burn {
    switch (band) {
        case Band.Woods:
            return Burn.None;
        case Band.First:
            return Burn.Foot;
        case Band.Second:
            return Burn.Whole;
        default:
            return Burn.Heart;
    }
}

/** Linear multipliers each burn lays on a tree's copy past the line, over
 *  the Deep's paint: band 1's ground fire dulled and browned its stand a
 *  step, so the scorched belt's green crowns and orange bark in the sun do
 *  not read as the living woods, the crown fires blackened band 2's trunks and browned its crowns, and
 *  the fire's heart darker still. A copy's tint multiplies its whole model,
 *  so one paint draws every band past the line, and the bands differ by the
 *  tint alone, as Unity's and Unreal's instanced foliage vary a copy's
 *  colour (from memory). */
const burnTints: Readonly<Record<Exclude<Burn, Burn.None>, Color>> = {
    [Burn.Foot]: new Color(0.84, 0.74, 0.64),
    [Burn.Whole]: new Color(0.42, 0.37, 0.33),
    [Burn.Heart]: new Color(0.28, 0.25, 0.22),
};

/** The young pines' and saplings' tints past the line: a fire kills a
 *  young tree's needles where it leaves an adult's crown, so the young
 *  stand reads dead brown in every band, darker deeper, its green drawn
 *  down most. They stand where they stood, since they are cover. */
const youngBurnTints: Readonly<Record<Exclude<Burn, Burn.None>, Color>> = {
    [Burn.Foot]: new Color(0.9, 0.6, 0.38),
    [Burn.Whole]: new Color(0.6, 0.36, 0.2),
    [Burn.Heart]: new Color(0.42, 0.24, 0.13),
};

/** A share either way each tree's tint is lit or darkened by its own
 *  pick, so a burnt stand reads killed unevenly. */
const tintSpread = 0.12;

/** The tint a tree's copy takes in `burn`'s band, from its `pick`, 0 to
 *  1: none inside the line. */
export function readBurnTint(burn: Burn, pick: number): Color | undefined {
    if (burn === Burn.None) return undefined;
    return burnTints[burn]
        .clone()
        .multiplyScalar(1 + (pick * 2 - 1) * tintSpread);
}

/** The tint a young pine's or a sapling's copy takes in `burn`'s band,
 *  from its `pick`, 0 to 1: none inside the line. */
export function readYoungBurnTint(burn: Burn, pick: number): Color | undefined {
    if (burn === Burn.None) return undefined;
    return youngBurnTints[burn]
        .clone()
        .multiplyScalar(1 + (pick * 2 - 1) * tintSpread);
}

/** The tint a dead tree's or a fallen log's copy takes past the line,
 *  whatever the band: its weathered grey wood charred whole. */
export const deadWoodTint = new Color(0.16, 0.15, 0.15);

/** The ground material each burnt band's floor draws, from
 *  valley's own materials in `src/maps/valley.json`. */
export const burnFloors: Readonly<Record<Exclude<Burn, Burn.None>, string>> = {
    [Burn.Foot]: "burnt-litter",
    [Burn.Whole]: "grey-ash",
    [Burn.Heart]: "heart-ash",
};

/** The material each band's floor takes in its patches: the next floor
 *  toward the line, or the hotter one for band 1, so a band's ground
 *  breaks into two tones as a burn's does, where a pile of fuel burned
 *  longer or less, with no material of its own. */
const burnPatches: Readonly<Record<Exclude<Burn, Burn.None>, string>> = {
    [Burn.Foot]: "scorched-grass",
    [Burn.Whole]: "burnt-litter",
    [Burn.Heart]: "grey-ash",
};

/** The black char where a log, a stump or the litter's thickest fuel
 *  burned out, which the debris and the embers gather on. */
export const charFloor = "char";
/** The bare soil the heat baked red where the litter burned off it. */
const earthFloor = "scorched-earth";
/** The litter the fire skipped, where the ground was damp or bare. */
const unburntFloor = "unburnt-duff";

/** The breaks in each band's floor, a noise level each, past which a
 *  break takes its cell: char, then baked earth, then unburnt litter,
 *  hotter band by band, as a burn's floor is blacker and barer where it
 *  burned hotter. The patches' noise is a value noise, so a level's share
 *  of the ground is read from its measured spread: 0.77 takes about 12%,
 *  0.66 about 26%, 0.62 about 31%, 0.85 about 5%, 0.83 about 7% and 0.79
 *  about 10% (2,000 x 2,000 m sampled, 2026-11-12). Infinity takes none. */
const burnBreaks: Readonly<
    Record<
        Exclude<Burn, Burn.None>,
        { char: number; earth: number; unburnt: number }
    >
> = {
    [Burn.Foot]: { char: 0.77, earth: 0.86, unburnt: 0.75 },
    [Burn.Whole]: { char: 0.66, earth: 0.83, unburnt: 0.85 },
    [Burn.Heart]: { char: 0.62, earth: 0.79, unburnt: Infinity },
};

/** Metres across each break's patches, so each reads from the play
 *  camera at 3 to 8 m: char in pools a log or a stump wide, the baked
 *  earth and the unburnt litter a little wider. */
const breakSizes = { char: 7, earth: 8, unburnt: 10 };

/** The grass where the fire stopped: singed to straw at the line, then
 *  scorched black, before band 1's litter. */
export const lineFloors = {
    singed: "singed-grass",
    scorched: "scorched-grass",
} as const;

/** Metres past the line the singed grass reaches, then the scorched, each
 *  moved up to `lineJitter` either way by the patches' noise, so the edge
 *  the fire stopped at wanders rather than rings. */
const singedTo = 8;
const scorchedTo = 18;
const lineJitter = 4;

/** Metres across a patch of the floor's second tone, and the share of the
 *  ground the patches take. */
const patchSize = 10;
const patchShare = 0.4;

/** The floor's ground material at `x`, `z` on `valley`, or none inside the
 *  line. The singed and scorched grass lies where the fire stopped. Past
 *  it each band's floor breaks into char, baked earth and unburnt litter,
 *  and the rest into patches of its second tone. */
export function readBurnFloorAt(
    valley: Valley,
    x: number,
    z: number,
): string | undefined {
    const band = readValleyBand(valley, x, z);
    if (band === Band.Woods) return undefined;
    const noise = readPatchNoise(x, z);
    const depth =
        Math.hypot(x - valley.pine.x, z - valley.pine.z) -
        designValley.lineRadius * valley.scale;
    const shift = (noise - 0.5) * 2 * lineJitter;
    if (depth < singedTo + shift) return lineFloors.singed;
    if (depth < scorchedTo + shift) return lineFloors.scorched;
    const burn = readBandBurn(band) as Exclude<Burn, Burn.None>;
    const breaks = burnBreaks[burn];
    if (readBreakNoise(x, z, breakSizes.char, 1) > breaks.char)
        return charFloor;
    if (readBreakNoise(x, z, breakSizes.earth, 2) > breaks.earth)
        return earthFloor;
    if (readBreakNoise(x, z, breakSizes.unburnt, 3) > breaks.unburnt)
        return unburntFloor;
    return noise > 1 - patchShare ? burnPatches[burn] : burnFloors[burn];
}

/** A break's noise from 0 to 1 at `size` metres, the `index`th field off
 *  the patches' own, so no two breaks share a pool. */
const readBreakNoise = (x: number, z: number, size: number, index: number) =>
    sampleNoise(x - patchOffset * (index + 1), z + patchOffset * index, size);

/** The patches' noise from 0 to 1 at `patchSize` metres: the biome's,
 *  moved off its origin so it shares no field with the stand's. */
const readPatchNoise = (x: number, z: number) =>
    sampleNoise(x + patchOffset, z - patchOffset, patchSize);
const patchOffset = 1357;

/** Every floor `readBurnFloorAt` reads, in the order a cell's code
 *  counts them from 1. */
export const burnFloorNames: readonly string[] = [
    lineFloors.singed,
    lineFloors.scorched,
    ...Object.values(burnFloors),
    ...Object.values(burnPatches),
    charFloor,
    earthFloor,
    unburntFloor,
].filter((floor, at, all) => all.indexOf(floor) === at);

/** Each ground cell's burnt floor, as one walk read it at the cell's
 *  centre: a code a cell, row by row, 0 for none and otherwise its place
 *  in `burnFloorNames` from 1. */
export interface BurnFloorCells {
    /** Cells along each side of the map. */
    side: number;
    codes: Uint8Array;
}

/** The floor `floors` holds at a cell, by its index row by row, or none
 *  inside the line. */
export const readBurnFloorCell = (
    floors: BurnFloorCells,
    index: number,
): string | undefined => {
    const code = floors.codes[index];
    return code === 0 ? undefined : burnFloorNames[code - 1];
};

/** What `walkBurnFloor` reads: the paints, and each cell's floor. */
export interface BurnFloorWalk {
    paints: GroundPaintPositions[];
    floors: BurnFloorCells;
}

/** The grass-off trial for Valley Depths 2–4. */
const deepGrassOffTrial = true;

const grasslessFloors: Readonly<Record<string, string>> = {
    "burnt-litter": "grassless-burnt-litter",
    "grey-ash": "grassless-grey-ash",
    "heart-ash": "grassless-heart-ash",
    char: "grassless-char",
    "unburnt-duff": "grassless-unburnt-duff",
};

/** Walks the Valley's burnt floors once, using `cell` metres per cell.
 *  Each cell past the line keeps its floor code for scatter. A
 *  `<GroundPaint>` list paints all cells with the same material together. */
export function walkBurnFloor(
    valley: Valley,
    cell: number,
    grassOff = deepGrassOffTrial,
): BurnFloorWalk {
    const clearStandingGrass = grassOff && valley === designMapValley;
    const byFloor = new Map<string, [number, number][]>();
    const side = Math.round((2 * valley.halfSize) / cell);
    const codes = new Uint8Array(side * side);
    for (let row = 0; row < side; row++) {
        const z = (row + 0.5) * cell - valley.halfSize;
        for (let column = 0; column < side; column++) {
            const x = (column + 0.5) * cell - valley.halfSize;
            const floor = readBurnFloorAt(valley, x, z);
            if (floor === undefined) continue;
            codes[row * side + column] = burnFloorNames.indexOf(floor) + 1;
            const material =
                clearStandingGrass &&
                readValleyBand(valley, x, z) >= Band.Second
                    ? (grasslessFloors[floor] ?? floor)
                    : floor;
            let positions = byFloor.get(material);
            if (!positions) byFloor.set(material, (positions = []));
            positions.push([x, z]);
        }
    }
    return {
        paints: [...byFloor].map(([material, positions]) => ({
            material,
            positions,
        })),
        floors: { side, codes },
    };
}
