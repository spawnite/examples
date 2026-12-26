// @vitest-environment node
import { afterEach, expect } from "vitest";
import { findCharacter, stepSeconds, type Entity } from "@spawnite/engine/core";
import { addPlayer, readHeldEvents } from "@spawnite/engine/testing";
import {
    DebrisClearedEvent,
    GatherableDepletedEvent,
    GatherableKind,
    GatherableTrait,
    swingBeats,
    usePickups,
} from "../../src/kits/diorama-village";
import { farmGatherables } from "../../src/farm/gathering";
import {
    launchClearedPickups,
    launchGatheredPickups,
} from "../../src/farm/Pickups";
import {
    clear,
    findLoosePieces,
    it,
    openFarm,
    press,
    readSwingStand,
    standAt,
    type Farmyard,
} from "./farmyard";
import { runInAct } from "../runInAct";

//  In a room every page hears a gathering's event, so its pickups fly into
//  the character that gathered, never each page's own.

//  No test here lands its pickups.
afterEach(() => usePickups.setState({ flights: [], run: null }));

/** The farm with a second player, Bo, who gathers while Ada watches. */
async function openGatherer(scene: Parameters<typeof openFarm>[0]) {
    const watcher = await openFarm(scene);
    const player = runInAct(() =>
        addPlayer(watcher.farm.world, { name: "Bo" }),
    );
    stepSeconds(watcher.farm, 0.5);
    const character = findCharacter(watcher.farm.world, player);
    if (!character) throw new Error("no second character");
    usePickups.setState({ flights: [] });
    return { ...watcher, player, character } satisfies Farmyard;
}

const readInto = () => usePickups.getState().flights.map(({ into }) => into);

it("flies a felled tree's wood into the player who felled it", async ({
    scene,
}) => {
    const gatherer = await openGatherer(scene);
    const oak = [...gatherer.farm.world.query(GatherableTrait)].find(
        (entity: Entity) =>
            entity.get(GatherableTrait)?.kind === GatherableKind.Tree,
    );
    if (!oak) throw new Error("no tree");
    await standAt(gatherer, readSwingStand(oak));
    const { hits } = farmGatherables[GatherableKind.Tree];
    for (let index = 0; index < hits; index += 1) {
        //  A press as the last swing ends: one during it is dropped.
        if (index > 0)
            stepSeconds(gatherer.farm, swingBeats.swingSeconds + 0.05);
        press(gatherer, oak);
    }

    const [record] = readHeldEvents(
        gatherer.farm.world,
        GatherableDepletedEvent,
    );
    //  A gatherer gone before the event reached the page flies nothing.
    launchGatheredPickups({ entity: oak, record: { ...record, by: null } });
    expect(readInto()).toEqual([]);
    launchGatheredPickups({ entity: oak, record });

    expect(readInto().length).toBeGreaterThan(0);
    expect(new Set(readInto())).toEqual(new Set([gatherer.character]));
}, 30_000);

it("flies a cleared piece's chunks into the player who cleared it", async ({
    scene,
}) => {
    const gatherer = await openGatherer(scene);
    //  Pieces until one gives something.
    for (const piece of findLoosePieces(gatherer)) {
        await clear(gatherer, piece);
        const record = readHeldEvents(
            gatherer.farm.world,
            DebrisClearedEvent,
        ).find(({ count }) => count > 0);
        if (!record) continue;
        launchClearedPickups({ entity: piece, record });
        break;
    }

    expect(readInto().length).toBeGreaterThan(0);
    expect(new Set(readInto())).toEqual(new Set([gatherer.character]));
}, 30_000);
