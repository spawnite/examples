// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createGroundSurface,
    findGroundHeight,
    findGroundMaterial,
    findNavMeshPoint,
    Landscape,
    loadMap,
    mountHeadlessScene,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import {
    CommandStatus,
    createGameWorld,
    findCommandResult,
    requireAuthority,
    setTrait,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    joinPage,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { chain } from "../../src/juice/chain";
import {
    findJuicery,
    readJuicery,
    TreasuryTrait,
} from "../../src/juice/stations";
import { JuiceryTrait, readIslandLevel } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { findNextLevel, topLevel } from "../../src/land/levels";
import { IslandChain } from "../../src/scenes/IslandChain";
import { IslandShore } from "../../src/scenes/IslandShore";
import { levelPlaces, readLevelBeach } from "../../src/land/shores";
import {
    calmGame,
    checkpoint,
    openBareIsland,
    openBareIslandAt,
    stepRendered,
    type World,
} from "../island";

//  The island's shore on a room and its pages: each "Upgrade island"
//  grows the ground under the level's new places out of the sea, the next
//  level's places stay sea, and a page that joins at any level stands on
//  the same island.

/** The island's ground with its shore and the chain's stations, which
 *  stand in the Landscape as the island's scene stands them, so a save's
 *  records restore onto the same paths. */
function ShoreScene() {
    return (
        <Landscape map="island">
            <IslandShore />
            <IslandChain />
        </Landscape>
    );
}

//  Loaded first, so the Landscape mounts its children at once and a
//  save's records restore onto the chain's stations.
await loadMap("island");

const pages: { world: World; unmount: () => Promise<void> }[] = [];
afterEach(async () => {
    for (const page of pages.splice(0)) {
        await page.unmount();
        page.world.destroy();
    }
});

/** Meets the next level's goal and fills the treasury to its price, as
 *  the playtest's action does for the creator. */
function meetLevelGoal(world: World) {
    const authority = requireAuthority(world);
    const next = findNextLevel(readIslandLevel(readJuicery(world)));
    if (!next?.goal) throw new Error("The island has no next level.");
    setTrait(authority, findJuicery(world)!, JuiceryTrait, {
        goalCount: next.goal.count,
    });
    setTrait(authority, findTreasury(world)!, TreasuryTrait, {
        coins: next.price,
    });
}

function send(
    world: World,
    player: PlayerEntity,
    sent: Pick<Parameters<typeof writeCommand>[2], "command" | "payload">,
) {
    return writeCommand(requireAuthority(world), player, sent);
}

/** The ground's height under each place a level first holds, by name,
 *  for the places `select` picks. */
function readPlaceHeights(
    world: World,
    select: (place: (typeof levelPlaces)[number]) => boolean,
) {
    return levelPlaces.filter(select).map(({ name, zone: { centre } }) => ({
        name,
        height: findGroundHeight(world, { x: centre[0], z: centre[1] }),
    }));
}

/** Expects `world` to stand the island of `level`: every place of it and
 *  the levels before on land, and the next level's new land in the sea. */
function expectIsland(world: World, level: number) {
    for (const { name, height } of readPlaceHeights(
        world,
        (place) => place.level <= level,
    ))
        expect(height, `${name} at level ${level}`).toBeGreaterThan(0);
    for (const { name, height } of readPlaceHeights(
        world,
        (place) => place.level === level + 1 && place.isNewLand,
    ))
        expect(height, `${name} at level ${level}`).toBeLessThan(0);
}

/** The middle of the place named `name`, on the ground at `world`. */
function findPlaceFoot(world: World, name: string) {
    const place = levelPlaces.find((each) => each.name === name);
    if (!place) throw new Error(`No place is named ${name}.`);
    const [x, z] = place.zone.centre;
    return { x, y: findGroundHeight(world, { x, z }) ?? 0, z };
}

it("grows the island under each level's places on the room and every page, a late one too", async () => {
    const room = await openBareIsland(
        null,
        undefined,
        calmGame,
        WorldRole.Room,
        { scene: ShoreScene },
    );
    const owner = addPlayer(room.world, { name: "Ada" });
    await stepRendered(room.world);

    const openPage = async () => {
        const world = createGameWorld(calmGame);
        setWorldRole(world, WorldRole.Page);
        const { unmount } = await mountHeadlessScene(ShoreScene, world);
        pages.push({ world, unmount });
        const joined = joinPage(room.world, world);
        joined.receive();
        return { world, joined };
    };
    const early = await openPage();
    expectIsland(room.world, 1);
    expectIsland(early.world, 1);
    //  The new beach is sand, and the lawn the sea took is seabed.
    const map = requireHeightfieldMap(readMap("island"), "island");
    const [beachX, beachZ] = readLevelBeach(map, 1).sand[0];
    const eastPlot = findPlaceFoot(room.world, "east oranges");
    for (const world of [room.world, early.world]) {
        expect(findGroundMaterial(world, { x: beachX, z: beachZ })).toBe(
            "sand",
        );
        expect(findGroundMaterial(world, eastPlot)).not.toBe("grass");
    }
    //  The room's navmesh holds the plot and none of the sea round it.
    expect(
        findNavMeshPoint(room.world, findPlaceFoot(room.world, "west limes"), {
            maxDistance: 1,
        }).point,
    ).toBeDefined();
    expect(
        findNavMeshPoint(room.world, findPlaceFoot(room.world, "arrival"), {
            maxDistance: 1,
        }).point,
    ).toBeUndefined();

    for (let level = 2; level <= topLevel; level++) {
        meetLevelGoal(room.world);
        const upgrade = send(room.world, owner, {
            command: chain.commands.upgradeIsland,
            payload: { level },
        });
        await stepRendered(room.world);
        expect(
            findCommandResult(room.world, owner, upgrade)?.status,
            `level ${level}'s upgrade`,
        ).toBe(CommandStatus.Accepted);
        expect(readIslandLevel(readJuicery(room.world))).toBe(level);
        expectIsland(room.world, level);
        early.joined.receive();
        await stepRendered(room.world);
        expect(readIslandLevel(readJuicery(early.world))).toBe(level);
        expectIsland(early.world, level);
        //  A page that joins at this level stands on the same island.
        const late = await openPage();
        expect(readIslandLevel(readJuicery(late.world))).toBe(level);
        expectIsland(late.world, level);
    }
    expect(
        findNavMeshPoint(room.world, findPlaceFoot(room.world, "arrival"), {
            maxDistance: 1,
        }).point,
    ).toBeDefined();
    //  Each level rebuilds the whole ground, its body and its navmesh on
    //  the room and both pages.
}, 60_000);

it("reopens a save at the top level on today's island, unchanged", async () => {
    //  test/levels.test.ts loads island-before-lists.json, a live save, at
    //  the top level. Here an island at the top level is saved and opened
    //  again from its record, with no level forced.
    const first = await openBareIslandAt(
        topLevel,
        null,
        undefined,
        calmGame,
        WorldRole.Room,
        { scene: ShoreScene },
    );
    await stepRendered(first.world);
    const saved = checkpoint(first);
    const room = await openBareIsland(
        saved,
        undefined,
        calmGame,
        WorldRole.Room,
        { scene: ShoreScene },
    );
    await stepRendered(room.world);
    await stepRendered(room.world);
    expect(readIslandLevel(readJuicery(room.world))).toBe(topLevel);
    const map = createGroundSurface(
        requireHeightfieldMap(readMap("island"), "island"),
    );
    for (let x = -60; x <= 60; x += 6)
        for (let z = -60; z <= 60; z += 6)
            expect(findGroundHeight(room.world, { x, z }), `${x}, ${z}`).toBe(
                map.readHeightAt({ x, z }),
            );
}, 60_000);
