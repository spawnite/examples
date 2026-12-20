import { expect } from "vitest";
import {
    readTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    HayknotAct,
    HayknotTrait,
    HayknotVariant,
    hayknotVariants,
} from "../../src/combat/hayknots";
import { dodgeCues } from "../../src/farm/dodgeCue";
import {
    DodgeShowingTrait,
    readShowingPlace,
    ShowingAct,
    showingTuning,
} from "../../src/farm/dodgeShowing";
import { dogLines, readDogLine } from "../../src/farm/dogLines";
import { DummyTrainingTrait } from "../../src/farm/dummyTraining";
import {
    openGladeAtDummy,
    readAct,
    readHurts,
    readTells,
    readWords,
    standBefore,
    stepUntilAct,
    swingAtDummy,
    tick,
    type Yard,
} from "./dummyYard";
import { it, readPosition } from "./farmyard";

const readShowing = ({ farm }: Yard) =>
    farm.world.get(DodgeShowingTrait)?.act ?? expect.unreachable("no showing");

const isLessonWon = ({ farm }: Yard) =>
    !!farm.world.get(DummyTrainingTrait)?.isDodgeLanded;

/** Steps a tick at a time until the dog is at `act`. */
function stepUntilShowing(yard: Yard, act: ShowingAct) {
    for (let elapsed = 0; elapsed < 8; elapsed += tick) {
        if (readShowing(yard) === act) return;
        stepSeconds(yard.farm, tick);
    }
    expect.unreachable(`the dog never reached ${act}`);
}

/** Metres from the dummy's middle to the dog. */
function readDogMetres({ farm, dummy }: Yard) {
    const dog = readShowingPlace(farm.world) ?? expect.unreachable("no dog");
    const at = readPosition(dummy);
    return Math.hypot(dog.x - at.x, dog.z - at.z);
}

/** Lets the dummy swing at the player `swings` times, who stands in
 *  each and is hit. */
function letSwingsPass(yard: Yard, swings: number) {
    for (let swing = 1; swing <= swings; swing += 1) {
        expect(readShowing(yard)).toBe(ShowingAct.None);
        standBefore(yard, 1.4);
        stepUntilAct(yard, HayknotAct.Recover);
        stepUntilAct(yard, HayknotAct.Idle);
    }
    stepSeconds(yard.farm, tick * 2);
}

const { reach } = hayknotVariants[HayknotVariant.Dummy];

it("shows the dodge once as the player first comes near, out of the mark before the dummy's own swing lands", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { hasShown: false });
    standBefore(yard, 8);
    stepSeconds(yard.farm, 2);
    expect(readShowing(yard)).toBe(ShowingAct.None);

    standBefore(yard, 5);
    stepUntilShowing(yard, ShowingAct.Dare);
    stepUntilAct(yard, HayknotAct.Tell);
    expect(readDogMetres(yard)).toBeLessThan(reach);
    stepUntilAct(yard, HayknotAct.Lash);
    expect(readDogMetres(yard)).toBeGreaterThan(reach + 0.4);
    //  It swung at the dog, which stands west of it.
    expect(readTrait(yard.dummy, HayknotTrait)?.facingX).toBeCloseTo(-1);

    stepUntilShowing(yard, ShowingAct.None);
    expect(readDogMetres(yard)).toBeCloseTo(showingTuning.sitAt);
    stepSeconds(yard.farm, 10);
    expect(readShowing(yard)).toBe(ShowingAct.None);
    expect(readTells(yard)).toBe(1);
}, 60_000);

it("never strikes or credits a player who stands in the swing it shows, and leaves the marker wordless", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { hasShown: false });
    standBefore(yard, 5);
    stepUntilShowing(yard, ShowingAct.Dare);
    stepUntilAct(yard, HayknotAct.Tell);
    expect(readWords(yard)).toBeNull();
    standBefore(yard, 1.2);
    stepUntilAct(yard, HayknotAct.Recover);
    expect(readHurts(yard.character)).toBe(0);

    swingAtDummy(yard);
    expect(readTrait(yard.dummy, HayknotTrait)?.hits).toBeGreaterThan(0);
    expect(isLessonWon(yard)).toBe(false);
}, 60_000);

it("clears out for a player who steps in and strikes, whose own dodge then counts", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { hasShown: false });
    standBefore(yard, 1.4);
    stepUntilShowing(yard, ShowingAct.Call);
    swingAtDummy(yard);
    expect([ShowingAct.RunOut, ShowingAct.None]).toContain(readShowing(yard));

    stepUntilAct(yard, HayknotAct.Tell);
    expect(readWords(yard)).toBe(dodgeCues.stepAway);
    standBefore(yard, 3.5);
    stepUntilAct(yard, HayknotAct.Recover);
    stepSeconds(yard.farm, tick);
    expect(isLessonWon(yard)).toBe(true);
}, 60_000);

it("shows it again after three swings the player did not answer, and never once the lesson is won", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    letSwingsPass(yard, showingTuning.swingsToRepeat);
    expect(readShowing(yard)).toBe(ShowingAct.Call);
    stepUntilShowing(yard, ShowingAct.None);
    expect(yard.farm.world.get(DodgeShowingTrait)?.failedSwings).toBe(0);

    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, DodgeShowingTrait, {
        failedSwings: showingTuning.swingsToRepeat,
    });
    setTrait(requireAuthority(world), world, DummyTrainingTrait, {
        isDodgeLanded: true,
        restSeconds: 0,
    });
    stepSeconds(yard.farm, 5);
    expect(readShowing(yard)).toBe(ShowingAct.None);
    expect(readAct(yard)).toBe(HayknotAct.Idle);
}, 60_000);

it.for([1.4, 4])(
    "hands the turn over before the dummy swings at a player %s m off, whose own warning then stands alone",
    { timeout: 60_000 },
    async (metres, { scene }) => {
        const yard = await openGladeAtDummy(scene, { hasShown: false });
        standBefore(yard, 5);
        stepUntilShowing(yard, ShowingAct.Watch);
        standBefore(yard, metres);
        stepUntilShowing(yard, ShowingAct.HandOver);
        expect(readAct(yard)).toBe(HayknotAct.Idle);
        const line = readDogLine(yard.farm.world);
        expect(line && dogLines[line]).toBe(dogLines.nowYou);
        stepSeconds(yard.farm, showingTuning.handOverSeconds - 0.1);
        expect(readTells(yard)).toBe(1);

        stepUntilShowing(yard, ShowingAct.None);
        standBefore(yard, 1.4);
        stepUntilAct(yard, HayknotAct.Tell);
        expect(readShowing(yard)).toBe(ShowingAct.None);
        expect(readWords(yard)).toBe(dodgeCues.stepAway);
    },
);

it("owes a showing cut short before the hop until the player has walked off and come back, the first and a repeat", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { hasShown: false });
    const cutShort = () => {
        standBefore(yard, 1.4);
        stepUntilShowing(yard, ShowingAct.RunIn);
        swingAtDummy(yard);
        stepUntilAct(yard, HayknotAct.Recover);
        standBefore(yard, 4);
        stepSeconds(yard.farm, 4);
        expect(readShowing(yard)).toBe(ShowingAct.None);
        standBefore(yard, 8);
        stepSeconds(yard.farm, 1);
        standBefore(yard, 4);
        stepUntilShowing(yard, ShowingAct.Call);
    };
    cutShort();
    stepUntilShowing(yard, ShowingAct.HandOver);
    stepUntilShowing(yard, ShowingAct.None);

    letSwingsPass(yard, showingTuning.swingsToRepeat);
    cutShort();
}, 60_000);

it("owes nothing once the hop has landed, though the player strikes as the turn is handed over", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { hasShown: false });
    standBefore(yard, 1.4);
    stepUntilShowing(yard, ShowingAct.HandOver);
    swingAtDummy(yard);
    expect(readShowing(yard)).toBe(ShowingAct.None);
    standBefore(yard, 8);
    stepSeconds(yard.farm, 1);
    standBefore(yard, 4);
    stepSeconds(yard.farm, 4);
    expect(readShowing(yard)).toBe(ShowingAct.None);
}, 60_000);

it("owes a showing the player walked away from before the hop, and none they left after it", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { hasShown: false });
    standBefore(yard, 5);
    stepUntilShowing(yard, ShowingAct.RunIn);
    standBefore(yard, 12);
    stepSeconds(yard.farm, 6);
    expect(readShowing(yard)).toBe(ShowingAct.None);
    expect(readTells(yard)).toBe(0);

    standBefore(yard, 5);
    stepUntilShowing(yard, ShowingAct.Watch);
    standBefore(yard, 12);
    stepSeconds(yard.farm, 6);
    standBefore(yard, 5);
    stepSeconds(yard.farm, 2);
    expect(readShowing(yard)).toBe(ShowingAct.None);
}, 60_000);
