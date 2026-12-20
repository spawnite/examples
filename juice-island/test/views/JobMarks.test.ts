// @vitest-environment node
import { expect, it } from "vitest";
import { addPlayer } from "@spawnite/engine/testing";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { addCargo } from "@spawnite/engine/carrying";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { findPressPart, findSocket } from "../../src/juice/stations";
import { lime, limeJuice } from "../../src/juice/cargo";
import { findHopper } from "../../src/juice/hoppers";
import { handleSpot } from "../../src/land/layout";
import { readHomeSpot } from "../../src/workers/workplaces";
import { HopperSide, OrderKind } from "../../src/workers/helpers";
import { listJobMarks } from "../../src/views/JobMarks";
import {
    openingSockets,
    openIsland,
    sendOrder,
    spawnWorker,
    standAt,
    step,
    stepRendered,
} from "../island";

//  A job mark stands over a thing only for the player whose tap sent the
//  worker there, so the island shows each player their own orders and
//  never a mark over every press the chores keep busy. A thing the player
//  queued carries its place in the queue.

it("marks the thing a player's tap sent a worker to for that player alone", async () => {
    const { world } = await openIsland();
    const ada = addPlayer(world, { name: "Ada" });
    const ben = addPlayer(world, { name: "Ben" });
    spawnWorker(world, 0, readHomeSpot(0));
    await stepRendered(world);
    const [socket] = openingSockets;
    addCargo(requireAuthority(world), findSocket(world, socket)!, [
        { cargo: lime },
        { cargo: lime },
    ]);
    expect(sendOrder(world, ada, OrderKind.Pick, socket)).toEqual({
        accepted: true,
    });
    await stepRendered(world);

    expect(listJobMarks(world, ada).map((mark) => mark.index)).toEqual([
        socket,
    ]);
    expect(listJobMarks(world, ben)).toEqual([]);
});

it("marks each tree a player queued with its place, for that player alone", async () => {
    const { world } = await openIsland();
    const ada = addPlayer(world, { name: "Ada" });
    const ben = addPlayer(world, { name: "Ben" });
    spawnWorker(world, 0, readHomeSpot(0));
    await stepRendered(world);
    const [working, first, second] = openingSockets;
    for (const socket of [working, first, second]) {
        addCargo(requireAuthority(world), findSocket(world, socket)!, [
            { cargo: lime },
        ]);
        sendOrder(world, ada, OrderKind.Pick, socket);
    }
    await stepRendered(world);

    expect(
        listJobMarks(world, ada).map(({ index, queued }) => [
            index,
            queued?.place ?? null,
        ]),
    ).toEqual([
        [working, null],
        [first, 1],
        [second, 2],
    ]);
    expect(listJobMarks(world, ben)).toEqual([]);
});

it("keeps a second load's place beside the loader's mark at the boat", async () => {
    const { world } = await openIsland();
    const ada = addPlayer(world, { name: "Ada" });
    spawnWorker(world, 0, readHomeSpot(0));
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 2,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [3, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        Array.from({ length: 5 }, () => ({ cargo: limeJuice })),
    );
    await stepRendered(world);
    sendOrder(world, ada, OrderKind.Load);
    sendOrder(world, ada, OrderKind.Load);
    await stepRendered(world);

    expect(listJobMarks(world, ada).map(({ queued }) => queued)).toEqual([
        null,
        { place: 1, id: expect.any(Number), isBeside: true },
    ]);
});

it("counts a held press's mark down to its next bottle", async () => {
    const { world } = await openIsland();
    const ada = addPlayer(world, { name: "Ada" });
    const worker = spawnWorker(world, 0, readHomeSpot(0));
    await stepRendered(world);
    const west = findHopper(world, { press: 0, side: HopperSide.West })!;
    addCargo(requireAuthority(world), west, Array(4).fill({ cargo: lime }));
    step(world);
    sendOrder(world, ada, OrderKind.Hold, 0);
    standAt(worker, handleSpot(0));
    step(world, 2);

    const [mark] = listJobMarks(world, ada);
    expect(mark).toMatchObject({ share: 0, seconds: 8 });
});
