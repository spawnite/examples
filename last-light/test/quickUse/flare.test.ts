// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    CommandStatus,
    findCommandResult,
    ItemInHandTrait,
    Refusal,
    requireAuthority,
    setTrait,
    teleport,
    writeCommand,
    type PlayerEntity,
    type Entity,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { LanternTrait, readLightRadius } from "../../src/lantern/lantern";
import {
    cycleSeconds,
    NightPhase,
    nightSeconds,
    readNightClock,
} from "../../src/night/clock";
import { arenaPastRim } from "../../src/night/table";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { flaresPerNight, SiegeTrait } from "../../src/night/siege";
import { countFlares } from "../../src/quickUse/flare";
import {
    flareThrowSeconds,
    noQuickShown,
    QuickItem,
    readQuickItemInHand,
    readQuickShownOf,
} from "../../src/quickUse/quickHand";
import { quickUse } from "../../src/quickUse/quickUse.plugin";
import { WeaponId } from "../../src/weapons/arms";
import { setTestGroup } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight, stepPastReady, type NightScene } from "../night/scene";
import { writeUse } from "./use";
import { writeStart } from "../night/startNight";

//  The flare in hand: one of the night's two, at hand only inside the light
//  of a home whose night is fought, and thrown at the end of a short hold.

const nightStart = cycleSeconds - nightSeconds;

/** Ada's keeper by the fixture's lantern, its night rung at `second` of the
 *  day's cycle and in its lead. */
async function openRungNight(second = nightStart + 1) {
    const night = await openNight({ second });
    const { player, character } = joinKeeper(night.world, {
        name: "ada",
        position: new Vector3(2, 0, 0),
    });
    night.step(0.5);
    writeStart(night.world, player);
    night.step(0.1);
    return { night, player, character };
}

/** Takes the flare in hand, or takes it and starts its use, and steps a
 *  tenth of a second. */
function order(
    night: NightScene,
    player: PlayerEntity,
    character: Entity,
    press: "take" | "use",
) {
    const sent =
        press === "use"
            ? writeUse(night.world, { player, character }, QuickItem.Flare)
            : writeCommand(requireAuthority(night.world), player, {
                  command: quickUse.commands.take,
                  payload: { item: QuickItem.Flare },
                  entity: character,
              });
    night.step(0.1);
    return findCommandResult(night.world, player, sent);
}

const readFlares = (night: NightScene) =>
    night.world.queryFirst(SiegeTrait)?.get(SiegeTrait)?.flares;

describe("the flare in hand", () => {
    it("is at hand only while the night is fought, and not in its bell's lead", async () => {
        const { night, player, character } = await openRungNight();
        expect(countFlares(night.world, character)).toBe(0);
        expect(order(night, player, character, "take")).toMatchObject({
            reason: "no-flares",
        });
        stepPastReady(night);
        expect(countFlares(night.world, character)).toBe(flaresPerNight);
        expect(order(night, player, character, "take")?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(readQuickItemInHand(character)).toBe(QuickItem.Flare);
        expect(character.get(ItemInHandTrait)?.right ?? null).toBeNull();
    }, 60_000);

    it("is thrown at the end of its hold, one of the night's, and draws the weapon again", async () => {
        const { night, player, character } = await openRungNight();
        stepPastReady(night);
        order(night, player, character, "use");
        expect(readFlares(night)).toBe(flaresPerNight);
        night.step(flareThrowSeconds);
        expect(readFlares(night)).toBe(flaresPerNight - 1);
        expect(readQuickItemInHand(character)).toBeNull();
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        for (let left = flaresPerNight - 1; left > 0; left--) {
            order(night, player, character, "use");
            night.step(flareThrowSeconds);
        }
        expect(readFlares(night)).toBe(0);
        expect(order(night, player, character, "take")).toMatchObject({
            reason: "no-flares",
        });
        //  A use of a flare no longer in hand, such as a late press.
        expect(order(night, player, character, "use")).toMatchObject({
            reason: Refusal.NotHeld,
        });
    }, 60_000);

    it("is thrown in the night rung, where the world's own night falls during it", async () => {
        //  Rung a minute before the world's dusk.
        const { night, player, character } = await openRungNight(
            nightStart - 105,
        );
        stepPastReady(night);
        night.moveClock(nightStart + 10);
        night.step(1);
        expect(readNightClock(night.world)?.phase).toBe(NightPhase.Night);
        order(night, player, character, "use");
        night.step(flareThrowSeconds);
        expect(readFlares(night)).toBe(flaresPerNight - 1);
        expect(night.world.query(SiegeTrait)).toHaveLength(1);
    }, 60_000);

    it("is a listed helper's as a member's, and not an unlisted member's", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const authority = requireAuthority(night.world);
        const lantern = night.world.queryFirst(LanternTrait);
        if (!lantern) throw new Error("No lantern.");
        setTrait(authority, lantern, LanternTrait, { planter: "ada" });
        setTestGroup(night.world, lantern, {
            leader: "ada",
            members: ["ada", "bo"],
        });
        const join = (name: string, x: number) =>
            joinKeeper(night.world, { name, position: new Vector3(x, 0, 0) });
        const ada = join("ada", 2);
        const ben = join("ben", 1);
        const bo = join("bo", readLightRadius(1) + arenaPastRim + 5);
        night.step(0.5);
        writeCommand(authority, ada.player, {
            command: nightPlugin.commands.openNight,
            payload: { lantern, isOpen: true },
        });
        night.step(0.1);
        writeCommand(authority, ben.player, {
            command: nightPlugin.commands.enrol,
            payload: {},
        });
        night.step(0.1);
        writeStart(night.world, ada.player);
        night.step(0.1);
        stepPastReady(night);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) =>
                teleport(step, bo.character, {
                    position: { x: -1, y: 0, z: 1 },
                }),
        );
        expect(countFlares(night.world, ada.character)).toBe(flaresPerNight);
        expect(countFlares(night.world, ben.character)).toBe(flaresPerNight);
        expect(countFlares(night.world, bo.character)).toBe(0);
        order(night, ben.player, ben.character, "use");
        night.step(flareThrowSeconds);
        expect(readFlares(night)).toBe(flaresPerNight - 1);
        expect(order(night, bo.player, bo.character, "take")).toMatchObject({
            reason: "no-flares",
        });
    }, 60_000);

    it("shows every page the flare in his hand from its take, lit for its throw, and none once thrown", async () => {
        const { night, player, character } = await openRungNight();
        const shown = () => readQuickShownOf(character);
        expect(shown()).toEqual(noQuickShown);
        stepPastReady(night);
        order(night, player, character, "take");
        expect(shown()).toEqual({ item: QuickItem.Flare, isLit: false });
        writeUse(night.world, { player, character }, QuickItem.Flare);
        night.step(flareThrowSeconds / 2);
        expect(shown()).toEqual({ item: QuickItem.Flare, isLit: true });
        night.step(flareThrowSeconds);
        expect(readFlares(night)).toBe(flaresPerNight - 1);
        expect(shown()).toEqual(noQuickShown);
    }, 60_000);

    it("is kept where its player lets the hold go", async () => {
        const { night, player, character } = await openRungNight();
        stepPastReady(night);
        order(night, player, character, "use");
        writeCommand(requireAuthority(night.world), player, {
            command: quickUse.commands.stopUse,
            payload: {},
            entity: character,
        });
        night.step(1);
        expect(readFlares(night)).toBe(flaresPerNight);
        expect(readQuickItemInHand(character)).toBe(QuickItem.Flare);
    }, 60_000);
});
