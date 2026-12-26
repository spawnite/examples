import { expect } from "vitest";
import {
    findCharacter,
    HealthTrait,
    holdInput,
    readTrait,
    requireAuthority,
    stepSeconds,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import {
    HayknotTrait,
    HayknotVariant,
    type HayknotAct,
} from "../../src/combat/hayknots";
import { HurtTrait, swordplay } from "../../src/combat/swordplay";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { readMarkerWords } from "../../src/farm/dodgeCue";
import { DodgeShowingTrait } from "../../src/farm/dodgeShowing";
import { AxePulledTrait, FelledOaksTrait } from "../../src/farm/gladeGoals";
import { readGuideStep } from "../../src/farm/guide";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { GuideMoment, MomentsTrait } from "../../src/farm/momentState";
import { PostTrainingTrait } from "../../src/farm/postTraining";
import { Glade } from "../../src/scenes/Glade";
import { loadFarmWorld, readPosition } from "./farmyard";
import { setTrait } from "../writes";

export const tick = 1 / 60;

/** What `openGladeAtDummy` takes: whether the post's string is landed and
 *  rested, and whether the dog has shown the dodge already. */
interface GladeOptions {
    isPostLanded?: boolean;
    hasShown?: boolean;
}

/** A new glade with the sword made, its dummy the guide's goal once the
 *  post's string is landed, and the dog's first showing behind it unless
 *  `hasShown` is false. */
export async function openGladeAtDummy(
    scene: Scene,
    { isPostLanded = true, hasShown = true }: GladeOptions = {},
) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    setTrait(authority, world, AxePulledTrait, { isPulled: true });
    setTrait(authority, world, FelledOaksTrait, { count: 3 });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    setTrait(authority, world, DodgeShowingTrait, { isOwed: !hasShown });
    //  The player has read the lesson's thought.
    setTrait(authority, world, MomentsTrait, {
        done: [
            ...(world.get(MomentsTrait)?.done ?? []),
            GuideMoment.ThoughtDodgeDummy,
        ],
    });
    if (isPostLanded)
        setTrait(authority, world, PostTrainingTrait, {
            chainCuts: 3,
            isComboLanded: true,
        });
    stepSeconds(farm, 1);
    const character =
        findCharacter(world, player) ?? expect.unreachable("no character");
    const dummy =
        [...world.query(HayknotTrait)].find(
            (knot: Entity) =>
                knot.get(HayknotTrait)?.variant === HayknotVariant.Dummy,
        ) ?? expect.unreachable("no dummy");
    return { farm, session, character, dummy };
}

export type Yard = Awaited<ReturnType<typeof openGladeAtDummy>>;

/** Stands the character `metres` before the dummy along the way it
 *  faces, at rest. */
export function standBefore({ farm, character, dummy }: Yard, metres: number) {
    const at = readPosition(dummy);
    const knot = readTrait(dummy, HayknotTrait);
    teleport(requireAuthority(farm.world), character, {
        position: {
            x: at.x + (knot?.facingX ?? 0) * metres,
            y: at.y + 0.2,
            z: at.z + (knot?.facingZ ?? 0) * metres,
        },
        keepVelocity: false,
    });
}

export const readAct = ({ dummy }: Yard) => readTrait(dummy, HayknotTrait)?.act;

/** Steps a tick at a time until the dummy reaches `act`. */
export function stepUntilAct(yard: Yard, act: HayknotAct) {
    for (let elapsed = 0; elapsed < 5; elapsed += tick) {
        if (readAct(yard) === act) return;
        stepSeconds(yard.farm, tick);
    }
    expect.unreachable(`the dummy never reached ${act}`);
}

/** One click aimed at the dummy from where the character stands, then
 *  `afterSeconds` stepped. */
export function swingAtDummy(
    { farm, character, dummy }: Yard,
    afterSeconds = 0.3,
) {
    const from = readPosition(character);
    const at = readPosition(dummy);
    const east = at.x - from.x;
    const south = at.z - from.z;
    const length = Math.hypot(east, south);
    //  The aim's y runs up the screen, against z.
    holdInput(farm, swordplay.inputs.aim, {
        x: east / length,
        y: -south / length,
    });
    holdInput(farm, swordplay.inputs.attack, true);
    stepSeconds(farm, tick);
    holdInput(farm, swordplay.inputs.attack, false);
    stepSeconds(farm, afterSeconds);
}

export const readHealth = (character: Entity) =>
    readTrait(character, HealthTrait)?.current;

export const readHurts = (character: Entity) =>
    readTrait(character, HurtTrait)?.count ?? 0;

export const readTells = ({ dummy }: Yard) =>
    readTrait(dummy, HayknotTrait)?.tells ?? 0;

/** The words the guide's marker says now. */
export const readWords = ({ farm }: Yard) =>
    readMarkerWords(farm.world, readGuideStep(farm.world));
