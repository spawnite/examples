// @vitest-environment node
import { createQuery, requireAuthority, setTrait } from "@spawnite/engine/core";
import { addCargo, countCargo } from "@spawnite/engine/carrying";
import { Landscape, loadMap } from "@spawnite/engine";
import { addPlayer } from "@spawnite/engine/testing";
import { beforeAll, expect, it } from "vitest";
//  Registers the models the islanders wear, as the island's scene does.
import "../../src/models";
import { findHelpers, findSocket } from "../../src/juice/stations";
import { lime } from "../../src/juice/cargo";
import {
    HelpersTrait,
    IslandWorkerTrait,
    OrderKind,
} from "../../src/workers/helpers";
import { IslandChain } from "../../src/scenes/IslandChain";
import { Islanders } from "../../src/scenes/Islanders";
import {
    openBareIsland,
    openingSockets,
    play,
    plantOpening,
    sendOrder,
    stepRendered,
} from "../island";

beforeAll(() => loadMap("island"));

/** The island's ground with the chain's stations and the islanders, as
 *  the island's scene mounts them. */
function IslandersScene() {
    return (
        <Landscape map="island">
            <IslandChain />
            <Islanders />
        </Landscape>
    );
}

const workerQuery = createQuery(IslandWorkerTrait);

//  A hired worker runs the scene's own routines on the baked navmesh, in a
//  development world, which throws where an order's reach is shorter than
//  where the worker's walk can end.
it("walks a hired worker to a ripe tree and picks it, in a development world", async () => {
    const { world } = await openBareIsland(
        null,
        undefined,
        undefined,
        undefined,
        { scene: IslandersScene },
    );
    plantOpening(world);
    setTrait(requireAuthority(world), findHelpers(world)!, HelpersTrait, {
        workers: 1,
    });
    const player = addPlayer(world, { name: "Ada" });
    await stepRendered(world);
    const [worker] = world.query(workerQuery);
    const [socket] = openingSockets;
    const tree = findSocket(world, socket)!;
    addCargo(requireAuthority(world), tree, [{ cargo: lime }, { cargo: lime }]);

    const ripe = countCargo(tree);

    expect(sendOrder(world, player, OrderKind.Pick, socket)).toEqual({
        accepted: true,
    });
    for (let second = 0; second < 30 && countCargo(tree) > 0; second++)
        play(world, 1);
    expect(countCargo(tree)).toBe(0);
    expect(countCargo(worker)).toBe(ripe);
}, 30_000);
