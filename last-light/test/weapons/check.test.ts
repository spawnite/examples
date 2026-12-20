// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    createQuery,
    HealthTrait,
    TransformTrait,
} from "@spawnite/engine/core";
import { sendCommand } from "@spawnite/engine";
import {
    DeepDenTrait,
    DeepShadeState,
    DeepShadeTrait,
} from "../../src/deep/population";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { shadeDamage } from "../../src/night/claw";
import { ShadeNoticeTrait } from "../../src/night/shades";
import { setCreatorClaim } from "@spawnite/engine/testing";
import { countItem } from "@spawnite/engine/inventory";
import { GunCheckStage, WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { placeStandIn, stages, StandInTrait } from "../../src/weapons/check";
import { designMapValley } from "../../src/lantern/valley";
import { openDeepNight } from "../deep/nightScene";

//  The play check's gun stages stand on the valley, the game's map: the
//  woodsman and every stand-in on the open plaza round the Pine, where
//  `test/pine/fortWays.test.ts` casts each lane clear of the fort. The
//  strike stage stands where its Deep common hunts, on the forest edge.

/** The stages the guns' play check reads on the valley. */
const gunStages = [
    stages[GunCheckStage.StartRim],
    stages[GunCheckStage.RevolverRim],
    stages[GunCheckStage.RifleRange],
    stages[GunCheckStage.NightRim],
];

/** Metres from the Pine to `place`, on the ground. */
function fromPine(place: { x: number; z: number }) {
    return Math.hypot(
        place.x - designMapValley.pine.x,
        place.z - designMapValley.pine.z,
    );
}

describe("the play check's stages", () => {
    it("stand the woodsman and every stand-in on the valley's plaza", () => {
        for (const stage of gunStages) {
            expect(fromPine(stage.at)).toBeLessThanOrEqual(
                designMapValley.plazaRadius,
            );
            for (const standIn of stage.standIns)
                expect(
                    fromPine(placeStandIn(stage, standIn)),
                ).toBeLessThanOrEqual(designMapValley.plazaRadius);
        }
    });

    it("stand each stand-in its distance ahead along the stage's facing", () => {
        const stage = stages[GunCheckStage.RifleRange];
        for (const standIn of stage.standIns) {
            const place = placeStandIn(stage, standIn);
            const metres = Math.hypot(
                place.x - stage.at.x,
                place.z - stage.at.z,
            );
            expect(metres).toBeCloseTo(
                Math.hypot(standIn.ahead, standIn.right),
                5,
            );
        }
    });
});

//  The play check's strike stage: a common that notices the player, comes,
//  winds up and strikes, so its attack is shot in the game.

const standIns = createQuery(StandInTrait, DeepShadeTrait, TransformTrait);

it("stands a common that notices the player, comes on and strikes", async () => {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds + 60,
        map: "forest-edge",
    });
    const { player, character } = scene.join("ada", 0, 0);
    setCreatorClaim(scene.world, player, true);
    scene.step(0.5);
    const standing = sendCommand(scene.world, arms.commands.standCheck, {
        stage: GunCheckStage.ShadeStrike,
    });
    scene.step(0.1);
    expect(await standing).toMatchObject({ status: "accepted" });
    const [common] = scene.world.query(standIns);
    if (!common) throw new Error("The stage stood no common.");
    const health = () => character.get(HealthTrait)?.current ?? 0;
    const before = health();
    scene.step(4);
    expect(common.get(ShadeNoticeTrait)?.atSeconds).toBeGreaterThan(0);
    expect(common.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Chasing);
    expect(before - health()).toBeGreaterThanOrEqual(shadeDamage);
}, 30_000);

it("clears the common and its den with the next stage", async () => {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds + 60,
        map: "forest-edge",
    });
    const { player } = scene.join("ada", 0, 0);
    setCreatorClaim(scene.world, player, true);
    scene.step(0.5);
    for (const stage of [GunCheckStage.ShadeStrike, GunCheckStage.Clear]) {
        const standing = sendCommand(scene.world, arms.commands.standCheck, {
            stage,
        });
        scene.step(0.1);
        expect(await standing).toMatchObject({ status: "accepted" });
        if (stage === GunCheckStage.ShadeStrike)
            expect(scene.world.query(standIns)).toHaveLength(1);
    }
    expect(scene.world.query(standIns)).toHaveLength(0);
    expect(scene.world.query(createQuery(DeepDenTrait))).toHaveLength(0);
}, 30_000);

it("arms the double action at the revolver's band-2 stage and the start revolver at every other, never both", async () => {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds + 60,
        map: "forest-edge",
    });
    const { player, character } = scene.join("ada", 0, 0);
    setCreatorClaim(scene.world, player, true);
    scene.step(0.5);
    const revolvers = () => ({
        start: countItem(character, WeaponId.Revolver),
        doubleAction: countItem(character, WeaponId.DoubleActionRevolver),
    });
    for (const { stage, start, doubleAction } of [
        { stage: GunCheckStage.RevolverRim, start: 0, doubleAction: 1 },
        { stage: GunCheckStage.StartRim, start: 1, doubleAction: 0 },
    ]) {
        const standing = sendCommand(scene.world, arms.commands.standCheck, {
            stage,
        });
        scene.step(0.1);
        expect(await standing).toMatchObject({ status: "accepted" });
        expect(revolvers(), stage).toEqual({ start, doubleAction });
        expect(countItem(character, WeaponId.SingleShotRifle), stage).toBe(1);
    }
}, 30_000);
