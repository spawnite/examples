// @vitest-environment node
import { parseWorldSettings } from "@spawnite/schema";
import { loadMap } from "@spawnite/engine";
import {
    addPlayer,
    drainEvents,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { marketSpots, type MarketSpot } from "../../src/market/layout";
import {
    defineGame,
    defineSave,
    readTrait,
    stepWorld,
    readTickRate,
    requireAuthority,
    teleport,
    setTrait,
    setSavedEntity,
    TransformTrait,
} from "@spawnite/engine/core";
import { MarketTrait } from "../../src/market/market";
import { game as marketGame, IslandScene } from "../../src/scenes/IslandScene";
import { expect, it } from "vitest";
import { game } from "../../src/tapGame";
import { readCoins } from "../../src/juice/treasury";
import {
    juicerySaves,
    readJuicery,
    SocketTrait,
} from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { HelpersTrait } from "../../src/workers/helpers";
import { checkpoint, openBareIsland, type Saved } from "../island";
import {
    tapScene,
    version50Islands,
    saveVersion50Island,
} from "../fixtures/version50";

it.each(version50Islands)(
    "opens the original island behind the $name migration case with its saved treasury",
    async (island) => {
        const saved = await saveVersion50Island(island);
        const { world } = await openBareIsland(
            saved,
            1_800_000_000,
            game,
            undefined,
            tapScene,
        );
        expect([readCoins(world), readJuicery(world)?.level]).toEqual([
            island.coins,
            island.level,
        ]);
    },
);

async function reopen(saved: Saved) {
    await loadMap("island");
    const island = await openBareIsland(
        saved,
        1_800_000_000,
        marketGame,
        undefined,
        { scene: IslandScene, name: "island" },
    );
    const { world } = island;
    return {
        island,
        save: () => checkpoint(island),
        arrive() {
            const character = spawnBareCharacter(world, {
                position: { x: -13.5, y: 0.8, z: 1 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            });
            addPlayer(world, { name: "Ada", controlled: character });
            return ([x, z]: MarketSpot, seconds = 1) => {
                for (
                    let tick = 0;
                    tick < Math.round(seconds * readTickRate(world));
                    tick++
                ) {
                    teleport(requireAuthority(world), character, {
                        position: new Vector3(x, 0.8, z),
                        keepVelocity: false,
                    });
                    stepWorld(world);
                    drainEvents(world);
                }
            };
        },
        read() {
            stepWorld(world);
            const ledgers = world.query(MarketTrait);
            expect(ledgers).toHaveLength(1);
            return readTrait(ledgers[0], MarketTrait);
        },
    };
}

it.each(version50Islands)(
    "credits the $name island once, even across an immediate checkpoint",
    async (old) => {
        const first = await reopen(await saveVersion50Island(old));
        const next = await reopen(first.save());
        expect(next.read()).toMatchObject(old.expected);
        const last = await reopen(next.save());
        expect(last.read()).toMatchObject(old.expected);
    },
);

// The market draws none of the old trees or helpers. Their records stay
// with the island, so a later version could still give them back.
it("carries the old island's own records through a market session untouched", async () => {
    const {
        worldSaves: { treasury: _, ...kept },
        tickRate: __,
        composition: ___,
        ...options
    } = game;
    // The next version of the old purchases, as a later game could read them.
    const purchases = defineSave({
        scopes: ["world"],
        each: JuiceryTrait,
        version: 9,
        migrations: { ...juicerySaves.migrations, 9: (saved) => saved },
    });
    const reader = defineGame({
        ...options,
        worldSaves: { ...kept, juicery: purchases },
    });
    const readOld = async (saved: Saved) => {
        const { world } = await openBareIsland(
            saved,
            1_800_000_000,
            reader,
            undefined,
            tapScene,
        );
        return {
            purchases: readJuicery(world),
            trees: world
                .query(SocketTrait)
                .map((socket) => readTrait(socket, SocketTrait)),
            helpers: world
                .query(HelpersTrait)
                .map((helpers) => readTrait(helpers, HelpersTrait)),
        };
    };
    const grown = await openBareIsland(
        await saveVersion50Island(version50Islands[1]),
        1_800_000_000,
        game,
        undefined,
        tapScene,
    );
    const writer = requireAuthority(grown.world);
    setTrait(writer, grown.world.query(SocketTrait)[0], SocketTrait, {
        planted: true,
        grown: 7,
    });
    setTrait(writer, grown.world.query(HelpersTrait)[0], HelpersTrait, {
        workers: 5,
    });
    const bought = {
        level: 5,
        orangeOrchard: true,
        mangoOrchard: true,
        secondPress: true,
        thirdPress: true,
        fasterHandle: true,
        citrusTwist: true,
    };
    setTrait(writer, grown.world.query(JuiceryTrait)[0], JuiceryTrait, bought);
    const old = checkpoint(grown);
    const before = await readOld(old);
    expect(before).toMatchObject({
        purchases: bought,
        trees: expect.arrayContaining([
            expect.objectContaining({ planted: true, grown: 7 }),
        ]),
        helpers: [{ workers: 5 }],
    });

    const market = await reopen(old);
    market.arrive()(marketSpots.pile);
    const again = await reopen(market.save());
    again.read();
    expect(await readOld(again.save())).toEqual(before);
});

it("still accepts a published island's visitor setting", () => {
    expect(
        parseWorldSettings(
            marketGame.worlds?.settings,
            '{"visitorsBuild":false}',
        ),
    ).toEqual({ ok: true, settings: { visitorsBuild: false } });
});

it.each(version50Islands)(
    "keeps the $name island’s first sale and both deposits through two restarts",
    async (old) => {
        const first = await reopen(await saveVersion50Island(old));
        const go = first.arrive();
        go(marketSpots.pile);
        go(marketSpots.till);
        go(marketSpots.shelf);
        go(marketSpots.tree);
        go(marketSpots.shelf, 5);
        go(marketSpots.till, 2);
        go(marketSpots.secondTree, 0.4);
        go(marketSpots.cashier, 0.4);
        const expected = {
            built: 3,
            started: true,
            sales: 1,
            coins: old.expected.coins + 11,
            paid: 2,
            extraPaid: 3,
        };
        expect(first.read()).toMatchObject({ ...expected, lastMinute: 6 });
        const second = await reopen(first.save());
        expect(second.read()).toMatchObject({ ...expected, lastMinute: 0 });
        const back = second.arrive();
        back(marketSpots.pile);
        const third = await reopen(second.save());
        expect(third.read()).toMatchObject(expected);
    },
);

it("keeps unswept coins, the basket and each improvement when the crew goes home", async () => {
    const first = await reopen(null);
    first.read();
    const { world } = first.island;
    const built = {
        coins: 51,
        tillCoins: 18,
        started: true,
        built: 9,
        slots: 5,
        firstFruit: 11,
        secondFruit: 11,
        shelfFruit: 14,
        shelfBottles: 14,
        hopper: 10,
        spout: 10,
        sales: 49,
        juiceSales: 17,
        displayLevel: 4,
        displayPaid: 0,
        treeLevel: 2,
        treePaid: 34,
        pressLevel: 3,
        pressPaid: 210,
        cashierLevel: 1,
        cashierPaid: 8,
    };
    setTrait(
        requireAuthority(world),
        world.query(MarketTrait)[0],
        MarketTrait,
        built,
    );
    const next = await reopen(first.save());
    next.arrive();
    expect(next.read()).toMatchObject({ ...built, players: 1, capacity: 4 });
});

it("restores the larger market with frozen stock and a fresh production clock", async () => {
    const first = await reopen(null);
    first.read();
    const { world } = first.island;
    const stock = {
        started: true,
        built: 12,
        slots: 5,
        displayLevel: 4,
        freezerFruit: 8,
        frozenPops: 10,
        shelfPops: 14,
        popSales: 5,
    };
    setTrait(
        requireAuthority(world),
        world.query(MarketTrait)[0],
        MarketTrait,
        { ...stock, popAtSeconds: 1234, popBuyers: 4 },
    );
    const next = await reopen(first.save());
    expect(next.read()).toMatchObject({
        ...stock,
        popAtSeconds: 0,
        popBuyers: 0,
    });
});

it("arrives inside the market even with a saved place beyond the new fence", async () => {
    const old = await openBareIsland(
        null,
        1_800_000_000,
        game,
        undefined,
        tapScene,
    );
    function attach({ world, session }: typeof old, x: number) {
        const character = spawnBareCharacter(world, {
            position: { x, y: 0.8, z: 1 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        const player = addPlayer(world, { name: "Ada", controlled: character });
        const writer = requireAuthority(world);
        session.attachPlayer(player, writer);
        setSavedEntity(writer, player, character);
        return readTrait(character, TransformTrait)?.position.x;
    }
    attach(old, 6);
    const next = await reopen(checkpoint(old));
    expect(attach(next.island, -13.5)).toBe(-13.5);
});

it.each([
    { treeLevel: 0 },
    { built: 3, slots: 0 },
    { built: 7, slots: 3, spout: 11 },
    { built: 11, frozenPops: 1 },
    { built: 11, freezerFruit: 1 },
    { built: 11, shelfPops: 1 },
    { built: 11, popSales: 1, sales: 1 },
    { built: 12, frozenPops: 11 },
    { built: 12, freezerFruit: 11 },
    { built: 12, shelfPops: 11 },
    { hopper: 11 },
    { firstFruit: 11 },
    { secondFruit: 12, treeLevel: 2 },
    { shelfFruit: 11 },
    { shelfBottles: 13, displayLevel: 3 },
    { slots: 3 },
    { cashierLevel: 32 },
    { displayPaid: 121 },
    { built: 254 },
    { built: 3, slots: 3, extraPaid: 16 },
    { coins: -18 },
    { built: 1, slots: 3, coins: 0 },
])(
    "opens a fresh playable market when the stored ledger is impossible (%j)",
    async (invalid) => {
        const first = await reopen(null);
        first.read();
        const { world } = first.island;
        setTrait(
            requireAuthority(world),
            world.query(MarketTrait)[0],
            MarketTrait,
            { started: true, built: 9, slots: 5, coins: 13, ...invalid },
        );
        const next = await reopen(first.save());
        expect(next.read()).toMatchObject({
            started: false,
            built: 0,
            coins: 0,
        });
        next.arrive()(marketSpots.pile);
        expect(next.read()?.coins).toBe(30);
    },
);
