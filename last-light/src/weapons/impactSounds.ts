import { Color, type ColorRepresentation } from "three";
import {
    defineSoundConcurrency,
    SurfaceType,
    type SurfaceImpact,
} from "@spawnite/engine";
import {
    impactDirt1,
    impactDirt2,
    impactDirt3,
    impactFoliage1,
    impactFoliage2,
    impactRock1,
    impactRock2,
    impactRock3,
    impactWood1,
    impactWood2,
    impactWood3,
} from "@spawnite/assets/sounds";
import { coredKinds, shadeImpacts } from "../effects/shadeBursts";
import { groundShotDust } from "../effects/effectFiles";
import { shadeSurfaces } from "../night/shades";

//  A shot's strike heard where it lands, on the engine's bursts: Hunt:
//  Showdown sounds a hit on wood, stone and earth apart, and Arc Raiders a
//  crack on hard cover (from memory, both; the gameplay video's mix hid
//  them). A placed sound falls by the inverse of its distance, 20 dB at
//  10 m, so each plays over its file's level to stand over the report's
//  tail there: a starting value for the play check.

/** The volume each strike plays at, drawn between the two in decibels. */
const strikeVolume: [number, number] = [1.5, 2];

/** A shot's dust on a ground or a rock of `color`, the engine's tints. */
const groundBurst = (color: ColorRepresentation) => [
    { effect: groundShotDust, color },
];

/** The ground's strike, on every ground the forest's paint names, its dust
 *  tinted as the engine tints that ground's. */
const ground = (color: ColorRepresentation): Partial<SurfaceImpact> => ({
    sounds: [impactDirt1, impactDirt2, impactDirt3],
    volume: strikeVolume,
    bursts: groundBurst(color),
});

/** The wounds of a volley: four at once, the farthest stopped first, and
 *  under every other sound's default rank of 1, so where the page's voices
 *  run out a wound gives way to a creature's call or a confirm, never the
 *  other way round. */
export const ashenWounds = defineSoundConcurrency({
    name: "ashen wounds",
    maxCount: 4,
    priority: 0,
});

/** A shot's crack where it strikes an Ashen's body: the wood strikes
 *  pitched down, dry and short, as charcoal splits. Played at the contact
 *  on the shooter's own frame, under the creature's voice, which follows
 *  from the room. Estimates for the play check. */
const ashenBodyWound: Partial<SurfaceImpact> = {
    sounds: [impactWood1, impactWood2, impactWood3],
    pitch: [0.78, 0.86],
    volume: [1, 1.25],
    concurrency: ashenWounds,
};

/** A shot's snap where it strikes an Ashen's head, the weak spot: two of
 *  the wood strikes pitched up, a higher and brighter crack than the
 *  body's, beside the gold. */
const ashenHeadWound: Partial<SurfaceImpact> = {
    sounds: [impactWood1, impactWood2],
    pitch: [1.4, 1.55],
    volume: [1.1, 1.35],
    concurrency: ashenWounds,
};

/** The Ashen whose wounds sound: those a hit throws its core and ash off. */
const woundedKinds = [...coredKinds];

/** Each creature's own burst, with its wound's sound on the Ashen. */
function createCreatureImpacts() {
    const surfaces: Record<string, Partial<SurfaceImpact>> = {
        ...shadeImpacts,
    };
    for (const kind of woundedKinds) {
        const { body, core } = shadeSurfaces[kind];
        surfaces[body] = { ...shadeImpacts[body], ...ashenBodyWound };
        if (core) surfaces[core] = { ...shadeImpacts[core], ...ashenHeadWound };
    }
    return surfaces;
}

/** What a shot sounds on each surface it meets, over the engine's
 *  bursts, and each creature's own burst, for the scene's `<Impacts>`. */
export const shotImpacts: Readonly<
    Partial<Record<string, Partial<SurfaceImpact>>>
> = {
    [SurfaceType.Wood]: {
        sounds: [impactWood1, impactWood2, impactWood3],
        volume: strikeVolume,
    },
    //  One take in three is a ricochet's whine.
    [SurfaceType.Rock]: {
        sounds: [impactRock1, impactRock2, impactRock3],
        volume: strikeVolume,
        bursts: groundBurst("#b4aea4"),
    },
    [SurfaceType.Dirt]: ground("#a07c55"),
    [SurfaceType.Grass]: ground(new Color(1.3, 1.12, 0.82)),
    [SurfaceType.Mud]: ground("#6a5238"),
    [SurfaceType.Gravel]: ground("#aaa49a"),
    //  Its files sit 6 dB under the rest, as leaves are the softest.
    [SurfaceType.Foliage]: {
        sounds: [impactFoliage1, impactFoliage2],
        volume: strikeVolume,
    },
    ...createCreatureImpacts(),
};
