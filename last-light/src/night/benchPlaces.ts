import { measureLength } from "@spawnite/engine/core";
import { topLightRadius } from "../lantern/lantern";
import { designValley, gameValley, type Valley } from "../lantern/valley";
import { findValleyGroundRefusal } from "../lantern/claims";
import { pine } from "./dark";

/** Metres between two bench lanterns: the loop page's 90 m between solos,
 *  closed up to fit the 600 m map's 200 m line. */
export const benchSpacing = 60;

/** Where `count` lanterns stand: a grid round the Pine, `benchSpacing`
 *  apart, every one inside the line. */
export function placeBenchLanterns(count: number): [number, number][] {
    const across = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / across);
    const places: [number, number][] = [];
    for (let index = 0; index < count; index++) {
        const column = index % across;
        const row = Math.floor(index / across);
        places.push([
            pine.x + (column - (across - 1) / 2) * benchSpacing,
            pine.z + (row - (rows - 1) / 2) * benchSpacing,
        ]);
    }
    return places;
}

/** Metres between two bench homes' places: two top lights' radii and a
 *  metre, so no two wards touch at the bench's level, unless the bell's
 *  floor search moves a home: it measures each light at its planted radius,
 *  not the bench's level. */
export const homeSpacing = 2 * topLightRadius + 1;

/** The places the land rules must allow on a map before the bench keeps
 *  to them: the hundred bench's homes. */
export const landRuleHomes = 100;

/** Where `count` bench homes stand on `valley`, nearest the Pine first: a
 *  grid of triangles `homeSpacing` apart, each inside the line, out of the
 *  plaza, and its light inside the map. On a map whose grid holds
 *  `landRuleHomes` places the land rules allow, only those, so no home
 *  stands in the plaza's land or on a road, where its light would cover
 *  the Pine's roads where its waves come out. Fewer where the line holds
 *  fewer.
 *  ponytail: on a smaller map, the forest edge with 69 such places, it
 *  skips the land rules, as it does the strangers' gaps everywhere, so
 *  the ward room's 100 fit; a Pine bench there would light its roads, and
 *  the Pine's bench runs on the valley. */
export function placeBenchHomes(
    count: number,
    valley: Valley = gameValley,
): [number, number][] {
    const { pine: middle, plazaRadius, halfSize } = valley;
    const lineRadius = designValley.lineRadius * valley.scale;
    const rowDepth = (homeSpacing * Math.sqrt(3)) / 2;
    const rows = Math.ceil(lineRadius / rowDepth);
    const columns = Math.ceil(lineRadius / homeSpacing) + 1;
    const places: [number, number, number][] = [];
    for (let row = -rows; row <= rows; row++)
        for (let column = -columns; column <= columns; column++) {
            const x =
                middle.x + (column + (Math.abs(row) % 2) / 2) * homeSpacing;
            const z = middle.z + row * rowDepth;
            const fromPine = measureLength(x - middle.x, z - middle.z);
            if (
                fromPine >= plazaRadius &&
                fromPine <= lineRadius &&
                Math.max(Math.abs(x), Math.abs(z)) + topLightRadius <= halfSize
            )
                places.push([x, z, fromPine]);
        }
    const allowed = places.filter(
        ([x, z]) => findValleyGroundRefusal(valley, x, z) === null,
    );
    return (allowed.length >= landRuleHomes ? allowed : places)
        .sort((a, b) => a[2] - b[2])
        .slice(0, count)
        .map(([x, z]) => [x, z]);
}
