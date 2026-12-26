// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    findKeyEntity,
    readPlayerId,
    readTrait,
    setTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { FarmItem, itemMaxStack } from "../../src/farm/items";
import { game } from "../../src/game";
import { products } from "../../src/products";
import { FarmOrTown } from "../../src/scenes/FarmOrTown";
import { outOfSeasonSeconds } from "../seasonHold";
import {
    homeBatchCoins,
    TownBagStatus,
    TownBagStatusTrait,
    TownBagTrait,
    TownTakeTrait,
    townBags,
    townBagSlots,
} from "../../src/town/townBag";
import { openFarmGate, sendFromFarm } from "./farmGate";

//  The door's load into the town bag and the way home. The room is handed
//  the load from `farmGate.ts`'s gate, which the bag's hook takes as it
//  takes a page's. After each case every good and coin sent is in exactly
//  one place.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

const findBag = (opened: TestRoom, page: TestPage) =>
    findKeyEntity(opened.world, townBags.for(readPlayerId(page.player)));

const readBag = (opened: TestRoom, page: TestPage) => {
    const bag = findBag(opened, page);
    return bag ? readTrait(bag, TownBagTrait) : null;
};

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
    await openFarmGate(opened, ada);
    return { opened, ada };
}

it(
    "takes a door's load whole into the town bag",
    { timeout: 120_000 },
    async () => {
        const { opened, ada } = await openTown();
        const sent = await sendFromFarm(opened, ada, "door-whole", {
            goods: [{ item: FarmItem.Wheat, count: 5 }],
            coins: 20,
        });
        expect(sent.isApplied).toBe(true);
        await opened.playUntil(
            () => {
                const bag = findBag(opened, ada);
                return (
                    !!bag && readTrait(bag, TownTakeTrait)?.id === "door-whole"
                );
            },
            { maxSeconds: 60 },
        );
        expect(readBag(opened, ada)).toMatchObject({
            slots: [{ item: FarmItem.Wheat, count: 5 }],
            coins: 20,
            returning: [],
        });
    },
);

/** Sets `page`'s town bag to `slots` and `coins`, nothing on its way. */
const setBag = (
    opened: TestRoom,
    page: TestPage,
    slots: { item: FarmItem; count: number }[],
    coins: number,
) =>
    opened.runAuthoritativeSystem((step) =>
        setTrait(step, findBag(opened, page)!, TownBagTrait, {
            slots,
            coins,
            returning: [],
            returningCoins: 0,
            homeBatches: 0,
        }),
    );

it(
    "takes a door's load in part, and sends the rest home in one batch",
    { timeout: 120_000 },
    async () => {
        const { opened, ada } = await openTown();
        //  Every slot taken: 600 wheat, and stone to the brim in the rest.
        const stone = Array.from({ length: townBagSlots - 1 }, () => ({
            item: FarmItem.Stone,
            count: itemMaxStack,
        }));
        await setBag(
            opened,
            ada,
            [{ item: FarmItem.Wheat, count: 600 }, ...stone],
            0,
        );
        await sendFromFarm(opened, ada, "door-part", {
            goods: [
                { item: FarmItem.Wheat, count: 400 },
                { item: FarmItem.Stone, count: 3 },
            ],
            coins: 7,
        });
        await opened.playUntil(() => readBag(opened, ada)?.homeBatches === 1, {
            maxSeconds: 60,
        });
        const bag = findBag(opened, ada)!;
        expect(readTrait(bag, TownTakeTrait)).toMatchObject({
            id: "door-part",
            isPartial: true,
        });
        //  The town took 399 wheat and the coins, and the wheat that did
        //  not fit and the stone behind it left the bag in one batch home,
        //  whose landing on the farm the farm's own test covers.
        expect(readTrait(bag, TownTakeTrait)?.taken).toEqual({
            goods: [{ item: FarmItem.Wheat, count: 399 }],
            coins: 7,
        });
        expect(readBag(opened, ada)).toMatchObject({
            slots: [{ item: FarmItem.Wheat, count: itemMaxStack }, ...stone],
            coins: 7,
            returning: [],
            returningCoins: 0,
            homeBatches: 1,
        });
    },
);

it(
    "keeps a load the town took in the bag when the tab closes in town",
    { timeout: 120_000 },
    async () => {
        const { opened, ada } = await openTown();
        await sendFromFarm(opened, ada, "door-kept", {
            goods: [{ item: FarmItem.Egg, count: 4 }],
            coins: 9,
        });
        await opened.playUntil(() => readBag(opened, ada)?.slots.length === 1, {
            maxSeconds: 60,
        });
        await ada.leave();
        await opened.play(2);
        const [again] = await opened.joinPages([{ name: "Ada" }]);
        await opened.playUntil(
            () =>
                readTrait(again.player, TownBagStatusTrait)?.status ===
                TownBagStatus.Open,
            { maxSeconds: 60 },
        );
        expect(readBag(opened, again)).toMatchObject({
            slots: [{ item: FarmItem.Egg, count: 4 }],
            coins: 9,
            returning: [],
        });
    },
);

it(
    "keeps what the send limit holds back through a departure, and the next visit sends it home",
    { timeout: 180_000 },
    async () => {
        const { opened, ada } = await openTown();
        //  Six batches: the platform takes five sends a minute to one
        //  record, so the sixth waits as the player leaves.
        await opened.runAuthoritativeSystem((step) =>
            setTrait(step, findBag(opened, ada)!, TownBagTrait, {
                slots: [],
                coins: 0,
                returning: [],
                returningCoins: homeBatchCoins * 6,
                homeBatches: 0,
            }),
        );
        await opened.playUntil(() => readBag(opened, ada)?.homeBatches === 5, {
            maxSeconds: 60,
        });
        await ada.leave();
        await opened.play(2);
        const [again] = await opened.joinPages([{ name: "Ada" }]);
        await opened.playUntil(
            () =>
                readTrait(again.player, TownBagStatusTrait)?.status ===
                TownBagStatus.Open,
            { maxSeconds: 60 },
        );
        expect(readBag(opened, again)).toMatchObject({
            returningCoins: homeBatchCoins,
            homeBatches: 5,
        });
        await opened.playUntil(
            () => readBag(opened, again)?.homeBatches === 6,
            { maxSeconds: 90 },
        );
        expect(readBag(opened, again)?.returningCoins).toBe(0);
    },
);
