import { Color } from "three";
import models from "../models.json";

//  The birch family's shape: its ids, its trunk's solid and what a
//  placement spreads, with no material, so the forest's worker plants it
//  without loading the page's paints. `living-birch.ts` holds its
//  material and levels.

/** The birch's model id. */
export const livingBirchModel = "living-birch-leafed";
/** Its far level's model id, which `package.json` lists as a detail
 *  level, so it carries no collider of its own. */
export const livingBirchFarModel = "living-birch-leafed-far";

/** The birch's solid at scale 1: an upright cylinder round its trunk at
 *  the chop's height, from its foot to its top. The file's one material
 *  is cut by its alpha, so the bake reads no opaque trunk to fit; the
 *  numbers are the trunk `models/birch_kit.py` builds, 0.228 m at 1 m
 *  round an axis plumb on the origin to 2.5 m. */
export const livingBirchTrunk = {
    shape: {
        type: "cylinder" as const,
        radius: 0.23,
        height: models[livingBirchModel].bounds.max[1],
    },
    offset: [0, models[livingBirchModel].bounds.max[1] / 2, 0] as [
        number,
        number,
        number,
    ],
};

/** The two ends of a birch copy's tint: a warmer, lighter tree and a
 *  cooler, darker one, so a stand of one file reads as several trees. */
const birchTints = [new Color(1.08, 1.04, 0.86), new Color(0.86, 0.94, 0.96)];

/** A birch copy's tint by its place's `pick`, from 0 to 1,
 *  the same on its standing and its struck copy. */
export const readBirchTint = (pick: number) =>
    birchTints[0].clone().lerp(birchTints[1], pick);
