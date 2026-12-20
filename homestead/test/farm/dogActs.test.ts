import dogData from "@spawnite/assets/sprites/critters/critter-dog-guide.json";
import { describe, expect, it } from "vitest";
import {
    callIn,
    dare,
    DogWay,
    hopBack,
    isJumpReady,
    isRunOnSide,
    isLying,
    jumpMetres,
    longActs,
    measureBeats,
    pickAct,
    readArrival,
    readCowerSide,
    readDeparture,
    readDrawn,
    readFromCower,
    readJumpFrame,
    readLyingGreeting,
    readMoodPace,
    readRest,
    readRestAct,
    readRise,
    readScared,
    readStrollAct,
    readWalkFrame,
    restAct,
    restTuning,
    seatedActs,
    strollActs,
    tremble,
    watchLash,
    type Beat,
    type DogAct,
    type StrollAct,
} from "../../src/farm/dogActs";
import { showingTuning } from "../../src/farm/dodgeShowing";
import { DogMood } from "../../src/farm/dogMood";

const ways = Object.values(DogWay);
/** Rolls that walk the same steps through 0 to 1, for a rest laid out
 *  the same each run. */
const rollsFrom = (start: number) => {
    let at = start;
    return () => (at = (at + 0.37) % 1);
};
const rests = [0, 0.2, 0.5, 0.8, 0.99].flatMap((start) =>
    [false, true].map((isSleepy) =>
        readRest({ isSleepy, roll: rollsFrom(start) }),
    ),
);
/** Every frame of the rows it lies in, and the bow. */
const lyingFrames = Object.keys(dogData.frames).filter((frame) =>
    /^(lie-chest|rest-chest|doze-chest|yawn-chest|look-chest|roll|flop|sleep-flat|bow|curl|curl-in|curl-breath|curl-dream)-left-\d+$/.test(
        frame,
    ),
);
const strollNames = Object.keys(strollActs) as StrollAct[];
const everyPlay: readonly Beat[] = [
    ...Object.values(seatedActs).flat(),
    ...strollNames.flatMap((act) => [
        ...readStrollAct(act, DogWay.Left),
        ...readStrollAct(act, DogWay.Right),
    ]),
    ...ways.flatMap((way) => [...readArrival(way), ...readRise(way)]),
    ...callIn,
    ...dare,
    ...hopBack,
    ...watchLash,
    ...rests.flatMap((rest) => [
        ...readRestAct(rest, DogWay.Left),
        ...readRestAct(rest, DogWay.Right),
    ]),
    ...lyingFrames.flatMap(
        (frame) => readLyingGreeting(frame, rollsFrom(0.5)) ?? [],
    ),
    ...([DogWay.Left, DogWay.Right] as const).flatMap((way) => [
        ...(readScared("seated-down-0", way) ?? []),
        ...readFromCower(way),
        ...Object.values(DogMood).flatMap((mood) =>
            [0, 1, 2, 3].map((step): Beat => [
                readWalkFrame(mood, way, step),
                0,
            ]),
        ),
        ...Array.from({ length: 20 }, (_, tenth): Beat => [
            readJumpFrame(way, (tenth / 20) * jumpMetres),
            0,
        ]),
    ]),
    ...tremble,
];

describe("the guide dog's acts", () => {
    it("play only frames the sheet holds, and so does every way out of them", () => {
        const frames = new Set(Object.keys(dogData.frames));
        const named = everyPlay.flatMap(([frame]) => [
            frame,
            ...ways.flatMap((way) =>
                (readDeparture(frame, way) ?? []).map(([out]) => out),
            ),
        ]);
        const missing = named.filter(
            (frame) => !frames.has(readDrawn(frame).name),
        );
        expect([...new Set(missing)]).toEqual([]);
    });

    it("never repeat the last one, and stay small until it has waited", () => {
        const rolls = Array.from({ length: 40 }, (_, index) => index / 40);
        for (const isSettled of [false, true]) {
            let last: DogAct | null = null;
            const seen = new Set<DogAct>();
            for (const roll of [...rolls, ...[...rolls].reverse()]) {
                const act = pickAct({
                    last,
                    isSettled,
                    isFar: false,
                    canRest: true,
                    roll,
                });
                expect(act).not.toBe(last);
                seen.add(act);
                last = act;
            }
            expect(seen).toEqual(
                new Set(
                    isSettled
                        ? ["ear", "tilt", "wag", ...longActs, restAct]
                        : ["ear", "tilt", "wag"],
                ),
            );
        }
    });

    it.each([
        ["a breath", "seated-down-0", DogWay.Down, "rise-down-0"],
        ["a doze", "lie-down-5", DogWay.Left, "lie-down-2"],
        ["a deep stretch", "stretch-right-3", DogWay.Right, "stretch-right-5"],
        [
            "a walk the other way",
            "stroll-left-3",
            DogWay.Right,
            "turn-left-down-0",
        ],
        ["a walk up the path", "stroll-right-3", DogWay.Up, "turn-up-right-2"],
    ])("leave %s by a drawn move", (_, frame, way, first) => {
        expect(readDeparture(frame, way)?.[0][0]).toBe(first);
    });

    it("finish a jump before they leave, and run straight on from a walk", () => {
        expect(readDeparture("jump-down-3", DogWay.Left)).toBeNull();
        expect(readDeparture("stroll-left-3", DogWay.Left)).toEqual([]);
    });

    it("lie down to rest more often than all its other long acts together", () => {
        const picks = Array.from({ length: 100 }, (_, index) =>
            pickAct({
                last: null,
                isSettled: true,
                isFar: false,
                canRest: true,
                roll: index / 100,
            }),
        );
        const count = (acts: readonly DogAct[]) =>
            picks.filter((act) => acts.includes(act)).length;
        expect(count([restAct])).toBeGreaterThan(count(longActs));
    });

    it("stay down 10 to 25 seconds in a pose, then get up again", () => {
        for (const start of [0, 0.5, 0.99]) {
            const rest = readRest({ isSleepy: false, roll: rollsFrom(start) });
            //  From its chest, head up, to its chest again before it rises.
            const down = rest.findIndex(
                ([frame]) => frame === "lie-chest-left-5",
            );
            const up = rest
                .map(([frame]) => frame)
                .lastIndexOf("lie-chest-left-4");
            const lying = measureBeats(rest.slice(down + 1, up));
            expect(lying).toBeGreaterThanOrEqual(restTuning.least * 1000);
            //  At most two poses, each with its last move run over.
            expect(lying).toBeLessThan((restTuning.most + 8) * 2 * 1000);
            expect(rest.at(-1)?.[0]).toBe("lie-chest-left-0");
        }
    });

    it("sleep with its eyes shut when it is sleepy", () => {
        for (const start of [0, 0.5, 0.99]) {
            const frames = readRest({
                isSleepy: true,
                roll: rollsFrom(start),
            }).map(([frame]) => frame);
            expect(
                frames.some((frame) =>
                    /^(doze-chest-left-3|sleep-flat-left-\d|curl-breath-left-\d)$/.test(
                        frame,
                    ),
                ),
            ).toBe(true);
        }
    });

    it("sometimes curls up to sleep, breathing and dreaming there", () => {
        const beats = Array.from({ length: 20 }, (_, index) =>
            readRest({ isSleepy: true, roll: rollsFrom(index / 20) }),
        ).flat();
        const frames = beats.map(([frame]) => frame);
        expect(frames).toContain("curl-breath-left-2");
        expect(frames).toContain("curl-dream-left-4");
        //  At the sheet's own durations, so a tuned recipe shows in play.
        for (const [frame, duration] of beats)
            if (/^curl-(breath|dream)-/.test(frame))
                expect(duration, frame).toBe(
                    dogData.frames[frame as keyof typeof dogData.frames]
                        .duration,
                );
    });

    it.each(ways)(
        "get up and off from every way it lies, running %s: within 0.6 s the way it faces, and 1 s turning",
        (way) => {
            for (const left of lyingFrames)
                for (const frame of [left, left.replace("-left", "-right")]) {
                    const side = frame.includes("-right")
                        ? DogWay.Right
                        : DogWay.Left;
                    const departure = readDeparture(frame, way);
                    expect(departure, frame).not.toBeNull();
                    expect(
                        measureBeats(departure ?? []),
                        frame,
                    ).toBeLessThanOrEqual(way === side ? 600 : 1000);
                }
        },
    );

    it.each([
        //  Back over from its paws in the air, and back down off its tail.
        ["roll-left-4", ["roll-left-7", "roll-left-8", "roll-left-9"]],
        ["roll-left-2", ["roll-left-1", "roll-left-0"]],
        //  Its mouth shut, its head round again.
        ["yawn-chest-left-2", ["yawn-chest-left-1", "yawn-chest-left-0"]],
        ["look-chest-left-5", ["look-chest-left-6"]],
        ["rest-chest-left-1", []],
    ])("leave %s through the frames drawn between", (frame, between) => {
        for (const side of [DogWay.Left, DogWay.Right]) {
            const mirror = (name: string) => name.replace("-left", `-${side}`);
            const route = [...between, "lie-chest-left-4"].map(mirror);
            const names = readDeparture(mirror(frame), side)?.map(
                ([name]) => name,
            );
            expect(names?.slice(0, route.length)).toEqual(route);
            const greeting = readLyingGreeting(mirror(frame), rollsFrom(0));
            expect(
                greeting?.slice(0, between.length).map(([name]) => name),
            ).toEqual(between.map(mirror));
        }
    });

    it.each([
        ["shortest", 0, 10_000, 13_000],
        ["longest", 0.99, 24_500, 28_000],
    ])(
        "lie in one pose for its %s stay, its last move run over",
        (_, length, least, most) => {
            //  The last pose, then its length, then its last move each time
            //  and no second pose.
            const rolls = [0.99, length];
            const rest = readRest({
                isSleepy: false,
                roll: () => rolls.shift() ?? 0.99,
            });
            const lying = measureBeats(
                rest.filter(([frame]) => !frame.startsWith("lie-chest")),
            );
            expect(lying).toBeGreaterThanOrEqual(least);
            expect(lying).toBeLessThan(most);
        },
    );

    it("lift its head and wag where it lies for a player who comes near", () => {
        const greeting = readLyingGreeting("sleep-flat-right-2", rollsFrom(0));
        expect(greeting?.[0][0]).toBe("flop-right-3");
        expect(
            greeting?.some(([frame]) => frame === "rest-chest-right-7"),
        ).toBe(true);
        expect(readLyingGreeting("seated-down-0", rollsFrom(0))).toBeNull();
        expect(isLying("roll-right-4")).toBe(true);
        expect(isLying("left-0")).toBe(false);
    });

    it("hop for as long as the showing moves it", () => {
        expect(measureBeats(hopBack)).toBeCloseTo(
            showingTuning.hopSeconds * 1000,
        );
    });

    it("cower from their seat side on, tremble, and get back up into it", () => {
        const scared = readScared("seated-down-0", DogWay.Left);
        expect(scared?.at(-1)?.[0]).toBe("cower-left-2");
        expect(tremble.map(([frame]) => frame)).toEqual([
            "cower-left-3",
            "cower-left-2",
        ]);
        expect(readFromCower(DogWay.Right).at(-1)?.[0]).toBe("sit-down-5");
        expect(readDeparture("cower-left-3", DogWay.Left)).not.toBeNull();
        expect(readDeparture("sad-walk-right-1", DogWay.Right)).toEqual([]);
    });

    it("walk in its mood, and its own walk when calm", () => {
        expect(readWalkFrame(DogMood.Calm, DogWay.Left, 5)).toBe(
            "stroll-left-3",
        );
        expect(readWalkFrame(DogMood.Happy, DogWay.Right, 2)).toBe(
            "happy-walk-right-2",
        );
        expect(readWalkFrame(DogMood.Scared, DogWay.Left, 7)).toBe(
            "scared-walk-left-3",
        );
    });

    it("jump from the run and land back in its stride", () => {
        const frames = Array.from({ length: 40 }, (_, step) =>
            readJumpFrame(DogWay.Left, (step / 40) * jumpMetres),
        );
        expect([...new Set(frames)]).toEqual([
            "run-left-0",
            "run-left-1",
            "leap-left-1",
            "leap-left-2",
            "jump-land-left-0",
            "jump-land-left-1",
        ]);
        expect(readJumpFrame(DogWay.Right, jumpMetres / 2)).toMatch(/-right-/);
    });

    it("jump only at a run, side on, on a clear straight, now and then, and never in a mood but gladness", () => {
        const ready = {
            way: DogWay.Left,
            speed: 8.5,
            clearMetres: jumpMetres + 3,
            sinceJumpSeconds: 30,
            roll: 0,
            mood: DogMood.Calm,
        };
        expect(isJumpReady(ready)).toBe(true);
        expect(isJumpReady({ ...ready, mood: DogMood.Happy })).toBe(false);
        expect(isJumpReady({ ...ready, way: DogWay.Up })).toBe(false);
        expect(isJumpReady({ ...ready, speed: 3 })).toBe(false);
        expect(isJumpReady({ ...ready, clearMetres: jumpMetres })).toBe(false);
        expect(isJumpReady({ ...ready, sinceJumpSeconds: 1 })).toBe(false);
        expect(isJumpReady({ ...ready, roll: 0.99 })).toBe(false);
        expect(isJumpReady({ ...ready, mood: DogMood.Sad })).toBe(false);
        expect(isJumpReady({ ...ready, mood: DogMood.Scared })).toBe(false);
    });

    it("jump on the sprint off its seat, the speed and way left its lead's first strides give", () => {
        expect(
            isJumpReady({
                way: DogWay.Right,
                speed: 6.4,
                clearMetres: 4.9,
                sinceJumpSeconds: 30,
                roll: 0,
                mood: DogMood.Calm,
            }),
        ).toBe(true);
    });

    it("lead at its mood's walk side on, scared too, and at its run up and down, where no mood walk is drawn", () => {
        for (const mood of [DogMood.Happy, DogMood.Sad, DogMood.Scared]) {
            expect(readMoodPace(mood, DogWay.Left)).toBeGreaterThan(0);
            expect(readMoodPace(mood, DogWay.Right)).toBeGreaterThan(0);
            expect(readMoodPace(mood, DogWay.Up)).toBeNull();
            expect(readMoodPace(mood, DogWay.Down)).toBeNull();
        }
        expect(readMoodPace(DogMood.Calm, DogWay.Left)).toBeNull();
        expect(readWalkFrame(DogMood.Scared, DogWay.Right, 1)).toBe(
            "scared-walk-right-1",
        );
    });

    it("jump only where every stretch of the route ahead keeps its side", () => {
        const east = [0, 1, 2, 3, 4].map((x) => ({ x, z: 0 }));
        const west = east.map(({ x, z }) => ({ x: -x, z }));
        const bend = [...east.slice(0, 4), { x: 3.2, z: 1 }];
        const late = [...east, { x: 4, z: 1 }];
        const gentle = east.map(({ x }) => ({ x, z: x * 0.3 }));
        expect(isRunOnSide(east, DogWay.Right)).toBe(true);
        expect(isRunOnSide(west, DogWay.Left)).toBe(true);
        expect(isRunOnSide(gentle, DogWay.Right)).toBe(true);
        expect(isRunOnSide(east, DogWay.Left)).toBe(false);
        expect(isRunOnSide(bend, DogWay.Right)).toBe(false);
        expect(isRunOnSide(late, DogWay.Right)).toBe(false);
    });

    it("cower toward the noticing enemy, and keep its side for a hurt with no enemy seen", () => {
        const rows: [number | null, DogWay, DogWay][] = [
            [5, DogWay.Left, DogWay.Right],
            [-5, DogWay.Right, DogWay.Left],
            [null, DogWay.Right, DogWay.Right],
            [null, DogWay.Left, DogWay.Left],
            [null, DogWay.Down, DogWay.Left],
        ];
        for (const [threatX, way, side] of rows)
            expect(readCowerSide(threatX, 0, way)).toBe(side);
    });
});
