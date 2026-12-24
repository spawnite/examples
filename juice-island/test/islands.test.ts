// @vitest-environment node
import {
    createHeadlessGame,
    createSaveSession,
    editTrait,
    HealthTrait,
    readTrait,
    requireAuthority,
    SaveHost,
    setSavedEntity,
    setTrait,
    TransformTrait,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import {
    joinPageRecord,
    SaveRecordPart,
    splitPageRecord,
    type SaveRecord,
} from "@spawnite/schema";
import { readFileSync } from "node:fs";
import { join as joinPath } from "node:path";
import { afterEach, expect, it } from "vitest";
import { game } from "../src/tapGame";

//  Two islands of the base game, with the engine's default saves: the
//  character's place and health on island B are island B's own. Back on island A the character's place and
//  health are as the visitor left them there. The visitor's records
//  travel as a room hands them between islands: the game-wide part goes
//  with the visitor, and each island keeps its own part and the visitor's
//  part on it. A record of one session is the page's layout of the three.

const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

type Parts = ReturnType<typeof splitPageRecord>;

/** Island parts nobody has written yet. */
const none: Parts = {
    [SaveRecordPart.Player]: null,
    [SaveRecordPart.PlayerWorld]: null,
    [SaveRecordPart.World]: null,
};

/** One visit to an island: its records loaded, then the player's join
 *  with the character. */
async function visit(parts: Parts) {
    const island = await createHeadlessGame({ scene: () => undefined, game });
    games.push(island);
    const { world } = island;
    const authority = requireAuthority(world);
    //  The page's one session of the three parts, which lays them out in
    //  one record, so each island's parts move as a room hands them.
    const session = createSaveSession(world, {
        game,
        host: SaveHost.Page,
        holdsWorld: true,
        account: () => ({ id: "bo" }),
    });
    const loaded = session.load(
        joinPageRecord({
            [SaveRecordPart.Player]: parts[SaveRecordPart.Player] ?? {},
            [SaveRecordPart.PlayerWorld]:
                parts[SaveRecordPart.PlayerWorld] ?? {},
            [SaveRecordPart.World]: parts[SaveRecordPart.World] ?? {},
        }),
    );
    expect(loaded.ok).toBe(true);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(world, { name: "Bo", controlled: character });
    session.attachPlayer(player, authority);
    setSavedEntity(authority, player, character);
    /** Bo's records read by the island's checkpoint, by part. */
    const leave = (): Parts => {
        const read = session.read();
        if (!read?.ok) throw new Error("The island's records did not read.");
        return splitPageRecord(
            JSON.parse(JSON.stringify(read.record)) as SaveRecord,
        );
    };
    return { world, character, leave };
}

it("keeps the character's place and health each island's own", async () => {
    //  Island A: Bo walks off and takes a hit.
    const firstA = await visit(none);
    const authorityA = requireAuthority(firstA.world);
    const moved = editTrait(authorityA, firstA.character, TransformTrait);
    moved.position.set(6, 0, 0);
    setTrait(authorityA, firstA.character, TransformTrait, moved);
    setTrait(authorityA, firstA.character, HealthTrait, {
        current: 40,
        maximum: 100,
    });
    const islandA = firstA.leave();

    //  Island B: the character's place and health are B's own.
    const onB = await visit({
        ...none,
        [SaveRecordPart.Player]: islandA[SaveRecordPart.Player],
    });
    expect(readTrait(onB.character, HealthTrait)?.current).toBe(100);
    expect(readTrait(onB.character, TransformTrait)?.position.x).toBe(0);
    const islandB = onB.leave();

    //  Island A again: the character's place and health are where Bo
    //  left them there.
    const backOnA = await visit({
        [SaveRecordPart.Player]: islandB[SaveRecordPart.Player],
        [SaveRecordPart.PlayerWorld]: islandA[SaveRecordPart.PlayerWorld],
        [SaveRecordPart.World]: islandA[SaveRecordPart.World],
    });
    expect(readTrait(backOnA.character, HealthTrait)?.current).toBe(40);
    expect(readTrait(backOnA.character, TransformTrait)?.position.x).toBe(6);
});

it("loads a player record saved with a bag and keeps the bag as it was saved", async () => {
    const saved = JSON.parse(
        readFileSync(
            joinPath(import.meta.dirname, "fixtures/player-with-bag.json"),
            "utf8",
        ),
    );
    const { leave } = await visit({
        ...none,
        [SaveRecordPart.Player]: JSON.parse(JSON.stringify(saved)),
    });
    const player = leave()[SaveRecordPart.Player] as typeof saved;
    expect(player.engine.wallet).toEqual(saved.engine.wallet);
    expect(player.entities.main).toMatchObject(saved.entities.main);
});
