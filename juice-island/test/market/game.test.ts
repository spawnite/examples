import { afterEach, expect, it } from "vitest";
import {
    createGameWorld,
    defineGame,
    readTrait,
    readTickRate,
    requireAuthority,
    stepWorld,
    spawn,
    teleport,
    UpperBodyClipTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    drainEvents,
    dropPlayer,
    joinPage,
    readHeldEvents,
    rejoinPlayer,
    removePlayer,
    setWorldRole,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { game } from "../../src/game";
import { game as tapGame } from "../../src/tapGame";
import { marketSpots, type MarketSpot } from "../../src/market/layout";
import {
    MarketAction,
    MarketLoadTrait,
    MarketMovedEvent,
    MarketPersonTrait,
    MarketRole,
    MarketTrait,
} from "../../src/market/market";
import { layMarketFloor } from "./floor";

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

function open(role = WorldRole.Room, version = game) {
    const world = createGameWorld(version);
    worlds.push(world);
    setWorldRole(world, role);
    if (role === WorldRole.Room) layMarketFloor(world);
    return world;
}
type MarketWorld = ReturnType<typeof open>;

function arrive(world: MarketWorld, name: string) {
    const character = spawnBareCharacter(world, {
        position: { x: -13.5, y: 0.8, z: 1 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(world, { name, controlled: character });
    return { player, character };
}

function readMarket(world: MarketWorld) {
    const [market] = world.query(MarketTrait);
    return market && readTrait(market, MarketTrait);
}

function stand(world: MarketWorld, character: Entity, spot: MarketSpot) {
    teleport(requireAuthority(world), character, {
        position: new Vector3(spot[0], 0.8, spot[1]),
        keepVelocity: false,
    });
}

it("shares the first pile with two pages once and leaves another island alone", () => {
    const room = open();
    const other = open();
    const owner = arrive(room, "Ada");
    const friend = arrive(room, "Bea");
    arrive(other, "Ada");
    stepWorld(room);
    stepWorld(other);
    const host = joinPage(room, open(WorldRole.Page), { player: owner.player });
    const guest = joinPage(room, open(WorldRole.Page), {
        player: friend.player,
    });
    stand(room, friend.character, marketSpots.pile);
    stepWorld(room);
    for (const page of [host, guest]) {
        page.receive();
        expect(readMarket(page.world)).toMatchObject({
            started: true,
            coins: 30,
            players: 2,
            capacity: 8,
        });
        expect(
            readHeldEvents(page.world, MarketMovedEvent).map(
                ({ action }) => action,
            ),
        ).toEqual([MarketAction.Start]);
    }
    expect(readMarket(other)).toMatchObject({
        started: false,
        coins: 0,
        players: 1,
    });
});

it("keeps a departing player's own basket without counting a dropped seat", () => {
    const world = open();
    const { player, character } = arrive(world, "Ada");
    function stay(spot: MarketSpot, carrier = character) {
        for (let tick = 0; tick < readTickRate(world); tick++) {
            stand(world, carrier, spot);
            stepWorld(world);
            drainEvents(world);
        }
    }
    stay(marketSpots.pile);
    stay(marketSpots.till);
    stay(marketSpots.shelf);
    stay(marketSpots.tree);
    expect(readTrait(character, MarketLoadTrait)?.goods).toBe("LL");
    expect(readTrait(character, UpperBodyClipTrait)?.name).toBe("carry-crate");
    expect(world.query(MarketPersonTrait)).toHaveLength(1);
    dropPlayer(world, player);
    stepWorld(world);
    expect(readMarket(world)?.players).toBe(0);
    rejoinPlayer(world, player);
    stepWorld(world);
    expect(readTrait(character, MarketLoadTrait)?.goods).toBe("LL");
    removePlayer(world, player);
    const friend = arrive(world, "Bea");
    const back = arrive(world, "Ada");
    stepWorld(world);
    expect(readTrait(friend.character, MarketLoadTrait)?.goods).toBe("");
    expect(readTrait(back.character, MarketLoadTrait)?.goods).toBe("LL");
    expect(readTrait(back.character, UpperBodyClipTrait)?.name).toBe(
        "carry-crate",
    );
    stay(marketSpots.shelf, back.character);
    expect(readTrait(back.character, UpperBodyClipTrait)?.name).toBe("");
    expect(readMarket(world)).toMatchObject({
        built: 3,
        coins: 10,
        players: 2,
    });
});

it.each(
    [5, 6, 7].flatMap((home) =>
        [true, false].map((oldRoom) => ({ home, oldRoom })),
    ),
)(
    "refuses a welcome from market $home (old room $oldRoom)",
    ({ home, oldRoom }) => {
        const { tickRate: _rate, composition: _composition, ...options } = game;
        const preview = defineGame({
            ...options,
            plugins: game.plugins.map((plugin) =>
                plugin.name === "markets"
                    ? { ...plugin, options: { home } }
                    : plugin,
            ),
        });
        const room = open(WorldRole.Room, oldRoom ? preview : game);
        const page = open(WorldRole.Page, oldRoom ? game : preview);
        expect(() => joinPage(room, page)).toThrow(/reload the page/);
    },
);

it.each([true, false])(
    "rejects a mixed welcome with reload instructions (old room %s)",
    (oldRoom) => {
        const room = open(WorldRole.Room, oldRoom ? tapGame : game);
        const page = open(WorldRole.Page, oldRoom ? game : tapGame);
        expect(() => joinPage(room, page)).toThrow(/reload the page/);
    },
);

it.each([
    { label: "till", spot: marketSpots.till, coins: 30, built: 0, left: 25 },
    {
        label: "second tree",
        spot: marketSpots.secondTree,
        coins: 16,
        built: 3,
        left: 0,
    },
    {
        label: "cashier",
        spot: marketSpots.cashier,
        coins: 16,
        built: 3,
        left: 0,
    },
])(
    "waits for a fresh entry if the $label appeared during disconnection",
    ({ spot, coins, built, left }) => {
        const room = open();
        const owner = arrive(room, "Ada");
        const friend = arrive(room, "Bea");
        const stay = (where: MarketSpot, seconds = 1.5) => {
            for (let tick = 0; tick < readTickRate(room) * seconds; tick++) {
                stand(room, owner.character, where);
                stepWorld(room);
                drainEvents(room);
            }
        };
        stand(room, friend.character, spot);
        stepWorld(room);
        dropPlayer(room, friend.player);
        stay(marketSpots.pile);
        if (built) {
            stay(marketSpots.till);
            stay(marketSpots.shelf);
            stay(marketSpots.tree);
            stay(marketSpots.shelf, 5);
            stay(marketSpots.till, 2);
        }
        expect(readMarket(room)).toMatchObject({ coins, built });
        rejoinPlayer(room, friend.player);
        stand(room, friend.character, spot);
        stay(marketSpots.spawn, 2);
        expect(readMarket(room)).toMatchObject({
            coins,
            built,
            paid: 0,
            extraPaid: 0,
        });
        expect(readTrait(friend.character, MarketLoadTrait)).toMatchObject({
            needsExit: true,
            buying: "",
        });
        stand(room, friend.character, marketSpots.spawn);
        stepWorld(room);
        expect(readTrait(friend.character, MarketLoadTrait)?.needsExit).toBe(
            false,
        );
        stand(room, friend.character, spot);
        stay(marketSpots.spawn, 2);
        expect(readMarket(room)?.coins).toBe(left);
    },
);

it.each([
    { ticks: 0, seconds: 0.2, paid: 0 },
    { ticks: 1, seconds: 0.2, paid: 0 },
    { ticks: 0, seconds: 0.4, paid: 2 },
    { ticks: 1, seconds: 0.4, paid: 2 },
])(
    "stops payment after $paid coins even with $ticks ticks away",
    ({ ticks, seconds, paid }) => {
        const room = open();
        const { player, character } = arrive(room, "Bea");
        stand(room, character, marketSpots.pile);
        stepWorld(room);
        stand(room, character, marketSpots.till);
        for (let tick = 0; tick < readTickRate(room) * seconds; tick++)
            stepWorld(room);
        expect(readMarket(room)).toMatchObject({ coins: 30 - paid, paid });
        dropPlayer(room, player);
        for (let tick = 0; tick < ticks; tick++) stepWorld(room);
        rejoinPlayer(room, player);
        for (let tick = 0; tick < readTickRate(room); tick++) stepWorld(room);
        expect(readMarket(room)).toMatchObject({ coins: 30 - paid, paid });
        expect(readTrait(character, MarketLoadTrait)).toMatchObject({
            needsExit: true,
            paying: false,
            buying: "",
        });
        stand(room, character, marketSpots.spawn);
        stepWorld(room);
        stand(room, character, marketSpots.till);
        for (let tick = 0; tick < readTickRate(room); tick++) stepWorld(room);
        expect(readMarket(room)).toMatchObject({
            coins: 25,
            built: 1,
            paid: 0,
        });
    },
);

it("shows the same four helpers to a visitor as to the island owner", () => {
    const room = open();
    spawn(requireAuthority(room), {
        traits: [
            MarketTrait({
                started: true,
                built: 15,
                orangeTrees: 1,
                secondRunner: true,
                slots: 5,
            }),
        ],
    });
    const owner = arrive(room, "Ada");
    const friend = arrive(room, "Bea");
    for (let tick = 0; tick < 2 * readTickRate(room); tick++) stepWorld(room);
    expect(readMarket(room)?.built).toBe(15);
    for (const { player } of [owner, friend]) {
        const page = joinPage(room, open(WorldRole.Page), { player });
        const helpers = page.world
            .query(MarketPersonTrait)
            .map((entity) => readTrait(entity, MarketPersonTrait))
            .filter((person) => person && person.kind !== MarketRole.Shopper)
            .map((person) => [person?.number, person?.kind]);
        expect(helpers).toEqual(
            expect.arrayContaining([
                [0, MarketRole.Cashier],
                [1, MarketRole.Runner],
                [2, MarketRole.Runner],
                [3, MarketRole.Picker],
            ]),
        );
        expect(helpers).toHaveLength(4);
    }
});
