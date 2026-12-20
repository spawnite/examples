import { preloadSound } from "@spawnite/engine";
import {
    axeChop1,
    axeChop2,
    axeChop3,
    hammerKnock,
} from "@spawnite/assets/sounds";
import { isStruckStone } from "./bite";
import { NodeKind } from "./resources";

//  What a hit on a node sounds like from its bite. A chop draws one of
//  several takes at a pitch drawn anew each blow, so successive hits on
//  one tree never repeat one sample. The felling blow adds the trunk's
//  thud and a crack of fibres (see axe-felling-blow in the catalog),
//  so the last chop stands out as it does in Valheim. A pick's
//  strike sounds like the stone it strikes, and its last blow as the rock
//  giving way (`scripts/sounds/pick_sounds.py`).

/** An axe's bite into a trunk: its takes, one drawn at random. */
export const chopSounds: readonly string[] = [axeChop1, axeChop2, axeChop3];
/** The pitch a chop plays at, drawn from this range each blow. */
export const chopPitch = [0.95, 1.05] as const;
/** The blow that fells a tree: the bite, a thud and a crack. */
export const fellingChopSounds: readonly string[] = [
    "/assets/sounds/axe-felling-blow.mp3",
];
export const fellingChopPitch = [0.96, 1.02] as const;

/** The pick on ore: steel on banded rock, a short ring. */
export const oreStrikeSounds: readonly string[] = [1, 2, 3, 4].map(
    (take) => `/assets/sounds/pick-ore-${take}.mp3`,
);
/** The blow that breaks the ore: a heavier strike and the rock falling in. */
export const oreBreakSounds: readonly string[] = [
    "/assets/sounds/pick-ore-break.mp3",
];
/** The pick on a sulfur vein: a brittle crust, its ring damped, crumbling. */
export const sulfurStrikeSounds: readonly string[] = [1, 2, 3].map(
    (take) => `/assets/sounds/pick-sulfur-${take}.mp3`,
);
/** The blow that breaks the vein: the crust caving in. */
export const sulfurBreakSounds: readonly string[] = [
    "/assets/sounds/pick-sulfur-break.mp3",
];
/** The pitch a stone strike or break plays at, drawn from this range. */
export const stoneStrikePitch = [0.95, 1.05] as const;
/** The pick on bare rock that is no node, such as a granite boulder: steel
 *  on hard stone, as on ore. */
export const dryStoneSounds = oreStrikeSounds;

preloadSound(
    [
        ...chopSounds,
        ...fellingChopSounds,
        ...oreStrikeSounds,
        ...oreBreakSounds,
        ...sulfurStrikeSounds,
        ...sulfurBreakSounds,
        hammerKnock,
    ],
    { placed: true },
);

/** The sound a hit on a node of `kind` plays: a chop for a trunk, the
 *  felling blow's for the one that fells it, and the stone's own strike or
 *  break for a rock. */
export function readHitSound({
    kind,
    isLast,
}: {
    kind: NodeKind;
    isLast: boolean;
}): { url: string | readonly string[]; pitch?: readonly [number, number] } {
    if (isStruckStone(kind)) {
        const isSulfur = kind === NodeKind.SulfurVein;
        const url = isLast
            ? isSulfur
                ? sulfurBreakSounds
                : oreBreakSounds
            : isSulfur
              ? sulfurStrikeSounds
              : oreStrikeSounds;
        return { url, pitch: stoneStrikePitch };
    }
    return isLast
        ? { url: fellingChopSounds, pitch: fellingChopPitch }
        : { url: chopSounds, pitch: chopPitch };
}
