// @vitest-environment node
import { afterEach, expect, it, onTestFinished } from "vitest";
import {
    deliver,
    findKeyEntity,
    PlayerRecordCommitOutcome,
    readPlayerId,
    readTrait,
    transact,
} from "@spawnite/engine";
import { hostPlayerRecord } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { FarmItem } from "../../src/farm/items";
import { DoorRefusal } from "../../src/farm/townDoor";
import { game } from "../../src/game";
import { products } from "../../src/products";
import { FarmOrTown } from "../../src/scenes/FarmOrTown";
import { outOfSeasonSeconds } from "../seasonHold";
import { farmToTown } from "../../src/town/deposits";
import { fetchFromFarm, openFarm } from "../../src/town/farmFetch";
import { readTakeLine } from "../../src/town/SendHomePicker";
import {
    TownBagStatus,
    TownBagStatusTrait,
    TownBagTrait,
    TownTakeTrait,
    townBags,
    type TravellingLoad,
} from "../../src/town/townBag";

//  The town's fetch from the farm: the town's page opens the farm's bag,
//  wallet and trip note beside its seat, commits one send with its debit,
//  and the town bag takes the load as it takes the door's. The app stands
//  in for the platform, and the room is handed the load from the bag's own
//  key, as the door's room test explains.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

async function openTown() {
    room = await startTestRoom({
        game,
        unixSeconds: outOfSeasonSeconds,
        scene: FarmOrTown,
        products,
        saves: true,
    });
    const opened = room;
    const [ada] = await opened.joinPages([{ name: "Ada" }]);
    await opened.playUntil(
        () =>
            readTrait(ada.player, TownBagStatusTrait)?.status ===
            TownBagStatus.Open,
    );
    return { opened, ada };
}

/** The farm's record: 40 eggs in the bag, 50 coins, and `note`. */
const farmRecord = (note: unknown = null) => ({
    engine: { wallet: { version: 1, state: { coins: 50 } } },
    game: { version: 1, state: { parcel: [], note } },
    entities: {
        main: {
            kits: {
                "inventory.bag": {
                    version: 2,
                    state: {
                        slots: [{ item: FarmItem.Egg, count: 40 }],
                        equipment: {},
                    },
                },
            },
        },
    },
});

/** The stand-in app, holding the farm's record. */
function hostFarm(note?: unknown) {
    const app = hostPlayerRecord({ stored: farmRecord(note), next: 7 });
    onTestFinished(app.close);
    return app;
}

/** Hands `load` to the room as the platform would hand the fetch's. */
const handLoad = (
    opened: TestRoom,
    page: TestPage,
    id: string,
    load: unknown,
) =>
    opened.runAuthoritativeSystem((step) =>
        transact(step, () => {
            const bag = townBags.for(readPlayerId(page.player));
            const queued = deliver(step, bag, bag, {
                deposit: farmToTown,
                id,
                //  Checked as the platform checks it on the way in.
                payload: farmToTown.schema.parse(load),
            });
            if (!queued.isQueued) throw new Error(queued.refusal);
        }),
    );

const pick: TravellingLoad = {
    goods: [{ item: FarmItem.Egg, count: 30 }],
    coins: 20,
};

it(
    "fetches eggs and coins off the farm in one commit, and the town says what it took",
    { timeout: 120_000 },
    async () => {
        const { opened, ada } = await openTown();
        const app = hostFarm();

        const farm = await openFarm(ada.world);
        if (typeof farm === "string") throw new Error(farm);
        expect(farm.stock).toEqual({
            goods: [{ item: FarmItem.Egg, count: 40 }],
            coins: 50,
        });
        const sent = await fetchFromFarm(farm, pick);
        await farm.record.close();

        expect(sent).toMatchObject({
            outcome: PlayerRecordCommitOutcome.Stored,
            refusal: null,
        });
        expect(app.commits).toHaveLength(1);
        const send = app.commits[0]?.send;
        expect(send).toEqual({
            deposit: "farm-to-town",
            receiver: townBags.for(readPlayerId(ada.player)).name,
            id: sent.id,
            payload: pick,
        });
        if (!send) throw new Error("The fetch sent nothing");
        //  The debit and the note ride the send's own commit.
        expect(app.commits[0]?.record).toMatchObject({
            engine: { wallet: { state: { coins: 30 } } },
            game: { state: { note: { id: sent.id, ...pick } } },
            entities: {
                main: {
                    kits: {
                        "inventory.bag": {
                            state: {
                                slots: [{ item: FarmItem.Egg, count: 10 }],
                            },
                        },
                    },
                },
            },
        });
        expect(app.closes).toBe(1);

        //  The room takes what the fetch sent, as the platform hands it on.
        await handLoad(opened, ada, send.id, send.payload);
        await opened.playUntil(() => readTakeLine(ada.world)?.id === sent.id, {
            maxSeconds: 60,
        });
        const bag = findKeyEntity(
            opened.world,
            townBags.for(readPlayerId(ada.player)),
        );
        if (!bag) throw new Error("Ada's town bag closed");
        expect(readTrait(bag, TownBagTrait)).toMatchObject({
            slots: [{ item: FarmItem.Egg, count: 30 }],
            coins: 20,
        });
        expect(readTrait(bag, TownTakeTrait)?.isPartial).toBe(false);
        expect(readTakeLine(ada.world)?.line).toBe(
            "The town took 30 eggs and 20 coins.",
        );
    },
);

it(
    "writes its own note over a door load still on its way",
    { timeout: 120_000 },
    async () => {
        const { ada } = await openTown();
        const app = hostFarm({
            id: "door-earlier",
            goods: [{ item: FarmItem.Wheat, count: 5 }],
            coins: 0,
        });

        const farm = await openFarm(ada.world);
        if (typeof farm === "string") throw new Error(farm);
        const sent = await fetchFromFarm(farm, pick);
        await farm.record.close();

        expect(sent.outcome).toBe(PlayerRecordCommitOutcome.Stored);
        expect(app.commits[0]?.record).toMatchObject({
            game: { state: { note: { id: sent.id } } },
        });
    },
);

it(
    "sends nothing for a pick the farm's bag no longer holds",
    { timeout: 120_000 },
    async () => {
        const { ada } = await openTown();
        const app = hostFarm();

        const farm = await openFarm(ada.world);
        if (typeof farm === "string") throw new Error(farm);
        const sent = await fetchFromFarm(farm, {
            goods: [{ item: FarmItem.Egg, count: 41 }],
            coins: 0,
        });
        await farm.record.close();

        expect(sent).toMatchObject({
            outcome: PlayerRecordCommitOutcome.NotSent,
            refusal: DoorRefusal.GoodsGone,
        });
        expect(app.commits).toEqual([]);
        expect(app.closes).toBe(1);
    },
);
