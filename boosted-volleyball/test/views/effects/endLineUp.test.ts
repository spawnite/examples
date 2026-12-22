// @vitest-environment node
import { readDrawnPose, type World } from "@spawnite/engine";
import {
    createGameWorld,
    readControlled,
    readGameSeconds,
    setTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import { addBot, BotRole } from "../../../src/bots/botDrivers";
import { CarTrait } from "../../../src/car/car";
import { game } from "../../../src/game";
import { EndBeat } from "../../../src/rules/celebration";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readCelebrationSpot,
    readMatch,
    RefereeTrait,
} from "../../../src/rules/match";
import { readSeatedCars, startMatch } from "../../../src/rules/rally";
import { Side, SideTrait } from "../../../src/rules/sides";
import { readBestSeat } from "../../../src/rules/stats";
import { Court } from "../../../src/scenes/Court";
import {
    findTuningEntity,
    readAppliedTuning,
    TuningTrait,
} from "../../../src/tuning/tuning";
import {
    createEndShot,
    placeEndCamera,
} from "../../../src/views/camera/endCamera";
import {
    readLineUpPush,
    readLineUpSight,
    readShownEndBeat,
    skipEnd,
    type LineUpSight,
} from "../../../src/views/effects/endLineUp";
import { timeout } from "../../ball/hitRoom";
import { startPracticeRoom } from "../../practice/practiceRoom";

//  The page's sight of the winners' line-up across frames: shown once the
//  page draws the winners on their marks or half a second after it first
//  sees the room's placement, kept while a winner drives off, and let go
//  when the record drops the placement, as a replay sought back before it
//  does, so the line-up waits for the poses again.

const sights = (
    frames: { at: number | null; now: number; isDrawn: boolean }[],
) => {
    let sight: LineUpSight | null = null;
    return frames.map(({ at, now, isDrawn }) => {
        sight = readLineUpSight(sight, at, now, () => isDrawn);
        return sight?.isShown ?? false;
    });
};

it.each([
    {
        what: "waits for the poses, then keeps the line-up as a winner drives off",
        frames: [
            { at: 10, now: 10.1, isDrawn: false },
            { at: 10, now: 10.2, isDrawn: true },
            { at: 10, now: 10.3, isDrawn: false },
        ],
        shown: [false, true, true],
    },
    {
        what: "shows it half a second after first sight, drawn or not",
        frames: [
            { at: 10, now: 11, isDrawn: false },
            { at: 10, now: 11.5, isDrawn: false },
        ],
        shown: [false, true],
    },
    {
        what: "waits for the poses again after a replay sought back before the placement",
        frames: [
            { at: 10, now: 10.2, isDrawn: true },
            { at: null, now: 9, isDrawn: false },
            { at: 10, now: 10.1, isDrawn: false },
        ],
        shown: [true, false, false],
    },
    {
        what: "starts afresh at the next placement",
        frames: [
            { at: 10, now: 10.2, isDrawn: true },
            { at: 40, now: 40.1, isDrawn: false },
        ],
        shown: [true, false],
    },
])("$what", ({ frames, shown }) => {
    expect(sights(frames)).toEqual(shown);
});

it("holds an early skip until the winners arrive, then opens the board on its view", () => {
    const world = createGameWorld(game);
    try {
        const referee = world.spawn(
            RefereeTrait,
            MatchTrait({ phase: MatchPhase.Over, winner: Side.Blue }),
        );
        const camera = new PerspectiveCamera(55, 16 / 9);
        const shot = createEndShot();
        const place = () =>
            placeEndCamera(world, {
                record: readMatch(world),
                shot,
                camera,
                isStill: false,
            });
        expect(place()).toBeNull();
        skipEnd(world);
        expect(readShownEndBeat(world).beat).toBe(EndBeat.Verdict);
        expect(place()).toBeNull();
        referee.set(MatchTrait, { lineUpAtSeconds: readGameSeconds(world) });
        expect(readShownEndBeat(world).beat).toBe(EndBeat.Board);
        const board = place();
        expect(board).not.toBeNull();
        expect(place()).toBe(board);
        expect(camera.zoom).not.toBe(1);
        referee.set(MatchTrait, {
            phase: MatchPhase.Countdown,
            winner: null,
            lineUpAtSeconds: null,
        });
        expect(place()).toBeNull();
        expect(camera.zoom).toBe(1);
        expect(camera.filmOffset).toBe(0);
    } finally {
        world.destroy();
    }
});

let room: TestRoom | undefined;
afterEach(() => room?.close(), timeout);

it(
    "holds the wide shot through a skip, then moves in once the winners land",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", seed: 1 });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            for (const sign of [-1, 1] as const)
                addBot(step, { role: BotRole.Front, sign });
            startMatch(step, { first: Side.Blue });
        });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            const entity = findMatchEntity(step.world);
            if (!entity) throw new Error("No match.");
            setTrait(step, entity, MatchTrait, {
                phase: MatchPhase.Point,
                winner: Side.Orange,
                phaseAtSeconds: readGameSeconds(step),
            });
        });
        await started.play(1.4);
        expect(readMatch(ada.world)?.phase).toBe(MatchPhase.Point);

        const frames = [1366 / 768, 1920 / 1080, 3440 / 1440].map(
            (aspect, index) => {
                const camera = new PerspectiveCamera(55, aspect);
                const shot = createEndShot();
                return (isOnCourt = false) => {
                    const placed = placeEndCamera(ada.world, {
                        record: readMatch(ada.world),
                        shot,
                        camera,
                        isStill: index === 0,
                    });
                    if (isOnCourt) {
                        expect(placed).toBeNull();
                        expect(camera.filmOffset).toBe(0);
                        return null;
                    }
                    expect(placed).not.toBeNull();
                    expect(camera.filmOffset).toBeGreaterThan(0);
                    return [
                        placed?.eye.toArray(),
                        placed?.target.toArray(),
                        camera.filmOffset,
                        camera.zoom,
                    ];
                };
            },
        );
        frames.forEach((frame) => frame(true));
        await started.play(0.3);
        expect(readMatch(ada.world)?.phase).toBe(MatchPhase.Over);
        const atLineUp = frames.map((frame) => frame());
        // Raise the celebration to 12 s a second into the end.
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning record.");
            setTrait(step, record, TuningTrait, { celebrationSeconds: 12 });
        });
        const since = () => {
            const record = readMatch(ada.world);
            return record
                ? readGameSeconds(ada.world) - record.phaseAtSeconds
                : 0;
        };
        expect(readShownEndBeat(ada.world).beat).toBe(EndBeat.Celebration);
        await started.playUntil(() => since() >= 8.5);
        expect(readShownEndBeat(ada.world).beat).not.toBe(EndBeat.Board);
        expect(frames.map((frame) => frame())).toEqual(atLineUp);
        const before = readShownEndBeat(ada.world).secondsLeft;
        expect(before).toBeGreaterThan(3);
        skipEnd(ada.world);
        expect(readShownEndBeat(ada.world).secondsLeft).toBe(before);
        expect(readShownEndBeat(ada.world).beat).toBe(EndBeat.Board);
        expect(readShownEndBeat(started.world).beat).not.toBe(EndBeat.Board);
        expect(frames.map((frame) => frame())).toEqual(atLineUp);
        await started.playUntil(() => since() >= 10.6);
        const opening = frames.map((frame) => frame());
        expect(opening[0]).not.toEqual(atLineUp[0]);
        expect(opening[1]).toEqual(atLineUp[1]);
        await started.play(0.4);
        const moving = frames.map((frame) => frame());
        expect(moving[0]).toEqual(opening[0]);
        expect(moving[1]).not.toEqual(opening[1]);
        await started.play(0.5);
        const settled = frames.map((frame) => frame());
        expect(settled[0]).toEqual(opening[0]);
        expect(settled[1]).not.toEqual(moving[1]);
        await started.play(0.2);
        expect(frames.map((frame) => frame())).toEqual(settled);
        expect(readShownEndBeat(ada.world).beat).toBe(EndBeat.Board);
    },
    timeout,
);

it(
    "rests close on the landed winners before the board opens",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", seed: 1 });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            for (const sign of [-1, 1] as const)
                addBot(step, { role: BotRole.Front, sign });
            startMatch(step, { first: Side.Blue });
        });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            const entity = findMatchEntity(step.world);
            if (!entity) throw new Error("No match.");
            setTrait(step, entity, MatchTrait, {
                phase: MatchPhase.Over,
                winner: Side.Orange,
                phaseAtSeconds: readGameSeconds(step),
            });
        });
        const seen: { since: number; beat: EndBeat; push: number }[] = [];
        for (let tick = 0; tick < 3.2 * 60; tick++) {
            await started.play(1 / 60);
            const record = readMatch(ada.world);
            if (record?.phase !== MatchPhase.Over) continue;
            seen.push({
                since: readGameSeconds(ada.world) - record.phaseAtSeconds,
                beat: readShownEndBeat(ada.world).beat,
                push: readLineUpPush(ada.world, false),
            });
        }
        const firstClose = seen.find(({ push }) => push === 1);
        const board = seen.find(({ beat }) => beat === EndBeat.Board);
        expect(firstClose?.beat).toBe(EndBeat.Celebration);
        expect(board?.since).toBeCloseTo(3, 1);
        //  The names show with the close shot, so they stand alone first.
        expect((board?.since ?? 0) - (firstClose?.since ?? 0)).toBeGreaterThan(
            0.5,
        );
    },
    timeout,
);

function expectWinnersOnMarks(world: World) {
    const winners = readSeatedCars(world).filter(
        ({ side }) => side === Side.Orange,
    );
    expect(winners).toHaveLength(2);
    const tuning = readAppliedTuning(world);
    const nearSeat = readBestSeat(world, Side.Orange);
    const pose = { position: new Vector3(), rotation: new Quaternion() };
    for (const { car, side, seat } of winners) {
        expect(readDrawnPose(world, car, pose)).toBe(pose);
        const spot = readCelebrationSpot(
            tuning,
            side,
            seat,
            undefined,
            nearSeat,
        );
        const { x, z } = pose.position;
        expect(Math.hypot(x - spot.x, z - spot.z)).toBeLessThanOrEqual(1);
    }
}

it.each([
    { what: "neither side chases a reset", isSkipped: false },
    { what: "an early skip opens no board", isSkipped: true },
])(
    "under delay $what while waiting for the winners",
    async ({ isSkipped }) => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };
        const pages = [
            await started.joinPage({ name: "Ada", link, seed: 1 }),
            await started.joinPage({ name: "Bea", link, seed: 2 }),
        ];
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            for (const sign of [-1, 1] as const)
                addBot(step, { role: BotRole.Front, sign });
            startMatch(step, { first: Side.Blue });
        });
        await started.play(1);
        const sides = pages.map(
            ({ player }) =>
                readControlled(started.world, player, CarTrait)[0]?.get(
                    SideTrait,
                )?.side,
        );
        expect(new Set(sides)).toEqual(new Set([Side.Orange, Side.Blue]));
        await started.runAuthoritativeSystem((step) => {
            const entity = findMatchEntity(step.world);
            if (!entity) throw new Error("No match.");
            setTrait(step, entity, MatchTrait, {
                phase: MatchPhase.Over,
                winner: Side.Orange,
                phaseAtSeconds: readGameSeconds(step),
            });
        });

        const views = pages.map(({ world }) => {
            const camera = new PerspectiveCamera(55, 16 / 9);
            const shot = createEndShot();
            const changes: (typeof shot.chase)[] = [];
            return () => {
                const record = readMatch(world);
                const placed = placeEndCamera(world, {
                    record,
                    shot,
                    camera,
                    isStill: false,
                });
                if (!placed) {
                    // A new chase here would follow the reset car or ball.
                    expect(record?.lineUpAtSeconds).toBeNull();
                    shot.chase.eye.set(1, 2, 3);
                    shot.chase.target.set(4, 5, 6);
                }
                const view = placed ?? shot.chase;
                if (isSkipped && record?.phase === MatchPhase.Over) {
                    skipEnd(world);
                    expect(readShownEndBeat(world).beat).toBe(
                        view === shot.chase ? EndBeat.Verdict : EndBeat.Board,
                    );
                }
                if (view !== changes.at(-1)) {
                    if (view !== shot.chase) expectWinnersOnMarks(world);
                    changes.push(view);
                }
                return changes;
            };
        });
        for (let frame = 0; frame < 90; frame++) {
            views.forEach((view) => view());
            await started.play(1 / 60);
        }
        for (const view of views) expect(view()).toHaveLength(2);
    },
    timeout,
);
