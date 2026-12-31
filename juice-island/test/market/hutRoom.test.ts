import { afterEach, expect, it, vi } from "vitest";
import {
    CommandStatus,
    createGameWorld,
    readTickRate,
    readTrait,
    requireAuthority,
    sendCommand,
    stepWorld,
    teleport,
} from "@spawnite/engine/core";
import {
    addPlayer,
    dropPlayer,
    drainEvents,
    joinPage,
    readHeldEvents,
    rejoinPlayer,
    setWorldRole,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { game } from "../../src/game";
import { Upgrade } from "../../src/market/hut";
import { marketSpots } from "../../src/market/layout";
import {
    MarketAction,
    MarketMovedEvent,
    MarketSite,
    MarketTrait,
    type MarketMove,
    type Market,
} from "../../src/market/market";
import { markets } from "../../src/market/markets";
import { MarketSession } from "../../src/market/session";
import { layMarketFloor } from "./floor";

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    for (const world of worlds.splice(0)) world.destroy();
});

function open(role: WorldRole) {
    const world = createGameWorld(game);
    worlds.push(world);
    setWorldRole(world, role);
    return world;
}

function visit(start: Partial<Market> = {}) {
    const room = open(WorldRole.Room);
    layMarketFloor(room);
    const rate = readTickRate(room);
    const [x, z] = marketSpots.basket;
    function arrive(name: string, aside = 0) {
        const character = spawnBareCharacter(room, {
            position: { x: x + aside, y: 0.8, z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        const player = addPlayer(room, { name, controlled: character });
        const page = open(WorldRole.Page);
        const joined = joinPage(room, page, { player });
        return {
            player,
            character,
            page,
            joined,
            hold(upgrade = Upgrade.Tree, level = 1, held = true) {
                const result = sendCommand(page, markets.commands.holdUpgrade, {
                    upgrade,
                    level,
                    held,
                });
                joined.send();
                return result;
            },
            read() {
                return readTrait(page.query(MarketTrait)[0], MarketTrait);
            },
        };
    }
    // Seed the room before the first welcome. Every purchase uses the real command and stream.
    const first = vi.spyOn(MarketSession.prototype, "advance");
    stepWorld(room);
    const [session] = first.mock.contexts;
    first.mockRestore();
    if (!(session instanceof MarketSession))
        throw new Error("The market did not open");
    Object.assign(
        session.market,
        { started: true, built: 9, coins: 600, slots: 5 },
        start,
    );
    stepWorld(room);
    const owner = arrive("Ada");
    //  Beside her: two on one spot push each other, which ends a hold.
    const friend = arrive("Bea", 0.8);
    const moves: MarketMove[] = [];
    function wait(seconds: number, renew?: () => void) {
        for (let tick = 0; tick < Math.round(seconds * rate); tick++) {
            if (tick % Math.round(0.12 * rate) === 0) renew?.();
            stepWorld(owner.page);
            stepWorld(friend.page);
            stepWorld(room);
            owner.joined.receive();
            friend.joined.receive();
            moves.push(...readHeldEvents(friend.page, MarketMovedEvent));
            drainEvents(friend.page);
        }
    }
    wait(0.1);
    return { room, owner, friend, wait, session, moves };
}

it("shares one stream between two pages and buys only the quoted level", async () => {
    const { owner, friend, wait, session, moves } = visit();
    const together = () => {
        void friend.hold();
        void owner.hold();
    };
    wait(0.25, together);
    expect(owner.read()).toMatchObject({ coins: 600, treePaid: 0 });
    wait(0.4, together);
    expect(owner.read()).toMatchObject({ coins: 523, treePaid: 77 });
    expect(friend.read()).toEqual(owner.read());
    expect(
        session.moves.find((move) => move.action === MarketAction.Pay),
    ).toMatchObject({ site: MarketSite.Basket, character: owner.character });
    void owner.hold(Upgrade.Tree, 1, false);
    wait(0.5, () => void friend.hold());
    expect(
        moves.filter((move) => move.action === MarketAction.Build),
    ).toMatchObject([{ site: MarketSite.Basket, coins: 150 }]);
    wait(1.6, together);
    expect(friend.read()).toMatchObject({
        coins: 450,
        treePaid: 0,
        treeLevel: 2,
    });
    expect(owner.read()).toEqual(friend.read());
    expect(
        moves
            .filter((move) => move.action === MarketAction.Pay)
            .reduce((sum, move) => sum + move.coins, 0),
    ).toBe(150);
    const stale = owner.hold();
    wait(0.05);
    expect(await stale).toMatchObject({
        status: CommandStatus.Refused,
        reason: "upgrade-changed",
    });
});

it("refuses a hold until both the basket and the runner are built", async () => {
    const { owner, wait, session } = visit({ built: 8 });
    const locked = owner.hold();
    wait(0.05);
    expect(await locked).toMatchObject({
        status: CommandStatus.Refused,
        reason: "hut-locked",
    });
    session.market.built = 9;
    wait(0.3);
    expect(owner.read()).toMatchObject({ coins: 600, treePaid: 0 });
    wait(0.4, () => void owner.hold());
    expect(owner.read()?.treePaid).toBe(21);
});

it("cancels on movement within the hut, leaving the shared deposit for a friend", () => {
    const { owner, friend, room, wait } = visit();
    wait(0.5, () => void owner.hold());
    expect(owner.read()?.treePaid).toBe(42);
    const [x, z] = marketSpots.basket;
    teleport(requireAuthority(room), owner.character, {
        position: new Vector3(x + 0.2, 0.8, z),
        keepVelocity: false,
    });
    wait(0.6);
    expect(friend.read()?.treePaid).toBe(42);
    wait(1.3, () => void friend.hold());
    expect(owner.read()).toMatchObject({
        coins: 450,
        treeLevel: 2,
        treePaid: 0,
    });
});

it("forgets a hold even when a player reconnects before the next tick", () => {
    const { owner, room, wait, friend } = visit();
    wait(0.5, () => void owner.hold());
    expect(friend.read()?.treePaid).toBe(42);
    dropPlayer(room, owner.player);
    rejoinPlayer(room, owner.player);
    for (let tick = 0; tick < readTickRate(room); tick++) stepWorld(room);
    friend.joined.receive();
    expect(friend.read()?.treePaid).toBe(42);
});

it("pauses on release, then requires a new dwell to change tracks", () => {
    const { owner, wait } = visit();
    wait(0.4, () => void owner.hold(Upgrade.Press));
    expect(owner.read()?.pressPaid).toBe(25);
    void owner.hold(Upgrade.Press, 1, false);
    wait(0.2);
    expect(owner.read()?.pressPaid).toBe(25);
    wait(0.25, () => void owner.hold(Upgrade.Cashier));
    wait(0.25, () => void owner.hold(Upgrade.Tree));
    expect(owner.read()).toMatchObject({
        coins: 575,
        pressPaid: 25,
        cashierPaid: 0,
        treePaid: 0,
    });
});

it("expires a missing release, with no charge beyond the last renewal's lease", () => {
    const { owner, wait } = visit();
    wait(0.4, () => void owner.hold(Upgrade.Press));
    void owner.hold(Upgrade.Press);
    wait(1);
    const paid = owner.read()!.pressPaid;
    expect(paid).toBeGreaterThanOrEqual(100);
    expect(paid).toBeLessThanOrEqual(114);
    wait(0.25, () => void owner.hold(Upgrade.Press));
    expect(owner.read()?.pressPaid).toBe(paid);
});

it("caps parallel streams at the shared wallet and replicates large deposits", () => {
    const { owner, friend, wait, session } = visit({
        coins: 631,
        pressLevel: 3,
        cashierLevel: 3,
    });
    wait(1, () => {
        void owner.hold(Upgrade.Press, 3);
        void friend.hold(Upgrade.Cashier, 3);
    });
    const { pressPaid, cashierPaid, coins } = owner.read()!;
    expect(coins).toBe(0);
    expect(pressPaid + cashierPaid).toBe(631);
    expect(Math.min(pressPaid, cashierPaid)).toBeGreaterThan(255);
    expect(friend.read()).toEqual(owner.read());
    session.market.coins = 5000;
    wait(1.6, () => {
        void owner.hold(Upgrade.Press, 3);
        void friend.hold(Upgrade.Cashier, 3);
    });
    expect(friend.read()).toMatchObject({
        pressLevel: 4,
        cashierLevel: 4,
        pressPaid: 0,
        cashierPaid: 0,
        coins: 1311,
    });
});

it("refuses to buy remotely or past the final level", async () => {
    const { owner, friend, room, wait } = visit({ cashierLevel: 4 });
    teleport(requireAuthority(room), owner.character, {
        position: new Vector3(-13.5, 0.8, 1),
        keepVelocity: false,
    });
    const away = owner.hold();
    const max = friend.hold(Upgrade.Cashier, 4);
    wait(0.1);
    expect(await away).toMatchObject({
        status: CommandStatus.Refused,
        reason: "away-from-hut",
    });
    expect(await max).toMatchObject({
        status: CommandStatus.Refused,
        reason: "upgrade-changed",
    });
});

it("signals an empty wallet once per hold and keeps the last coin on the track", () => {
    const { owner, wait, moves } = visit({ coins: 1 });
    wait(1, () => void owner.hold());
    expect(owner.read()).toMatchObject({ coins: 0, treePaid: 1 });
    expect(
        moves.filter((move) => move.action === MarketAction.Empty),
    ).toMatchObject([{ site: MarketSite.Basket }]);
});
