// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import {
    createGameWorld,
    createSaveSession,
    readTrait,
    requireAuthority,
    SaveHost,
    stepWorld,
} from "@spawnite/engine/core";
import { sendCommand } from "@spawnite/engine";
import { addPlayer } from "@spawnite/engine/testing";
import { SaveRecordPart } from "@spawnite/schema";
import { game } from "../../src/game";
import { Lesson, LessonsSeenTrait } from "../../src/hud/lessons";
import { lessons } from "../../src/hud/lessons.plugin";

//  What a player was taught: the page tells the room each line it showed,
//  and the player's own record keeps it, in every world.

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

/** A world with a player, whose own record `record` was kept before. */
function join(record: object | null = null) {
    const world = createGameWorld(game);
    worlds.push(world);
    const session = createSaveSession(world, {
        account: () => ({ id: "ada" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.Player,
    });
    session.load(record);
    const player = addPlayer(world, { name: "ada", account: "ada" });
    session.attachPlayer(player, requireAuthority(world));
    return {
        world,
        player,
        readSeen: () => readTrait(player, LessonsSeenTrait)?.seen ?? [],
        /** The player's record as the store keeps it. */
        keep() {
            const read = session.read();
            if (!read?.ok) throw new Error("The save did not read.");
            return JSON.parse(JSON.stringify(read.record)) as object;
        },
    };
}

describe("what a player was taught", () => {
    it("takes each line the page showed once, in the order shown", () => {
        const { world, readSeen } = join();
        for (const lesson of [Lesson.Shoot, Lesson.Crouch, Lesson.Shoot]) {
            void sendCommand(world, lessons.commands.see, { lesson });
            stepWorld(world);
        }
        expect(readSeen()).toEqual([Lesson.Shoot, Lesson.Crouch]);
    });

    it("takes every lesson's mark through the room's command and save, the walk's included", () => {
        const first = join();
        const every = Object.values(Lesson);
        //  A second apart, under the command's rate of 2 a second.
        for (const lesson of every) {
            void sendCommand(first.world, lessons.commands.see, { lesson });
            for (let step = 0; step < 60; step += 1) stepWorld(first.world);
        }
        expect(first.readSeen()).toEqual(every);
        expect(join(first.keep()).readSeen()).toEqual(every);
    });

    it("comes back with the player in another world, and a player kept before lessons were has been taught none", () => {
        const first = join();
        expect(first.readSeen()).toEqual([]);
        //  As a record written before lessons were: it holds no such part.
        const bare = first.keep() as { kits: Record<string, unknown> };
        delete bare.kits["lessons.seen"];
        expect(join(bare).readSeen()).toEqual([]);

        void sendCommand(first.world, lessons.commands.see, {
            lesson: Lesson.Ember,
        });
        stepWorld(first.world);
        expect(join(first.keep()).readSeen()).toEqual([Lesson.Ember]);
    });
});
