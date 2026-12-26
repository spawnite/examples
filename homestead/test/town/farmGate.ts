import {
    defineKeyedSave,
    deliver,
    findKeyEntity,
    openKey,
    readPlayerId,
    transact,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestPage, TestRoom } from "@spawnite/room/testing";
import { z } from "@spawnite/schema";
import { farmToTown } from "../../src/town/deposits";
import { townBags, type TravellingLoad } from "../../src/town/townBag";

//  Hands a town's test room what the farm's page sends. A test room holds no
//  page's send and answers `not-held` for a joined page's own record as a
//  source, so the load leaves a gate of the test's own, which takes back
//  what the town never took as the farm's record does.

const farmGates = defineKeyedSave({
    name: "test-farm-gate",
    parent: "account",
    version: 1,
    schema: z.object({}),
    read: () => ({}),
    restore: () => undefined,
    onDepositReturn: { "farm-to-town": () => undefined },
});

/** Opens `page`'s gate in the room, which `sendFromFarm` sends from. */
export async function openFarmGate(opened: TestRoom, page: TestPage) {
    const gate = farmGates.for(readPlayerId(page.player));
    await opened.runAuthoritativeSystem((step) => openKey(step, gate));
    await opened.playUntil(() => findKeyEntity(opened.world, gate) !== null);
}

/** Sends `load` from `page`'s gate to the player's town bag, under `id`. */
export const sendFromFarm = (
    opened: TestRoom,
    page: TestPage,
    id: string,
    load: TravellingLoad,
) =>
    opened.runAuthoritativeSystem((step) =>
        transact(step, () => {
            const playerId = readPlayerId(page.player);
            const queued = deliver(
                step,
                farmGates.for(playerId),
                townBags.for(playerId),
                {
                    deposit: farmToTown,
                    id,
                    payload: load,
                },
            );
            if (!queued.isQueued) throw new Error(queued.refusal);
        }),
    );
