import { expect, it } from "vitest";
import {
    NpcTrait,
    requireAuthority,
    setTrait,
    spawnNpc,
    UpperBodyClipTrait,
} from "@spawnite/engine/core";
import {
    addCargo,
    CarrierTrait,
    readCargo,
    removeCargo,
} from "@spawnite/engine/carrying";
import { Vector3 } from "three";
import { carryPlacements, lime, limeJuice } from "../../src/juice/cargo";
import "../../src/models";
import { limeCutting } from "../../src/trail/trail";
import { trainedCapacity } from "../../src/workers/helpers";
import { DockHandRoutine, dockHandName } from "../../src/scenes/Islanders";
import { join, joinWithWorker, openIsland, placeFloor, step } from "../island";

//  The islander model keys two holds: its carry, a basket by the handle,
//  and its carry-crate, a crate at its sides. A carrier's first container
//  stands in the hands at its grip, and the rest on its back.

//  A second container of one kind would ride on the first, out of the
//  hands, so one container draws the most a carrier takes a trip.
it("draws a trained carrier's whole trip in one basket or one crate", () => {
    for (const kind of [lime, limeJuice])
        expect(kind.settings.container?.settings.goodsPerContainer).toBe(
            trainedCapacity,
        );
});

it("holds a worker's goods by the basket's handle", async () => {
    const { world } = await openIsland();
    const { worker } = joinWithWorker(world);
    addCargo(requireAuthority(world), worker, [{ cargo: lime }]);
    step(world);
    expect(worker.get(UpperBodyClipTrait)?.name).toBe("carry");
    expect(worker.get(CarrierTrait)?.placements[0]).toMatchObject({
        grips: true,
        accepts: { containers: ["fruit-basket", "bottle-crate"] },
    });
});

it("holds a worker's crate of bottles at its sides, lets it go, and holds its basket after", async () => {
    const { world } = await openIsland();
    const { worker } = joinWithWorker(world);
    const authority = requireAuthority(world);
    addCargo(authority, worker, [{ cargo: limeJuice }]);
    step(world);
    expect(worker.get(UpperBodyClipTrait)?.name).toBe("carry-crate");

    removeCargo(authority, worker);
    step(world);
    expect(worker.get(UpperBodyClipTrait)?.name).toBe("");

    addCargo(authority, worker, [{ cargo: lime }]);
    step(world);
    expect(worker.get(UpperBodyClipTrait)?.name).toBe("carry");
});

it("holds the dock hand's crate at its sides", async () => {
    const { world } = await openIsland();
    const authority = requireAuthority(world);
    const dockHand = spawnNpc(authority, {
        name: dockHandName,
        position: new Vector3(0, 0, 30),
    });
    setTrait(authority, dockHand, NpcTrait, {
        routine: DockHandRoutine.Deliver,
    });
    step(world);
    expect(dockHand.get(UpperBodyClipTrait)?.name).toBe("carry-crate");
});

//  The first container stays in the hands, and the second rides on the
//  back.
//  A bottle the player's islander carried before it picked rides on its
//  back; a spout gives no bottles to a basket holding fruit, as
//  basket.test.ts checks.
it("holds a player's limes by the basket's handle and hangs a bottle it carried on the back", async () => {
    const { world } = await openIsland();
    await placeFloor(world);
    const { character } = join(world);
    const authority = requireAuthority(world);
    addCargo(authority, character, [{ cargo: lime }, { cargo: lime }]);
    addCargo(authority, character, [{ cargo: limeJuice }]);
    step(world, 60);

    expect(readCargo(character)).toEqual([
        { cargo: lime.name },
        { cargo: lime.name },
        { cargo: limeJuice.name },
    ]);
    expect(character.get(UpperBodyClipTrait)?.name).toBe("carry");
    const [held, back] = character.get(CarrierTrait)?.placements ?? [];
    expect(held?.grips).toBe(true);
    expect(back).toMatchObject({
        socket: carryPlacements[1].socket,
        position: carryPlacements[1].position,
        pivot: [1, 0.5],
    });
});

//  The stack stands its containers first, so a cutting taken before the
//  bottles rides behind them, and the crate keeps the palms.
it("holds a crate at its sides with a trail find taken before it", async () => {
    const { world } = await openIsland();
    const { worker } = joinWithWorker(world);
    addCargo(requireAuthority(world), worker, [
        { cargo: limeCutting },
        { cargo: limeJuice },
    ]);
    step(world);
    expect(worker.get(UpperBodyClipTrait)?.name).toBe("carry-crate");
});

//  The hands take only a container, so a lone find rides on the back.
it("leaves a worker's arms free while it carries a trail find alone", async () => {
    const { world } = await openIsland();
    const { worker } = joinWithWorker(world);
    addCargo(requireAuthority(world), worker, [{ cargo: limeCutting }]);
    step(world);
    expect(worker.get(UpperBodyClipTrait)?.name ?? "").toBe("");
});
