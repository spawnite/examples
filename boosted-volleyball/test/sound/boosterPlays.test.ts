// @vitest-environment node
import type { SoundInstance } from "@spawnite/engine";
import { describe, expect, it } from "vitest";
import {
    type Booster,
    createBoosterPlays,
    type ThrusterPair,
    startBoosterPlay,
    stepBoosterSounds,
    stopBoosterPlays,
    stopChangedBoosterPlays,
} from "../../src/sound/boosterPlays";
import { ThrusterEdge } from "../../src/sound/engine";

//  Each booster's last start or tail, which its next edge stops, waiting on
//  its file or sounding, so a start that decodes late never lands after the
//  tail that followed it. The old play stops before the new one is asked
//  for, so at the group's two voices the new one never takes the other
//  booster's.

/** A play that records whether it was stopped. */
interface TestPlay extends SoundInstance {
    stopped: boolean;
}

/** A play, live until stopped. */
function createPlay(): TestPlay {
    const play: TestPlay = {
        stopped: false,
        stop: () => {
            play.stopped = true;
        },
        isPlaying: () => !play.stopped,
    };
    return play;
}

describe("startBoosterPlay", () => {
    it.each<{ case: string; edges: Booster[]; stopped: boolean[] }>([
        {
            case: "a tail stops its start",
            edges: ["lift", "lift"],
            stopped: [true, false],
        },
        {
            case: "a press stops the tail before it, and its own tail it",
            edges: ["boost", "boost", "boost"],
            stopped: [true, true, false],
        },
        {
            case: "the boost and the lift hold one each",
            edges: ["boost", "lift", "boost", "lift"],
            stopped: [true, true, false, false],
        },
    ])("$case", ({ edges, stopped }) => {
        const plays = createBoosterPlays();
        const each = edges.map((booster) => {
            const play = createPlay();
            startBoosterPlay({ plays, booster, start: () => play });
            return play;
        });
        expect(each.map((play) => play.stopped)).toEqual(stopped);
    });

    it.each<Booster>(["boost", "lift"])(
        "stops the %s's last play before it asks for the next, and leaves the other's live",
        (booster) => {
            const other: Booster = booster === "boost" ? "lift" : "boost";
            const plays = createBoosterPlays();
            const own = createPlay();
            const others = createPlay();
            startBoosterPlay({ plays, booster, start: () => own });
            startBoosterPlay({ plays, booster: other, start: () => others });
            const seen: boolean[] = [];
            startBoosterPlay({
                plays,
                booster,
                start: () => {
                    seen.push(own.isPlaying(), others.isPlaying());
                    return createPlay();
                },
            });
            expect(seen).toEqual([false, true]);
        },
    );
});

describe("stopBoosterPlays", () => {
    it("stops both boosters' plays, as a new candidate or the view's removal does", () => {
        const plays = createBoosterPlays();
        const boost = createPlay();
        const lift = createPlay();
        startBoosterPlay({ plays, booster: "boost", start: () => boost });
        startBoosterPlay({ plays, booster: "lift", start: () => lift });
        stopBoosterPlays(plays);
        expect([boost.stopped, lift.stopped]).toEqual([true, true]);
        expect(plays).toEqual({ boost: null, lift: null });
    });
});

/** A booster's three files, named for `name`. */
function filesOf(name: string) {
    return {
        start: `${name}-start`,
        loop: `${name}-loop`,
        tail: `${name}-tail`,
    };
}

describe("stopChangedBoosterPlays", () => {
    const ignition: ThrusterPair = {
        boost: filesOf("ignition"),
        lift: filesOf("jet-lift"),
    };
    const jet: ThrusterPair = {
        boost: filesOf("jet"),
        lift: filesOf("jet-lift"),
    };
    const burner: ThrusterPair = {
        boost: filesOf("burner"),
        lift: filesOf("burner-lift"),
    };
    it.each([
        {
            case: "the ignition to the jet, which share a lift, stops the boost's alone",
            before: ignition,
            after: jet,
            stopped: [true, false],
        },
        {
            case: "the jet to the ignition, which share a lift, stops the boost's alone",
            before: jet,
            after: ignition,
            stopped: [true, false],
        },
        {
            case: "a candidate with a lift of its own stops both",
            before: ignition,
            after: burner,
            stopped: [true, true],
        },
        {
            case: "the same files again stop neither",
            before: jet,
            after: { boost: filesOf("jet"), lift: filesOf("jet-lift") },
            stopped: [false, false],
        },
    ])("$case", ({ before, after, stopped }) => {
        const plays = createBoosterPlays();
        const boost = createPlay();
        const lift = createPlay();
        startBoosterPlay({ plays, booster: "boost", start: () => boost });
        startBoosterPlay({ plays, booster: "lift", start: () => lift });
        stopChangedBoosterPlays({ plays, before, after });
        expect([boost.stopped, lift.stopped]).toEqual(stopped);
        expect([plays.boost === null, plays.lift === null]).toEqual(stopped);
    });
});

describe("stepBoosterSounds", () => {
    const files: ThrusterPair = {
        boost: { start: "boost-start", loop: "boost-loop", tail: "boost-tail" },
        lift: { start: "lift-start", loop: "lift-loop", tail: "lift-tail" },
    };

    /** One frame of one booster, the other quiet, and what reached the
     *  sound API: each loop's volume and each play's file and volume. */
    function step(
        booster: Booster,
        edge: ThrusterEdge | null,
        share: number,
        isOwn: boolean,
    ) {
        const loops = { boost: [] as number[], lift: [] as number[] };
        const played: { url: string; decibels: number }[] = [];
        const shares = { boost: 0, lift: 0 };
        shares[booster] = share;
        const edges = { boost: null, lift: null } as Record<
            Booster,
            ThrusterEdge | null
        >;
        edges[booster] = edge;
        stepBoosterSounds({
            frame: { edges, shares },
            files,
            isOwn,
            plays: createBoosterPlays(),
            sink: {
                loops: {
                    boost: { setVolume: (volume) => loops.boost.push(volume) },
                    lift: { setVolume: (volume) => loops.lift.push(volume) },
                },
                play: (url, volume) => {
                    played.push({ url, decibels: 20 * Math.log10(volume) });
                    return createPlay();
                },
            },
        });
        return { loops, played };
    }

    /** A loop's one write, in decibels. */
    function written(volumes: number[]) {
        expect(volumes).toHaveLength(1);
        return 20 * Math.log10(volumes[0] ?? NaN);
    }

    it.each([
        { booster: "boost", isOwn: true, level: -4 },
        { booster: "boost", isOwn: false, level: -9 },
        { booster: "lift", isOwn: true, level: 0 },
        { booster: "lift", isOwn: false, level: -5 },
    ] as const)(
        "plays the $booster's start, held loop and tail at $level dB, the player's own: $isOwn",
        ({ booster, isOwn, level }) => {
            const other = booster === "boost" ? "lift" : "boost";
            const press = step(booster, ThrusterEdge.Start, 0, isOwn);
            expect(press.played).toHaveLength(1);
            expect(press.played[0]?.url).toBe(files[booster].start);
            expect(press.played[0]?.decibels).toBeCloseTo(level);
            expect(press.loops).toEqual({ boost: [0], lift: [0] });
            const hold = step(booster, null, 1, isOwn);
            expect(written(hold.loops[booster])).toBeCloseTo(level);
            expect(hold.loops[other]).toEqual([0]);
            expect(hold.played).toHaveLength(0);
            const release = step(booster, ThrusterEdge.Stop, 0, isOwn);
            expect(release.played).toHaveLength(1);
            expect(release.played[0]?.url).toBe(files[booster].tail);
            expect(release.played[0]?.decibels).toBeCloseTo(level);
            expect(release.loops).toEqual({ boost: [0], lift: [0] });
        },
    );

    it("sets each loop to its share of its level", () => {
        expect(written(step("boost", null, 0.5, true).loops.boost)).toBeCloseTo(
            -4 + 20 * Math.log10(0.5),
        );
    });
});
