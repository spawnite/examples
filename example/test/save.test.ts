// @vitest-environment node
import {
    addTrait,
    createGameWorld,
    createSaveSession,
    declaredOwners,
    SaveHost,
    requireAuthority,
    requireMatch,
    WalletTrait,
    type SaveSession,
} from "@spawnite/engine/core";
import { endMatch, MatchOutcome, MatchTrait } from "@spawnite/engine/matches";
import { addPlayer } from "@spawnite/engine/testing";
import { afterEach, expect, it } from "vitest";
import { game } from "../src/game";
import {
    countRunsWon,
    readRunsWon,
    setRunsWon,
} from "../src/behaviours/runs.plugin";

import { Lobby } from "../src/scenes/Lobby";

//  The example keeps where the player's character stands, from the engine's
//  position save, and on the player entity the player's wallet coins and
//  runs won, its own part.

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

/** A world with the player entity
 *  and the player's save session. */
function openSession() {
    const world = createGameWorld(game);
    worlds.push(world);
    const player = addPlayer(world, { name: "Ada" });
    const session = createSaveSession(world, {
        account: () => ({ id: "player" }),
    });
    return { world, player, session };
}

/** The record the session holds now, as a write would read it. */
function readRecord(session: SaveSession) {
    const read = session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    return read.record;
}

it("restores the player's won runs onto the player entity on return", () => {
    const first = openSession();
    first.session.load(null);
    first.session.attachPlayer(first.player, requireAuthority(first.world));
    setRunsWon(requireAuthority(first.world), first.player, 3);
    const record: unknown = JSON.parse(
        JSON.stringify(readRecord(first.session)),
    );

    const next = openSession();
    expect(next.session.load(record)).toMatchObject({ ok: true });
    next.session.attachPlayer(next.player, requireAuthority(next.world));
    expect(readRunsWon(next.player)).toBe(3);
    expect(readRecord(next.session)).toEqual(record);
});

it("carries the player's wallet coins on the player entity, so a run's coins reach the lobby", () => {
    const first = openSession();
    first.session.load(null);
    first.session.attachPlayer(first.player, requireAuthority(first.world));
    addTrait(requireAuthority(first.world), first.player, WalletTrait, {
        coins: 4,
    });
    const record: unknown = JSON.parse(
        JSON.stringify(readRecord(first.session)),
    );

    const next = openSession();
    next.session.load(record);
    next.session.attachPlayer(next.player, requireAuthority(next.world));
    expect(next.player.get(WalletTrait)?.coins).toBe(4);
});

it("refuses a save whose run count is no whole number from 0", () => {
    const { session } = openSession();
    expect(
        session.load({ game: { version: 1, state: { runsWon: -1 } } }),
    ).toMatchObject({ ok: false, key: "game" });
});

it("counts a won match once for each player", () => {
    const { world, player: character } = openSession();
    const match = requireMatch(world, world.spawn(MatchTrait));
    countRunsWon(requireAuthority(world), world);
    expect(readRunsWon(character)).toBe(0);

    endMatch(requireAuthority(world), match, {
        outcome: MatchOutcome.Victory,
    });
    countRunsWon(requireAuthority(world), world);
    countRunsWon(requireAuthority(world), world);
    expect(readRunsWon(character)).toBe(1);
});

it("stops counting at the largest whole number a save holds, so a read stays one its schema takes", () => {
    const { world, player: character } = openSession();
    setRunsWon(requireAuthority(world), character, Number.MAX_SAFE_INTEGER);
    endMatch(
        requireAuthority(world),
        requireMatch(world, world.spawn(MatchTrait)),
        { outcome: MatchOutcome.Victory },
    );
    countRunsWon(requireAuthority(world), world);
    expect(readRunsWon(character)).toBe(Number.MAX_SAFE_INTEGER);
});

it("keeps the player's character save, wallet and runs on the game its room mounts, the world's saves in a world's record, and leaves out what a room may not keep", () => {
    expect(game.playerState).toBeDefined();
    expect(game.saves).toEqual({});
    expect(
        declaredOwners(game, { host: SaveHost.Room, holdsWorld: true }).map(
            ({ key, record }) => `${record}:${key}`,
        ),
    ).toEqual([
        "player:engine.stats",
        "player:engine.wallet",
        "player:engine.equipped",
        "player:kits.characters.respawnPoint",
        "player:game",
        "player-world:engine.position",
        "player-world:engine.health",
        //  Kept only by a room that holds a world, which the example's
        //  rooms do not; its random stream is a room's own.
        "world:engine.levels",
    ]);
    expect(typeof Lobby).toBe("function");
});
