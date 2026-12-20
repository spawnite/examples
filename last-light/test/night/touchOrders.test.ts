// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    HealthTrait,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { Material } from "../../src/gathering/kinds";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { LanternTrait, readLightRadius } from "../../src/lantern/lantern";
import { carriedLantern } from "../../src/night/light";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { SiegeTrait } from "../../src/night/siege";
import { giveMaterials } from "./saveFixture";
import { listTouchOrders } from "../../src/night/touchOrders";
import { openNight, stepPastReady, type NightScene } from "./scene";
import { setTestGroup } from "../group/fixtures";
import { writeStart } from "./startNight";

//  The slowest of these cases takes 3 to 4 s alone, with a development
//  world's checks or without, measured on a Linux desktop under load, and
//  passes 5 s in a loaded suite.
vi.setConfig({ testTimeout: 15_000 });

const nightStart = cycleSeconds - nightSeconds;
const rim = readLightRadius(1);
const lanterns = createQuery(LanternTrait);
const sieges = createQuery(SiegeTrait);

/** A player whose character stands at `x`, as a room joins one. */
function joinPlayer(night: NightScene, name: string, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
}

/** `player` starts the night, and the room takes it over a second. */
function ring(night: NightScene, player: Entity) {
    writeStart(night.world, player);
    night.step(1);
}

/** `player` opens the night of the lantern at the origin. */
function openHome(night: NightScene, player: Entity) {
    const lantern = night.world.queryFirst(lanterns);
    if (!lantern) throw new Error("No lantern.");
    writeCommand(requireAuthority(night.world), player, {
        command: nightPlugin.commands.openNight,
        payload: { lantern, isOpen: true },
    });
    night.step(1 / 60);
}

/** The local player `account`'s feet at `x`. */
const at = (x: number, account = "ada") => ({
    feet: { x, z: 0 },
    account,
});

describe("the night's touch buttons", () => {
    it("show none for a start by day, which the lantern's window alone makes", async () => {
        const night = await openNight({ second: 60, level: 2 });
        expect(listTouchOrders(night.world, at(1))).toEqual([]);
    });

    it("show no ask to join inside a first bell's column at noon once rung, and nothing past it", async () => {
        const night = await openNight({ second: 60 });
        const ada = joinPlayer(night, "ada", 2);
        ring(night, ada);
        //  Ben, off the list, may not join once it rang; Ada rang, so is
        //  on it. The bell waits out its night's lead.
        expect(listTouchOrders(night.world, at(2, "ben"))).toEqual([]);
        expect(listTouchOrders(night.world, at(2))).toEqual([]);
        expect(listTouchOrders(night.world, at(rim + 10))).toEqual([]);
        expect(listTouchOrders(night.world, at(rim + 40))).toEqual([]);
    });

    it("show no start in a lit lantern's light in the night, and nothing past it", async () => {
        const night = await openNight({ second: nightStart + 1 });
        expect(listTouchOrders(night.world, at(1))).toEqual([]);
        expect(listTouchOrders(night.world, at(rim + 10))).toEqual([]);
    });

    //  ponytail: 15 s at scale 1 holds the column store's slower step, 19 s
    //  on a runner at scale 3. Reducing the room's fixed cost would raise the budget.
    it("show ask to join inside an open night's circle before its bell, and none once rung or while it is fought", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        //  Closed until opened.
        expect(listTouchOrders(night.world, at(2, "ben"))).not.toContain(
            "enrol",
        );
        openHome(night, ada);
        expect(listTouchOrders(night.world, at(2, "ben"))).toEqual(["enrol"]);
        ring(night, ada);
        //  Nobody joins once it started.
        expect(listTouchOrders(night.world, at(2, "ben"))).toEqual([]);
        //  Wood in the bag and the flame below full, as the old feed
        //  asked: the post offers nothing to press.
        giveMaterials(night.world, ada, { [Material.Wood]: 1 });
        stepPastReady(night);
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            flame: 50,
        });
        expect(listTouchOrders(night.world, at(2))).toEqual([]);
    }, 15_000);

    it("hide ask to join from a member of the home, who is on its card already", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        setTrait(requireAuthority(night.world), lantern, LanternTrait, {
            planter: "ada",
        });
        setTestGroup(night.world, lantern, {
            leader: "ada",
            members: ["ada", "ben"],
        });
        openHome(night, joinPlayer(night, "ada", 2));
        expect(listTouchOrders(night.world, at(2, "ben"))).not.toContain(
            "enrol",
        );
        expect(listTouchOrders(night.world, at(2, "cal"))).toContain("enrol");
    });

    it("show no lamp button at any hour, since the carried lamp is always lit", async () => {
        const day = await openNight({ second: 60, carried: carriedLantern });
        expect(listTouchOrders(day.world, at(rim + 10))).toEqual([]);
        const night = await openNight({
            second: nightStart + 1,
            carried: carriedLantern,
        });
        expect(listTouchOrders(night.world, at(rim + 10))).toEqual([]);
    });
});
