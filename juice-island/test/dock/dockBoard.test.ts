// @vitest-environment node
import { expect, it } from "vitest";
import {
    CommandStatus,
    hashNumbers,
    findCommandResult,
    addTrait,
    findController,
    readTrait,
    requireAuthority,
    setTrait,
    spawnNpc,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addCargo,
    addCarrier,
    readCargo,
    type CargoHandle,
} from "@spawnite/engine/carrying";
import { Vector3 } from "three";
import { HelperJob, HelperTrait } from "../../src/workers/helpers";
import {
    BoatTrait,
    findBoat,
    firstBoatSeconds,
    sailSeconds,
    waitSeconds,
} from "../../src/dock/boat";
import { SocketTrait } from "../../src/juice/stations";
import {
    citrusTwist,
    lime,
    limeJuice,
    orangeJuice,
} from "../../src/juice/cargo";
import {
    DockAction,
    dockBoard,
    DockRefusal,
    dockTasks,
    DockBoardTrait,
    findDockBoard,
    readDockBoard,
    refillSeconds,
    trackSteps,
    type DockPlace,
} from "../../src/dock/dockBoard";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import {
    boatLoadSpot,
    counterSpot,
    westHopperSpot,
} from "../../src/land/layout";
import {
    checkpoint,
    join,
    joinWithWorker,
    pickWithWorker,
    openIsland,
    standAt,
    step,
    stepRendered,
    wait,
    type World,
} from "../island";

//  The dock's tasks with no room: the board opens with the second boat,
//  only the chosen task counts a player's own hands, a finished task adds
//  a star and refills eight hours on, and the board outlives a restart.

const start = 1_000_000;

/** The island once its second boat has sailed, which opens the board. */
async function openBoard(saved: unknown = null) {
    const island = await openIsland(saved, start);
    setTrait(
        requireAuthority(island.world),
        findBoat(island.world)!,
        BoatTrait,
        {
            sailed: 2,
            arrivesAtSeconds: start * 2,
        },
    );
    step(island.world);
    return island;
}

const row = (id: string) => dockTasks.find((each) => each.id === id)!;

/** A task of `id` in a place, drawn as draw `draw`. */
function task(id: string, count = 0, draw = 0): DockPlace {
    return { task: id, target: row(id).target, count, draw };
}

/** Sets the board's places and its choice, as a test needs them, the
 *  places past those given each a task of an action none of them holds. */
function setBoard(
    world: World,
    places: DockPlace[],
    chosen: number | null = 0,
    stars = 0,
) {
    const full = [...places];
    for (const each of dockTasks)
        if (
            full.length < 3 &&
            !each.needsRecipe &&
            !full.some((place) => actionOf(place) === each.action)
        )
            full.push(task(each.id, 0, 90 + full.length));
    setTrait(requireAuthority(world), findDockBoard(world)!, DockBoardTrait, {
        places: full,
        chosen,
        stars,
    });
}

const readBoard = (world: World) => readDockBoard(world)!;

function give(world: World, character: Entity, cargo: readonly CargoHandle[]) {
    addCargo(
        requireAuthority(world),
        character,
        cargo.map((each) => ({ cargo: each })),
    );
}

const many = <Cargo>(cargo: Cargo, count: number) =>
    Array<Cargo>(count).fill(cargo);

/** Walks `character` into the counter and holds it there a while. */
function sell(world: World, character: Entity) {
    standAt(character, counterSpot);
    step(world, 120);
}

function choose(world: World, character: Entity, place: number, draw: number) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command: dockBoard.commands.chooseDockTask,
        payload: { place, draw },
    });
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

const actionOf = (place: DockPlace) =>
    "task" in place ? row(place.task).action : undefined;

it("holds no task before the second boat sails", async () => {
    const { world } = await openIsland(null, start);
    step(world);

    expect(readBoard(world).places).toEqual([]);
    expect(readBoard(world).chosen).toBeNull();
});

it("opens with three tasks of three actions, the first chosen", async () => {
    const { world } = await openBoard();
    const { places, chosen } = readBoard(world);

    expect(places).toHaveLength(3);
    expect(new Set(places.map(actionOf)).size).toBe(3);
    expect(places.every((place) => "task" in place && place.count === 0)).toBe(
        true,
    );
    expect(chosen).toBe(0);
});

it("counts a player's sale toward the chosen Sell task and none toward a waiting one", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("sell-bottles"), task("load-boats")], 0);
    const { character } = join(world);
    give(world, character, many(limeJuice, 5));
    sell(world, character);

    expect(readBoard(world).places.slice(0, 2)).toEqual([
        task("sell-bottles", 5),
        task("load-boats", 0),
    ]);
});

it("counts nothing a waiting task would take while another is chosen", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("load-boats"), task("sell-bottles")], 0);
    const { character } = join(world);
    give(world, character, many(limeJuice, 5));
    sell(world, character);

    expect(readBoard(world).places.slice(0, 2)).toEqual([
        task("load-boats", 0),
        task("sell-bottles", 0),
    ]);
});

it("counts only the juice its row names: plain orange in any dress", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("sell-orange")], 0);
    const { character } = join(world);
    give(world, character, [...many(orangeJuice, 2), limeJuice, citrusTwist]);
    sell(world, character);

    expect(readBoard(world).places.slice(0, 1)).toEqual([
        task("sell-orange", 2),
    ]);
});

it("counts no sale by a hired islander", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("sell-bottles")], 0);
    join(world);
    const authority = requireAuthority(world);
    const hire = spawnNpc(authority, {
        name: HelperJob.Bottler,
        position: new Vector3(...counterSpot),
    });
    addCarrier(authority, hire, { capacity: 12 });
    addTrait(authority, hire, HelperTrait, {
        job: HelperJob.Bottler,
        index: 0,
    });
    give(world, hire, many(limeJuice, 4));
    sell(world, hire);

    expect(readCargo(hire)).toHaveLength(0);
    expect(readBoard(world).places.slice(0, 1)).toEqual([
        task("sell-bottles", 0),
    ]);
});

it("counts fruit a player walks into a hopper toward Fill the hoppers", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("fill-hoppers")], 0);
    const { character } = join(world);
    give(world, character, many(lime, 6));
    standAt(character, westHopperSpot(0));
    step(world, 120);

    expect(readBoard(world).places.slice(0, 1)).toEqual([
        task("fill-hoppers", 6),
    ]);
});

it("counts fruit a player's worker shakes from a tree toward Pick fruit", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("pick-fruit")], 0);
    const tree = world
        .query(SocketTrait)
        .find((entity) => readTrait(entity, SocketTrait)?.planted)!;
    const socket = readTrait(tree, SocketTrait)!.socket;
    const { player, worker } = joinWithWorker(world);
    step(world);
    pickWithWorker(world, { player, worker, socket });

    const picked = readCargo(worker).length;
    expect(picked).toBeGreaterThan(0);
    expect(readBoard(world).places.slice(0, 1)).toEqual([
        task("pick-fruit", picked),
    ]);
});

it("finishes a task once its count reaches the target: a star, the bunting, a log line, a refill eight hours on and the next task chosen", async () => {
    const { world } = await openBoard();
    const target = row("sell-bottles").target;
    setBoard(
        world,
        [
            task("sell-bottles", target - 2),
            task("load-boats"),
            task("pick-fruit"),
        ],
        0,
    );
    const { character } = join(world, { name: "Ana" });
    give(world, character, many(limeJuice, 5));
    sell(world, character);

    const board = readBoard(world);
    expect(board.stars).toBe(1);
    expect(board.earned).toEqual([trackSteps[0].id]);
    const refill = board.places[0];
    expect(refill).toMatchObject({ finished: "sell-bottles" });
    expect(
        "refillsAtSeconds" in refill && refill.refillsAtSeconds,
    ).toBeGreaterThanOrEqual(start + refillSeconds);
    expect(board.chosen).toBe(1);
    expect(board.places[1]).toEqual(task("load-boats", 0));
    expect(readIslandLog(world).at(-1)).toMatchObject({
        action: IslandAction.Finished,
        thing: "sell-bottles",
        name: "Ana",
    });
});

it("counts a bottle loaded onto the boat once, for the task chosen as it lands", async () => {
    const { world } = await openIsland(null, start);
    step(world);
    wait(world, firstBoatSeconds);
    wait(world, sailSeconds);
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        waitLeftSeconds: waitSeconds,
    });
    await stepRendered(world);
    setBoard(
        world,
        [
            task("sell-bottles", row("sell-bottles").target - 1),
            task("load-boats", row("load-boats").target - 1),
            task("pick-fruit"),
        ],
        0,
    );
    const { character } = join(world);
    give(world, character, [limeJuice]);
    standAt(character, boatLoadSpot);
    step(world, 120);

    expect(readCargo(character)).toHaveLength(0);
    expect(readBoard(world).stars).toBe(1);
    expect(readBoard(world).places[1]).toEqual(
        task("load-boats", row("load-boats").target - 1),
    );
});

it("awards one star when two players' sales reach the target on one tick", async () => {
    const { world } = await openBoard();
    const target = row("sell-bottles").target;
    setBoard(world, [task("sell-bottles", target - 1), task("load-boats")], 0);
    const ana = join(world, { name: "Ana" }).character;
    const ben = join(world, { name: "Ben" }).character;
    give(world, ana, [limeJuice]);
    give(world, ben, [limeJuice]);
    standAt(ana, counterSpot);
    standAt(ben, counterSpot);
    step(world, 120);

    expect(readBoard(world).stars).toBe(1);
    expect(readBoard(world).places[1]).toEqual(task("load-boats", 0));
});

it("chooses nothing while every place refills, and the first task back chooses itself", async () => {
    const { world } = await openBoard();
    const target = row("sell-bottles").target;
    setBoard(
        world,
        [
            task("sell-bottles", target - 1),
            { refillsAtSeconds: start + 100, finished: "load-boats" },
            { refillsAtSeconds: start + 200, finished: "pick-fruit" },
        ],
        0,
    );
    const { character } = join(world);
    give(world, character, [limeJuice]);
    sell(world, character);
    expect(readBoard(world).chosen).toBeNull();

    wait(world, 100);
    const board = readBoard(world);
    expect(board.chosen).toBe(1);
    expect(board.places[1]).toMatchObject({ count: 0 });
});

it("refills a finished place eight hours on with a row of an action no other place holds, never the one that finished", async () => {
    const { world } = await openBoard();
    setBoard(
        world,
        [
            { refillsAtSeconds: start + refillSeconds, finished: "load-boats" },
            task("pick-fruit"),
            task("fill-hoppers"),
        ],
        1,
    );
    wait(world, refillSeconds - 1);
    expect("refillsAtSeconds" in readBoard(world).places[0]).toBe(true);

    wait(world, 1);
    const refilled = readBoard(world).places[0];
    expect("task" in refilled && refilled.task).not.toBe("load-boats");
    expect(actionOf(refilled)).toBe(DockAction.Sell);
});

it("draws Sell blends only once the Juicery has learned a recipe", async () => {
    const { world } = await openBoard();
    for (let round = 0; round < 40; round++) {
        setBoard(
            world,
            [
                { refillsAtSeconds: start, finished: "sell-bottles" },
                task("pick-fruit"),
                task("fill-hoppers"),
            ],
            1,
        );
        step(world);
        const place = readBoard(world).places[0];
        expect("task" in place && place.task).not.toBe("sell-blends");
    }
});

it("draws each task from the engine's hashNumbers of its draw number, alike on a second island", async () => {
    const islands = [await openBoard(), await openBoard()];
    //  Pick and Press are held, and the place just finished Sell bottles.
    const pool = ["sell-orange", "load-boats"];
    for (let round = 0; round < 12; round++) {
        const drawn = islands.map(({ world }) => {
            setBoard(
                world,
                [
                    { refillsAtSeconds: start, finished: "sell-bottles" },
                    task("pick-fruit"),
                    task("fill-hoppers"),
                ],
                1,
            );
            const draw = readBoard(world).draws;
            step(world);
            const place = readBoard(world).places[0];
            expect(place).toMatchObject({
                task: pool[Math.floor(hashNumbers(draw) * pool.length)],
                draw,
            });
            return place;
        });
        expect(drawn[1]).toEqual(drawn[0]);
    }
});

it("fills every due place once when a room opens long after, never a task for each missed eight hours", async () => {
    const island = await openBoard();
    const { world } = island;
    setBoard(
        world,
        [
            { refillsAtSeconds: start + 10, finished: "sell-bottles" },
            task("pick-fruit"),
            task("fill-hoppers"),
        ],
        1,
    );
    const draws = readBoard(world).draws;
    const saved = checkpoint(island);
    const later = await openIsland(saved, start + refillSeconds * 5);
    step(later.world);

    expect(readBoard(later.world).draws).toBe(draws + 1);
    expect(
        readBoard(later.world).places.every((place) => "task" in place),
    ).toBe(true);
});

it("keeps each task's count, the choice and the stars across a restart", async () => {
    const island = await openBoard();
    setBoard(
        island.world,
        [task("sell-bottles", 7), task("load-boats", 3)],
        1,
        4,
    );
    const saved = checkpoint(island);
    const again = await openBoard(saved);

    expect(readBoard(again.world).places.slice(0, 2)).toEqual([
        task("sell-bottles", 7),
        task("load-boats", 3),
    ]);
    expect(readBoard(again.world)).toMatchObject({
        chosen: 1,
        stars: 4,
    });
});

it("draws a new task for a place whose row a later version removed, with no star", async () => {
    const island = await openBoard();
    setBoard(
        island.world,
        [
            { task: "gone-row", target: 9, count: 4, draw: 0 },
            task("pick-fruit"),
            task("fill-hoppers"),
        ],
        0,
    );
    const saved = checkpoint(island);
    const again = await openBoard(saved);
    const place = readBoard(again.world).places[0];

    expect(
        "task" in place && dockTasks.some((each) => each.id === place.task),
    ).toBe(true);
    expect(place).toMatchObject({ count: 0 });
    expect(readBoard(again.world).stars).toBe(0);
});

it("switches the chosen task on a crew member's choice, keeping each count, and logs who chose", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("sell-bottles", 5, 0), task("load-boats", 2, 1)], 0);
    const { character } = join(world, { name: "Ben" });

    expect(choose(world, character, 1, 1)).toEqual({ accepted: true });
    expect(readBoard(world).chosen).toBe(1);
    expect(readBoard(world).places.slice(0, 2)).toEqual([
        task("sell-bottles", 5, 0),
        task("load-boats", 2, 1),
    ]);
    expect(readIslandLog(world).at(-1)).toMatchObject({
        action: IslandAction.Chose,
        thing: "load-boats",
        name: "Ben",
    });
});

it("refuses a choice the sheet made of a task since replaced", async () => {
    const { world } = await openBoard();
    setBoard(world, [task("sell-bottles", 0, 0), task("load-boats", 0, 5)], 0);
    const { character } = join(world);

    expect(choose(world, character, 1, 4)).toEqual({
        accepted: false,
        reason: DockRefusal.TaskChanged,
    });
    expect(readBoard(world).chosen).toBe(0);
});

it("refuses a choice before the board opens", async () => {
    const { world } = await openIsland(null, start);
    step(world);
    const { character } = join(world);

    expect(choose(world, character, 0, 0)).toEqual({
        accepted: false,
        reason: DockRefusal.Unopened,
    });
});

it("keeps a step earned once a later version moves its threshold", async () => {
    const { world } = await openBoard();
    const target = row("sell-bottles").target;
    setBoard(world, [task("sell-bottles", target - 1)], 0);
    setTrait(requireAuthority(world), findDockBoard(world)!, DockBoardTrait, {
        earned: [trackSteps[1].id],
    });
    const { character } = join(world);
    give(world, character, [limeJuice]);
    sell(world, character);

    expect(readBoard(world).earned).toEqual([
        trackSteps[1].id,
        trackSteps[0].id,
    ]);
});

it("names each task row and track step once, and every row's action", () => {
    expect(new Set(dockTasks.map((each) => each.id)).size).toBe(
        dockTasks.length,
    );
    expect(new Set(trackSteps.map((each) => each.id)).size).toBe(
        trackSteps.length,
    );
    expect(new Set(dockTasks.map((each) => each.action))).toEqual(
        new Set(Object.values(DockAction)),
    );
});
