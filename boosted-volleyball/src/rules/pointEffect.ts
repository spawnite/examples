import { defineTrait, Reach } from "@spawnite/engine/core";
import { products, pointEffectSlot } from "../products";
import {
    PointEffectName,
    pointEffectProducts,
} from "../views/effects/pointEffectDefinitions";

//  Which effect a point plays: the scorer's own where the scorer owns and
//  wears one and is still in the room, the stock one otherwise, or the one
//  the creator is trying. The room resolves it at scoring, so every page
//  plays the same.

/** The stock point effect's key. */
export const stockPointEffect = "";

/** Every product the game sells for the point effect slot, by key. */
export const pointEffectProductKeys = Object.entries(products)
    .filter(([, product]) => product.slot === pointEffectSlot)
    .map(([key]) => key);

/** The trial command's value that ends a trial. */
export const pointEffectTrialNone = "none";

/** Each value the trial command takes, with the effect key a point then
 *  carries: `none` for no trial, and each effect by its own name, the stock
 *  one as the stock key. The command names the effect, so it can also play the stock one. */
export function readPointEffectTrials() {
    const trials = new Map<string, string | null>([
        [pointEffectTrialNone, null],
        [PointEffectName.SandFan, stockPointEffect],
    ]);
    for (const [key, name] of pointEffectProducts) trials.set(name, key);
    return trials;
}

/** On the world, `readPointEffectTrials`' values: the set the trial
 *  command's `effect` takes, so a name no effect has is refused
 *  `malformed`. Each side fills its own as the world starts. */
export const PointEffectTrialsTrait = defineTrait(
    "courtPointEffectTrials",
    () => new Map<string, string | null>(),
    { reach: Reach.Local },
);

/** A creator's trial of a point effect: the key its points carry, the
 *  stock key included, or null for no trial. */
export interface PointEffectTrial {
    productKey: string | null;
}

/** The point effect product the creator is trying, which every point plays
 *  until the trial ends, or null: a creator's tool for stills and tests of
 *  an effect no player wears yet. The room's alone, since the key reaches
 *  the pages on each point's event. */
export const PointEffectTrialTrait = defineTrait(
    "courtPointEffectTrial",
    (): PointEffectTrial => ({ productKey: null }),
    { reach: Reach.Authority },
);

/** A point as its effect key is resolved: the creator's trial, or null,
 *  the credited player's equipped product or null, and whether the
 *  contest is in production. */
export interface ScoredPointEffect {
    trial: string | null;
    equipped: string | null;
    isProduction: boolean;
}

/** The effect key a point carries: the trial's product while the creator
 *  tries one, whoever scored, and the scorer's otherwise. A production
 *  contest's point is always the scorer's, so a trial the court kept from
 *  practice never reaches a private contest. */
export function readScoredPointEffectKey({
    trial,
    equipped,
    isProduction,
}: Readonly<ScoredPointEffect>) {
    if (isProduction || trial === null) return equipped ?? stockPointEffect;
    return trial;
}
