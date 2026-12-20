import { defineTrait } from "@spawnite/engine/core";
import type { Swing } from "./swordplay";

//  Arkham's FreeFlow counter and Devil May Cry's style rank, as the
//  combo research reads them: each landed blow adds to a count that a
//  blow taken breaks, and the count unlocks a stronger move. Here the
//  count runs out after a moment with no landed hit, as Hi-Fi Rush's and
//  Dead Cells' do, and it empowers the chain's own finisher rather than
//  adding a button.
/** The combo's numbers, which the devtools' Combo row tunes live. */
export const comboTuning = {
    /** Seconds the stacks last after the last landed hit. */
    stackSeconds: 6,
    /** Stacks to each level of the empowered finisher: 5, 10 and 15. */
    levelStacks: 5,
    /** Levels in all. */
    levels: 3,
    /** Damage each stack adds to every hit, as a share of its own. */
    damagePerStack: 0.02,
    /** The most the stacks add, as a share: reached at 15 stacks. */
    damageCeiling: 0.3,
    /** Metres each level adds to the finisher's reach. */
    reachPerLevel: 0.3,
    /** Radians each level adds to the finisher's arc: 15 degrees. */
    arcRadiansPerLevel: (15 * Math.PI) / 180,
    /** Damage each level multiplies the finisher's by, as a share. */
    finisherDamagePerLevel: 0.25,
    /** Knockback each level multiplies the finisher's by, as a share. */
    knockbackPerLevel: 0.5,
    /** Metres the slash's wave runs from the swinger at the first level,
     *  and what each level after adds. */
    waveReach: 3,
    waveReachPerLevel: 0.75,
    /** Metres across the wave. */
    waveWidth: 1.2,
    /** Seconds the wave's crescent takes down its reach. */
    waveSeconds: 0.14,
};

//  ponytail: the farm's hook in the combat code, kept to this value and
//  its read in `capStacks`: the farm's `comboLevel` sets it, and Gatewick
//  lifts it while it stands. Drop it once the farm teaches every level.
/** The highest level the combo reaches: the stacks stop at its last, so
 *  the level, its colour and the damage bonus stop with them. */
export const comboLock = { level: comboTuning.levels };

/** `stacks` held to the locked level's last, or kept whole with every
 *  level unlocked. */
export const capStacks = (stacks: number) =>
    comboLock.level >= comboTuning.levels
        ? stacks
        : Math.min(stacks, (comboLock.level + 1) * comboTuning.levelStacks - 1);

const comboDefaults = {
    stacks: 0,
    secondsLeft: 0,
    landed: 0,
    hurts: 0,
    breaks: 0,
    runOuts: 0,
    /** Times a skill spent the stacks, such as the burst. */
    spends: 0,
};

/** The fields of `ComboTrait` a step writes. */
export type ComboState = typeof comboDefaults;

/** The player's combo: its stacks, the seconds they have left, the landed
 *  swings and the blows taken it has counted, and how many times the
 *  stacks broke on a blow or ran out, so a view plays each loss once.
 *  Other features read the stacks here, and the level with
 *  `readComboLevel`. */
export const ComboTrait = defineTrait("combo", comboDefaults, {
    predicted: true,
});

/** Stacks a rule asks a character's combo to hold, such as a devtools
 *  action's, with the whole moment left. The next authoritative step sets
 *  them. */
export const ComboRequestTrait = defineTrait("comboRequest", { stacks: 0 });

/** What a step of the combo reads: the swings landed and the blows taken
 *  so far, as the sword and the hurt count them. */
export interface ComboStepOptions {
    landed: number;
    hurts: number;
    deltaSeconds: number;
}

/** Steps `combo`: a stack for each swing that landed since the last step,
 *  a killing one too, all of them lost to a blow taken, else the moment
 *  running down. */
export function stepCombo(combo: ComboState, options: ComboStepOptions) {
    if (options.hurts !== combo.hurts) {
        combo.hurts = options.hurts;
        combo.landed = options.landed;
        if (combo.stacks > 0) combo.breaks += 1;
        combo.stacks = 0;
        combo.secondsLeft = 0;
        return;
    }
    if (options.landed !== combo.landed) {
        combo.stacks = capStacks(
            combo.stacks + Math.max(0, options.landed - combo.landed),
        );
        combo.landed = options.landed;
        combo.secondsLeft = comboTuning.stackSeconds;
        return;
    }
    if (combo.stacks === 0) return;
    combo.secondsLeft = Math.max(0, combo.secondsLeft - options.deltaSeconds);
    if (combo.secondsLeft > 1e-6) return;
    combo.secondsLeft = 0;
    combo.stacks = 0;
    combo.runOuts += 1;
}

/** The finisher's level at `stacks`: 0 below the first, up to 3. */
export const readComboLevel = (stacks: number) =>
    Math.min(
        comboTuning.levels,
        Math.floor(stacks / Math.max(1, comboTuning.levelStacks)),
    );

/** The share `stacks` add to every hit's damage, to the ceiling. */
export const readDamageBonus = (stacks: number) =>
    Math.min(comboTuning.damageCeiling, stacks * comboTuning.damagePerStack);

/** `damage` with the bonus `stacks` add, in whole points, so health
 *  stays whole. From white's full count on it is at least a point more,
 *  where the bonus alone would round a 3 or 4 point cut back to itself. */
export function measureComboDamage(damage: number, stacks: number) {
    const bonused = Math.round(damage * (1 + readDamageBonus(stacks)));
    return stacks > 0 && stacks >= comboTuning.levelStacks - 1
        ? Math.max(bonused, Math.round(damage) + 1)
        : bonused;
}

/** A hit's damage from `swing` with `stacks` held, as the finisher at
 *  `level` deals it: whole points, so health stays whole. */
export function measureHitDamage(swing: Swing, stacks: number, level = 0) {
    const empowered = 1 + level * comboTuning.finisherDamagePerLevel;
    return measureComboDamage(swing.damage * empowered, stacks);
}

//  Devil May Cry's rank warms as it climbs, and Arkham's count turns
//  yellow when its special is ready: here each level has its colour, gold,
//  then ember, then violet, which the count, its bar, the sword's glow, the
//  slash and the numbers share.
/** Each level's colour, from none to the third. */
export const comboColors = ["#fff4d6", "#ffd75a", "#ff8a3c", "#c98bff"];

/** How much farther the finisher at `level` knocks a monster. */
export const readKnockbackScale = (level: number) =>
    1 + level * comboTuning.knockbackPerLevel;
