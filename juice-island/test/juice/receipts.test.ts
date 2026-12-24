import { expect, it } from "vitest";
import {
    createGameWorld,
    defineGame,
    findCharacter,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { addCargo, moveCargo } from "@spawnite/engine/carrying";
import {
    addPlayer,
    readHeldEvents,
    joinPage,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { game } from "../../src/tapGame";
import { chain } from "../../src/juice/chain";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { limeJuice, orangeJuice } from "../../src/juice/cargo";
import { findCounter, TreasuryReceiptEvent } from "../../src/juice/stations";
import { readCoins } from "../../src/juice/treasury";
import { join, openBareIslandAt, step, stepRendered } from "../island";

it("refuses a page from before receipts at welcome, before any sale", async () => {
    const { world } = await openBareIslandAt(
        2,
        null,
        undefined,
        game,
        WorldRole.Room,
    );
    const { tickRate: _tickRate, composition: _composition, ...options } = game;
    const { options: _receipts, ...formerChain } = chain;
    const previous = defineGame({
        ...options,
        plugins: game.plugins.map((plugin) =>
            plugin === chain ? formerChain : plugin,
        ),
    });
    const page = createGameWorld(previous);
    setWorldRole(page, WorldRole.Page);
    try {
        expect(() => joinPage(world, page)).toThrow(
            /treasuryReceipts.*reload the page/,
        );
    } finally {
        page.destroy();
    }
});

it.each(["room", "page"])(
    "asks for a reload at welcome when only the %s uses the old opening prices",
    async (older) => {
        const {
            tickRate: _tickRate,
            composition: _composition,
            ...options
        } = game;
        const previous = defineGame({
            ...options,
            plugins: game.plugins.map((plugin) =>
                plugin === chain
                    ? { ...chain, options: { treasuryReceipts: true } }
                    : plugin,
            ),
        });
        const { world } = await openBareIslandAt(
            1,
            null,
            undefined,
            older === "room" ? previous : game,
            WorldRole.Room,
        );
        const page = createGameWorld(older === "page" ? previous : game);
        setWorldRole(page, WorldRole.Page);
        try {
            expect(() => joinPage(world, page)).toThrow(/reload the page/);
        } finally {
            page.destroy();
        }
    },
);

it("welcomes matching pages and delivers only the island sale to each once, without replay on a later join", async () => {
    const { world } = await openBareIslandAt(
        2,
        null,
        undefined,
        game,
        WorldRole.Room,
    );
    const player = addPlayer(world, { name: "Ada" });
    const character = findCharacter(world, player)!;
    await stepRendered(world);
    const pages = [
        createGameWorld(game),
        createGameWorld(game),
        createGameWorld(game),
    ];
    try {
        for (const page of pages) setWorldRole(page, WorldRole.Page);
        const seller = joinPage(world, pages[0], { player });
        const observer = joinPage(world, pages[1]);
        expect(readCoins(seller.world)).toBe(readCoins(world));
        const writer = requireAuthority(world);
        addCargo(writer, character, [
            { cargo: limeJuice },
            { cargo: limeJuice },
        ]);
        moveCargo(writer, {
            from: character,
            to: findCounter(world)!,
            count: 2,
        });
        await stepRendered(world);
        for (const joined of [seller, observer]) {
            joined.receive();
            expect(readHeldEvents(joined.world, TreasuryReceiptEvent)).toEqual([
                { cargo: "lime-juice", count: 2, coins: 12, unit: 6 },
            ]);
            expect(readCoins(joined.world)).toBe(readCoins(world));
        }
        const late = joinPage(world, pages[2]);
        late.receive();
        expect(readHeldEvents(late.world, TreasuryReceiptEvent)).toEqual([]);
    } finally {
        for (const page of pages) page.destroy();
    }
});

it("keeps a mixed sale whole without inventing a single bottle price", async () => {
    const { world } = await openBareIslandAt(2);
    const { character } = join(world);
    await stepRendered(world);
    const writer = requireAuthority(world);
    addCargo(writer, character, [{ cargo: limeJuice }, { cargo: orangeJuice }]);
    moveCargo(writer, { from: character, to: findCounter(world)!, count: 2 });
    expect(readHeldEvents(world, TreasuryReceiptEvent)).toEqual([
        { cargo: "", count: 2, coins: 15, unit: 0 },
    ]);
});

it.each([true, false])(
    "reports a departure bonus only for a full boat (full %s)",
    async (full) => {
        const { world } = await openBareIslandAt(3);
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            state: BoatState.Moored,
            sailed: 1,
            asks: [12],
            loaded: [full ? 12 : 10],
            stacked: 1,
            waitLeftSeconds: 0,
        });
        const before = readCoins(world)!;
        step(world);
        const receipts = readHeldEvents(world, TreasuryReceiptEvent);
        expect(readCoins(world)).toBe(before + (full ? 36 : 0));
        expect(receipts).toEqual(
            full ? [{ count: 0, cargo: "", coins: 36, unit: 0 }] : [],
        );
    },
);
