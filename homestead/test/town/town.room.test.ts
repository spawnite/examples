// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    CommandStatus,
    equipProduct,
    isPlayingAlone,
    PlayersReturnedEvent,
    ProductOwnership,
    readEvents,
    readControlled,
    readPlayerId,
    readPlayerName,
    ReturnRefusal,
    sendCommand,
    teleport,
    TransformTrait,
    type Entity,
    type PlayerId,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    createTestQueue,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { FarmMapTrait } from "../../src/farm/maps";
import { SavedLandTrait } from "../../src/farm/save";
import { game } from "../../src/game";
import { townPlaces } from "../../src/maps/townPlaces";
import { readWornOutfit } from "../../src/farm/outfits";
import { products } from "../../src/products";
import { setOwnedProductsForTest } from "@spawnite/engine/testing";
import { town } from "../../src/town/town.plugin";
import { FarmOrTown } from "../../src/scenes/FarmOrTown";
import { outOfSeasonSeconds } from "../seasonHold";

//  Two players in one town room on the town's own scene: each page holds
//  the other's character and name, the room builds none of the farm, and
//  both stand where the road in arrives.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** The character `page`'s player controls on the room. */
function readCharacter(opened: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(opened.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

it(
    "seats two players in one town, each page holding the other's character, name and owned outfit, with no farm built",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({
            game,
            unixSeconds: outOfSeasonSeconds,
            scene: FarmOrTown,
            products,
            saves: true,
        });
        const opened = room;
        const [ada, bo] = await opened.joinPages([
            { name: "Ada" },
            { name: "Bo" },
        ]);
        await opened.play(2);

        const adaCharacter = readCharacter(opened, ada);
        const boCharacter = readCharacter(opened, bo);
        expect(ada.findPageEntity(boCharacter)).not.toBeNull();
        expect(bo.findPageEntity(adaCharacter)).not.toBeNull();
        expect(readPlayerName(ada.findPageEntity(bo.player))).toBe("Bo");
        expect(readPlayerName(bo.findPageEntity(ada.player))).toBe("Ada");

        //  Each arrives on the road in, facing the square.
        const [, , arrivalZ] = townPlaces.roadArrival.position;
        for (const character of [adaCharacter, boCharacter]) {
            const feet = character.get(TransformTrait)?.position;
            expect(Math.abs((feet?.z ?? 0) - arrivalZ)).toBeLessThan(1.5);
        }

        //  Ada wears the Scarecrow in Millpond teal, which needs the
        //  Scarecrow owned. Bo's page knows nothing of what Ada owns and
        //  draws her in the teal the room streams.
        //  ponytail: a test room's page brings no owned products and its
        //  world is typed read-only, so the platform's answer is written on
        //  the room's own world, which is writable at run time. An owned
        //  products option on `joinPages` lifts it.
        const roomWorld = opened.world as Parameters<
            typeof setOwnedProductsForTest
        >[0];
        setOwnedProductsForTest(roomWorld, ada.player, {
            scarecrow: ProductOwnership.Bought,
            scarecrowMillpond: ProductOwnership.Bought,
        });
        expect(
            await opened.runAuthoritativeSystem((step) =>
                equipProduct(step, ada.player, "scarecrowMillpond"),
            ),
        ).toBeNull();
        await opened.play(2);
        const adaOnBo = bo.findPageEntity(ada.player);
        expect(readWornOutfit(bo.world, adaOnBo).colour.name).toBe("Millpond");

        //  The Scarecrow refunded: Bo's page draws the default outfit, then
        //  the teal again once Ada owns the Scarecrow, with no new choice.
        setOwnedProductsForTest(roomWorld, ada.player, {
            scarecrowMillpond: ProductOwnership.Bought,
        });
        await opened.play(2);
        expect(readWornOutfit(bo.world, adaOnBo).colour.product).toBeNull();
        setOwnedProductsForTest(roomWorld, ada.player, {
            scarecrow: ProductOwnership.Bought,
            scarecrowMillpond: ProductOwnership.Bought,
        });
        await opened.play(2);
        expect(readWornOutfit(bo.world, adaOnBo).colour.name).toBe("Millpond");

        //  The farm plays alone: the town's room builds none of it.
        expect(isPlayingAlone(opened.world)).toBe(false);
        expect(opened.world.has(FarmMapTrait)).toBe(false);
        expect(opened.world.has(SavedLandTrait)).toBe(false);
    },
);

it(
    "sends a player home on the menu's Go home as the road home sends one who walks onto it",
    { timeout: 180_000 },
    async () => {
        //  A queue of the test's own answers a seat that came by Play with
        //  no origin to return to, so no page moves: a test room has no
        //  farm page to land on. The answer each player got is what the
        //  room heard of the return it asked for.
        room = await startTestRoom({
            game,
            unixSeconds: outOfSeasonSeconds,
            scene: FarmOrTown,
            products,
            saves: true,
            queue: createTestQueue(),
        });
        const opened = room;
        const [ada, bo] = await opened.joinPages([
            { name: "Ada" },
            { name: "Bo" },
        ]);
        await opened.play(2);
        const refusals = new Map<PlayerId, ReturnRefusal>();
        //  ponytail: a room's own system reads the return's answer, since
        //  readHeldEvents on a test room's world holds none of it; a
        //  testing read of the room's held events lifts it.
        /** Steps the room until `playerId`'s return is answered, a second
         *  at most. */
        const waitForReturn = async (playerId: PlayerId) => {
            for (let tick = 0; tick < 60 && !refusals.has(playerId); tick++)
                for (const { refused } of await opened.runAuthoritativeSystem(
                    (step) =>
                        [...readEvents(step, PlayersReturnedEvent)].map(
                            ({ record }) => record,
                        ),
                ))
                    for (const { playerId: id, reason } of refused)
                        refusals.set(id, reason);
        };
        const adaId = readPlayerId(ada.player);
        const boId = readPlayerId(bo.player);

        //  Bo walks onto the road home.
        const boCharacter = readCharacter(opened, bo);
        const [x, y, z] = townPlaces.road;
        await opened.runAuthoritativeSystem((step) =>
            teleport(step, boCharacter, {
                position: { x, y, z },
                keepVelocity: false,
            }),
        );
        await waitForReturn(boId);
        expect(refusals.has(adaId)).toBe(false);

        //  Ada presses Go home on the square.
        const pressed = await opened.playUntil(
            sendCommand(ada.world, town.commands.goHome, {}),
        );
        expect(pressed.status).toBe(CommandStatus.Accepted);
        await waitForReturn(adaId);

        expect(refusals.get(adaId)).toBe(ReturnRefusal.NoOrigin);
        expect(refusals.get(boId)).toBe(ReturnRefusal.NoOrigin);
    },
);
