// @vitest-environment node
import { describe, expect } from "vitest";
import { Vector3 } from "three";
import {
    CommandStatus,
    createQuery,
    destroy,
    findCharacter,
    findCommandResult,
    HealthTrait,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import { addInventory, addItem, removeItem } from "@spawnite/engine/inventory";
import { addPlayer, it, spawnBareCharacter } from "@spawnite/engine/testing";
import { mayRingBell } from "../../src/lantern/bell";
import { game } from "../../src/game";
import { GroupTrait } from "../../src/group/group";
import { BenchItem } from "../../src/lantern/bench";
import { startRefusalLines } from "../../src/lantern/lines";
import {
    addFuel,
    LanternTrait,
    readTankSeconds,
    type LanternLevel,
} from "../../src/lantern/lantern";
import { cycleSeconds, dawnSeconds, nightSeconds } from "../../src/night/clock";
import { SiegeTrait } from "../../src/night/siege";
import { openNight, type NightScene } from "../night/scene";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import { writeStart } from "../night/startNight";

const nightStart = cycleSeconds - nightSeconds;
const sieges = createQuery(SiegeTrait);

describe("whose bell it is", () => {
    it("hangs on the home and is every member's, and anyone's at a lantern no player planted", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const home = spawnTestLantern(world, { members: ["ada", "cy"] });
        const record = home.get(LanternTrait)!;
        expect(mayRingBell(record, "ada")).toBe(true);
        expect(mayRingBell(record, "cy")).toBe(true);
        expect(mayRingBell(record, "bo")).toBe(false);
        const fixture = spawnTestLantern(world, { planter: "", members: [] });
        expect(mayRingBell(fixture.get(LanternTrait)!, "bo")).toBe(true);
    });
});

/** A player whose character stands at `x`, `z`, as a room joins one. */
function joinPlayer(scene: NightScene, name: string, x: number, z = 0) {
    return addPlayer(scene.world, {
        name,
        account: name,
        controlled: spawnBareCharacter(scene.world, {
            position: new Vector3(x, 0, z),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
}

/** `player` rings with the night's ring, as the lantern's window sends it. */
function ring(scene: NightScene, player: Entity) {
    writeStart(scene.world, player);
    scene.step(1 / 60);
}

describe("the night's ring on a planted lantern", () => {
    it("rings for a keeper in the world's night, calling a night on its own dusk that writes no night's number, and never for a stranger", async () => {
        const scene = await openNight({ second: nightStart + 1, lanterns: [] });
        const ada = joinPlayer(scene, "ada", 2);
        const bo = joinPlayer(scene, "bo", 3);
        //  Level 2, past the first bell: every bell brings its own dusk.
        const lantern = spawnTestLantern(scene.world, {
            level: 2 as LanternLevel,
            emptyAtSeconds: readUnixSeconds(scene.world) + readTankSeconds(2),
            planter: readPlayerId(ada),
            isPrefab: true,
        });
        scene.step(1 / 60);
        const readBellNight = () =>
            readTestGroup(lantern).get(GroupTrait)?.bellNight;
        ring(scene, bo);
        expect(readBellNight()).toBe(-1);
        expect(scene.world.query(sieges)).toHaveLength(0);
        ring(scene, ada);
        expect(readBellNight()).toBe(-1);
        const [siege] = scene.world.query(sieges);
        expect(siege?.get(SiegeTrait)?.duskAtSeconds).toBeGreaterThanOrEqual(0);
    });
});

describe("a dry home with its member in its light", () => {
    //  Its healing stops too, as test/deep/healing.test.ts checks at a
    //  dark lantern.
    it("rings no bell and calls no siege until it is fed, then rings", async () => {
        const scene = await openNight({ second: nightStart + 1, lanterns: [] });
        const ada = joinPlayer(scene, "ada", 2);
        const lantern = spawnTestLantern(scene.world, {
            level: 2 as LanternLevel,
            emptyAtSeconds: readUnixSeconds(scene.world) - 60,
            planter: readPlayerId(ada),
            isPrefab: true,
        });
        scene.step(1 / 60);
        ring(scene, ada);
        expect(readTestGroup(lantern).get(GroupTrait)?.bellNight).toBe(-1);
        expect(scene.world.query(sieges)).toHaveLength(0);
        addFuel(
            requireAuthority(scene.world),
            lantern,
            1,
            readUnixSeconds(scene.world),
        );
        scene.step(1);
        ring(scene, ada);
        expect(scene.world.query(sieges)).toHaveLength(1);
    });
});

describe("the first bell on a planted lantern", () => {
    it("rings at noon for a keeper, calling its own night, and never for a stranger", async () => {
        const scene = await openNight({
            second: dawnSeconds + 300,
            lanterns: [],
        });
        const ada = joinPlayer(scene, "ada", 2);
        const bo = joinPlayer(scene, "bo", 3);
        spawnTestLantern(scene.world, {
            level: 1 as LanternLevel,
            emptyAtSeconds: readUnixSeconds(scene.world) + readTankSeconds(1),
            planter: readPlayerId(ada),
            isPrefab: true,
        });
        scene.step(1 / 60);
        ring(scene, bo);
        expect(scene.world.query(sieges)).toHaveLength(0);
        ring(scene, ada);
        const [siege] = scene.world.query(sieges);
        expect(siege?.get(SiegeTrait)?.duskAtSeconds).toBeGreaterThan(0);
    });
});

describe("the first night's gate", () => {
    it("refuses a group's first bell until the ringer holds 2 bandages, with a line naming the step, and never after the group has rung", async () => {
        const scene = await openNight({
            second: dawnSeconds + 300,
            lanterns: [],
        });
        const ada = joinPlayer(scene, "ada", 2);
        const character = findCharacter(scene.world, ada);
        if (!character) throw new Error("ada has no character.");
        const authority = requireAuthority(scene.world);
        addInventory(authority, character, 24);
        const home = spawnTestLantern(scene.world, {
            level: 1 as LanternLevel,
            emptyAtSeconds: readUnixSeconds(scene.world) + readTankSeconds(1),
            planter: readPlayerId(ada),
            isPrefab: true,
            hasRung: false,
        });
        scene.step(1 / 60);
        const ringFor = () => {
            const sent = writeStart(scene.world, ada);
            scene.step(1 / 60);
            return findCommandResult(scene.world, ada, sent);
        };

        //  One bandage is not two.
        addItem(authority, character, { item: BenchItem.Bandage, count: 1 });
        expect(ringFor()).toMatchObject({
            status: CommandStatus.Refused,
            reason: "first-bandages",
        });
        expect(startRefusalLines["first-bandages"]).toBe(
            "First, make 2 bandages: Crafting makes them anywhere",
        );
        expect(scene.world.query(sieges)).toHaveLength(0);

        addItem(authority, character, { item: BenchItem.Bandage, count: 1 });
        expect(ringFor()?.status).toBe(CommandStatus.Accepted);
        const [siege] = scene.world.query(sieges);
        if (!siege) throw new Error("The ring called no siege.");
        expect(readTestGroup(home).get(GroupTrait)?.hasRung).toBe(true);

        //  The night gone and the bag empty, the bell rings again at once.
        destroy(authority, siege);
        removeItem(authority, character, {
            item: BenchItem.Bandage,
            count: 2,
        });
        //  A second past the ring's own rate limit.
        scene.step(1);
        expect(ringFor()).toMatchObject({ status: CommandStatus.Accepted });
    });
});
