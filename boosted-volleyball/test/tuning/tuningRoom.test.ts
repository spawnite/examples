// @vitest-environment node
import {
    CommandRefusal,
    CommandStatus,
    sendCommand,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { arenas, readArena } from "../../src/arena/arena";
import { game } from "../../src/game";
import { TuningPreset, tuningDefaults } from "../../src/tuning/defaults";
import { readTuning, tuning } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";

//  The creator's tuning commands in a real room, from a page that is not
//  the creator: each is refused `not-creator`, and no page's record or
//  arena moves. The creator's own commands landing are
//  test/tuning/tuning.test.ts's, in a world alone: a test room seats its
//  pages as bots, which never hold the creator's claim.

const timeout = 60_000;
const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };

let room: TestRoom | undefined;
afterEach(() => room?.close());

it(
    "refuses a page that is not the creator not-creator, and moves no page's record",
    async () => {
        room = await startPracticeRoom({ game, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const bea = await started.joinPage({ name: "Bea", link, seed: 2 });
        await started.play(1);

        const results = await started.playUntil(
            Promise.all([
                sendCommand(ada.world, tuning.commands.setTuning, {
                    key: "ballGravity",
                    value: 4.2,
                }),
                sendCommand(ada.world, tuning.commands.applyTuningPreset, {
                    preset: TuningPreset.FastBall,
                }),
                sendCommand(ada.world, arenas.commands.rebuildArena, {}),
            ]),
        );
        for (const result of results)
            expect(result).toMatchObject({
                status: CommandStatus.Refused,
                reason: CommandRefusal.NotCreator,
            });
        await started.play(0.5);
        for (const world of [started.world, ada.world, bea.world]) {
            expect(readTuning(world)).toEqual(tuningDefaults);
            expect(readArena(world)?.version).toBe(1);
        }
    },
    timeout,
);
