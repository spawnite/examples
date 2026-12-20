import { act } from "react";
import { expect } from "vitest";
import {
    HealthTrait,
    OneShotClipTrait,
    readTrait,
    TransformTrait,
    type Position,
} from "@spawnite/engine";
import {
    findCharacter,
    holdInput,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import {
    BreakingDummyTrait,
    damageStages,
    dummyMendSeconds,
} from "../../src/farm/dummyBreaking";
import { swordplay, TrainingPostTrait } from "../../src/combat/swordplay";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { AxePulledTrait, FelledOaksTrait } from "../../src/farm/gladeGoals";
import { GuideStep, readGuideStep } from "../../src/farm/guide";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { postChain, readPostTraining } from "../../src/farm/postTraining";
import { StruckTrait } from "../../src/kits/diorama-village/struck";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld, openResumedFarm, readRecord } from "./farmyard";

const [postX, postY, postZ] = gladePlaces.trainingPost;
/** A stand south of the dummy, within the opening cut's reach. */
const southOfDummy: Position = [postX, postY, postZ + 1.4];

/** Seconds between presses: inside the chain's window, and past it. */
const fastGap = 0.2;
const slowGap = 0.9;

type Resumed = Awaited<ReturnType<typeof openResumedFarm>>;
type Yard = Pick<Resumed, "farm" | "character" | "session">;

/** Stands the character south of the dummy and lets it settle. */
async function standAtDummy({ farm, character }: Yard) {
    const [x, y, z] = southOfDummy;
    teleport(requireAuthority(farm.world), character, {
        position: { x, y, z },
        keepVelocity: false,
    });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
}

/** A new glade at the sword's lesson, the character before the dummy. */
async function openLesson(scene: Scene): Promise<Yard> {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    setTrait(authority, world, AxePulledTrait, { isPulled: true });
    setTrait(authority, world, FelledOaksTrait, { count: 3 });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    stepSeconds(farm, 1);
    const character =
        findCharacter(world, player) ?? expect.unreachable("no character");
    const yard = { farm, character, session };
    await standAtDummy(yard);
    return yard;
}

/** One press of the left button aimed at the dummy, then the seconds to
 *  the next. */
function swing({ farm }: Yard, seconds: number) {
    holdInput(farm, swordplay.inputs.aim, { x: 0, y: 1 });
    holdInput(farm, swordplay.inputs.attack, true);
    stepSeconds(farm, 0.05);
    holdInput(farm, swordplay.inputs.attack, false);
    stepSeconds(farm, seconds);
}

const landString = (yard: Yard) =>
    postChain.forEach(() => swing(yard, fastGap));

const findDummy = ({ farm }: Yard) =>
    farm.world.queryFirst(TrainingPostTrait) ?? expect.unreachable("no dummy");

const readDamage = (yard: Yard) => {
    const { stage, isBroken, hits } =
        readTrait(findDummy(yard), StruckTrait) ??
        expect.unreachable("the dummy takes no damage");
    return { stage, isBroken, hits };
};

it("loses a piece at each cut that lands, and stands at its last stage until the string lands", async ({
    scene,
}) => {
    const yard = await openLesson(scene);
    expect(readDamage(yard).stage).toBe(0);

    const stages: number[] = [];
    for (let press = 0; press < damageStages + 2; press += 1) {
        swing(yard, slowGap);
        stages.push(readDamage(yard).stage);
    }

    expect(stages).toEqual([1, 2, 3, 4, 4, 4]);
    expect(readDamage(yard).isBroken).toBe(false);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.TrainPost);
}, 60_000);

it.for([0, 1, 2, 3, 4])(
    "bursts and ends the lesson at the string's last cut from stage %i",
    { timeout: 60_000 },
    async (stage, { scene }) => {
        const yard = await openLesson(scene);
        for (let cut = 0; cut < stage; cut += 1) swing(yard, slowGap);
        expect(readDamage(yard).stage).toBe(stage);

        swing(yard, fastGap);
        expect(readDamage(yard).stage).toBe(Math.min(stage + 1, damageStages));
        swing(yard, fastGap);
        expect(readDamage(yard).isBroken).toBe(false);
        swing(yard, fastGap);

        expect(readDamage(yard).isBroken).toBe(true);
        expect(readPostTraining(yard.farm.world).isComboLanded).toBe(true);
        stepSeconds(yard.farm, dummyMendSeconds + 0.5);
        expect(readDamage(yard).isBroken).toBe(true);
        expect(readGuideStep(yard.farm.world)).toBe(GuideStep.DodgeDummy);
    },
);

it("jolts its heap at every cut with no piece left to lose, but the one that bursts it", async ({
    scene,
}) => {
    const yard = await openLesson(scene);
    const readJolts = () =>
        readTrait(findDummy(yard), OneShotClipTrait)?.plays ?? 0;
    for (let cut = 0; cut < damageStages; cut += 1) swing(yard, slowGap);
    expect(readJolts()).toBe(0);

    swing(yard, slowGap);
    expect(readJolts()).toBe(1);
    swing(yard, slowGap);
    expect(readJolts()).toBe(2);
    expect(readTrait(findDummy(yard), OneShotClipTrait)?.name).toBe("jolt");

    landString(yard);
    expect(readDamage(yard).isBroken).toBe(true);
    expect(readJolts()).toBe(4);
}, 60_000);

it("pulls itself together once a string has lapsed, and the lesson goes on", async ({
    scene,
}) => {
    const yard = await openLesson(scene);
    swing(yard, fastGap);
    swing(yard, fastGap);
    const { chainCuts } = readPostTraining(yard.farm.world);
    expect(readDamage(yard).stage).toBe(2);

    stepSeconds(yard.farm, dummyMendSeconds - 0.5);
    expect(readDamage(yard).stage).toBe(2);
    stepSeconds(yard.farm, 0.5);

    expect(readDamage(yard).stage).toBe(0);
    expect(readPostTraining(yard.farm.world).chainCuts).toBe(chainCuts);
    landString(yard);
    expect(readDamage(yard).isBroken).toBe(true);
}, 60_000);

it("stands whole after a reload mid-lesson, and a string still ends it", async ({
    scene,
}) => {
    const yard = await openLesson(scene);
    swing(yard, slowGap);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const back = await openResumedFarm(scene, record);
    expect(readDamage(back)).toEqual({ stage: 0, isBroken: false, hits: 0 });
    expect(readPostTraining(back.farm.world).chainCuts).toBe(1);
    await standAtDummy(back);
    landString(back);

    expect(readDamage(back).isBroken).toBe(true);
    expect(readPostTraining(back.farm.world).isComboLanded).toBe(true);
}, 60_000);

it("lies broken, with no cut on it, after a reload past the lesson", async ({
    scene,
}) => {
    const yard = await openLesson(scene);
    landString(yard);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const back = await openResumedFarm(scene, record);

    expect(readDamage(back)).toMatchObject({ isBroken: true, hits: 0 });
}, 60_000);

it("never strikes back, at any stage or while it mends", async ({ scene }) => {
    const yard = await openLesson(scene);
    const readPlayer = () => ({
        health: readTrait(yard.character, HealthTrait)?.current,
        at: yard.character.get(TransformTrait)?.position.clone(),
    });
    setTrait(
        requireAuthority(yard.farm.world),
        findDummy(yard),
        BreakingDummyTrait,
        { mendSeconds: dummyMendSeconds },
    );
    const before = readPlayer();
    for (let stage = damageStages; stage >= 0; stage -= 1) {
        setTrait(
            requireAuthority(yard.farm.world),
            findDummy(yard),
            StruckTrait,
            { stage },
        );
        stepSeconds(yard.farm, dummyMendSeconds + 1);
    }

    const after = readPlayer();
    expect(after.health).toBe(before.health);
    expect(
        after.at?.distanceTo(before.at ?? expect.unreachable("no place")),
    ).toBeLessThan(0.01);
}, 60_000);
