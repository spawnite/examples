// @vitest-environment node
import { readGameSeconds, setTrait } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { rebuildArena } from "../../src/arena/arena";
import { findBall, launchBall } from "../../src/ball/ball";
import { readCourt } from "../../src/bots/court";
import { readBallPath } from "../../src/bots/path";
import { game } from "../../src/game";
import { Court } from "../../src/scenes/Court";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";

//  The ball's path tells a bot when it has a new ball to play, so a plan
//  for the old one is dropped: a held ball placed elsewhere is a new serve
//  and starts the serve's wait again, the same hold read again is not, and
//  a launch is a new ball once.

const timeout = 60_000;

let room: TestRoom | undefined;
afterEach(() => room?.close(), timeout);

it(
    "reads a held ball placed elsewhere as a new ball, and the same hold as the same",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.play(0.5);
        /** The path's version and the serve's wait start, read now. */
        const readNow = () =>
            started.runAuthoritativeSystem((step) => {
                const now = readGameSeconds(step);
                const ball = findBall(step.world)!;
                const path = readBallPath(
                    step.world,
                    ball,
                    now,
                    step.deltaSeconds,
                );
                return {
                    version: path?.version ?? -1,
                    heldSince: readCourt(step, now).heldSinceSeconds,
                    now,
                };
            });
        const first = await readNow();
        await started.play(0.5);
        const again = await readNow();
        expect(again.version).toBe(first.version);
        expect(again.heldSince).toBe(first.heldSince);
        //  The serve's ball moved and the arena rebuilt: the ball waits on
        //  the new hold.
        await started.runAuthoritativeSystem((step) => {
            setTrait(step, findTuningEntity(step.world)!, TuningTrait, {
                serveBallX: -12,
            });
            rebuildArena(step);
        });
        await started.play(0.1);
        const moved = await readNow();
        expect(moved.version).toBeGreaterThan(first.version);
        expect(moved.heldSince).toBeGreaterThan(again.now);
        //  Rebuilt as it stands: the ball held again on the same spot.
        await started.runAuthoritativeSystem((step) => rebuildArena(step));
        const reheld = await readNow();
        expect(reheld.version).toBeGreaterThan(moved.version);
        expect(reheld.heldSince).toBeGreaterThan(moved.now);
        await started.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: { x: 10, y: 4, z: 0 },
                velocity: { x: 0, y: 5, z: 0 },
            });
        });
        await started.play(0.1);
        const launched = await readNow();
        await started.play(0.3);
        const inFlight = await readNow();
        expect(launched.version).toBeGreaterThan(reheld.version);
        expect(launched.heldSince).toBeNull();
        expect(inFlight.version).toBe(launched.version);
    },
    timeout,
);
