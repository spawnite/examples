// @vitest-environment node
import { setTrait } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rebuildArena } from "../../src/arena/arena";
import { FlipMode } from "../../src/car/flipAssist";
import { game } from "../../src/game";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";
import { drillsOff, timeout } from "./hitRoom";
import { measureStrike, type Reach, type Strike } from "./reach";

//  Where the hits a player makes send the ball, on the real sprung car and
//  hit rule, flown through a practice room's arena: the serve, a full-boost
//  drive and the two spikes, with the hit's speed across the sand at its
//  default share against the whole of it.

// At 1.25 m the steepest hover spike clips the net at full share.
const radius = 1.15;
const referenceCourt = { ballRadius: radius, netHeight: 5, boostSeconds: 5 };
const serveSpot = new Vector3(
    tuningDefaults.serveBallX,
    tuningDefaults.serveBallHeight,
    0,
);
/** A set's top near the net, held still: the spike's ball, a clean set
 *  pressed from the sand at 2.5 m. */
const setTop = new Vector3(-1.5, 2.5 + tuningDefaults.setRise, 0);

/** The nearest a set's top stands to the net: the set refuses a ball
 *  within its radius, half the net wall and 5 cm of the net's plane. */
const legalTop = new Vector3(
    -(radius + tuningDefaults.netThickness / 2 + 0.06),
    setTop.y,
    0,
);

/** A car still `up` metres over a set's top and 2 m behind it flips
 *  forward, Assisted. */
function hoverOver(top: Vector3, up: number): Strike {
    return {
        car: new Vector3(top.x - 2, top.y + radius + up, 0),
        isAirborne: true,
        ball: top,
        press: (tick) => ({
            jump: tick === 0,
            pitch: 1,
            flipMode: FlipMode.Assisted,
        }),
    };
}

/** A car in the air at the set's height, 20 m back and moving 15 m/s at
 *  it, boosting and lifting to hold its height, flips forward 3.2 m short
 *  of the ball: a boosted run-up. */
const runUp: Strike = {
    car: new Vector3(setTop.x - 20, setTop.y + 0.5, 0),
    velocity: new Vector3(15, 0, 0),
    isAirborne: true,
    ball: setTop,
    press: (_tick, drive) => {
        const isFlip =
            setTop.x - drive.car.centre.x < 3.2 &&
            drive.car.rollStartSeconds < 0;
        return {
            boost: true,
            lift: drive.car.centre.y < setTop.y + 0.5,
            jump: isFlip,
            pitch: isFlip ? 1 : 0,
            flipMode: FlipMode.Assisted,
        };
    },
};

const strikes = {
    /** The server 6 m behind the held ball, at full throttle and boost. */
    serve: {
        car: new Vector3(serveSpot.x - 6, 0.17, 0),
        ball: serveSpot,
        isServe: true,
        press: () => ({ throttle: 1, boost: true }),
    },
    /** A car from 20 m at full throttle and boost into a ball at the
     *  serve's height on its own half. */
    drive: {
        car: new Vector3(-30, 0.17, 0),
        ball: new Vector3(-10, 1.4, 0),
        press: () => ({ throttle: 1, boost: true }),
    },
    /** The hover spike 1 m over a set's top as near the net as a set
     *  stands. */
    hover: hoverOver(legalTop, 1),
    /** The steeper hover spike, 2 m over the same set's top. */
    hoverSteep: hoverOver(legalTop, 2),
    runUp,
    /** A serve struck from 20 m back at full throttle and boost, whose
     *  launch would meet the roof, so the serve's raise lobs it. */
    serveFar: {
        car: new Vector3(serveSpot.x - 20, 0.17, 0),
        ball: serveSpot,
        isServe: true,
        press: () => ({ throttle: 1, boost: true }),
    },
} satisfies Record<string, Strike>;

let room: TestRoom | undefined;

beforeAll(async () => {
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff()],
    });
    await room.play(0.5);
    await tuneRoom(referenceCourt);
    await room.runAuthoritativeSystem((step) => rebuildArena(step));
    await room.play(0.2);
}, timeout);

afterAll(async () => {
    await room?.close();
});

/** Sets `tuning` on the room's record, for a strike that tunes its
 *  flight. */
async function tuneRoom(tuning: Partial<Tuning>) {
    if (!room) throw new Error("The room did not start.");
    await room.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("The room has no tuning record.");
        setTrait(step, record, TuningTrait, tuning);
    });
    await room.play(0.2);
}

function measure(name: keyof typeof strikes, tuning: Partial<Tuning> = {}) {
    if (!room) throw new Error("The room did not start.");
    const reach = measureStrike(
        { ...strikes[name], tuning: { ...referenceCourt, ...tuning } },
        room.world,
    );
    if (!reach) throw new Error(`The ${name} never touched the ball.`);
    return reach;
}

/** The launch's speed across the sand. */
function across({ hit }: Reach) {
    return Math.hypot(hit.velocity.x, hit.velocity.z);
}

const whole = { hitAcrossShare: 1 };

describe("the ball off a hit", () => {
    it.each(["serve", "drive", "hover", "runUp"] as const)(
        "keeps the %s's speed up and a fifth less of its speed across",
        (name) => {
            const less = measure(name);
            const today = measure(name, whole);
            expect(less.hit.velocity.y).toBeCloseTo(today.hit.velocity.y, 6);
            expect(across(less)).toBeLessThan(across(today) * 0.81);
        },
    );

    it("keeps a serve's peak and holds it up longer, to the far wall at either share", () => {
        //  Measured 2026-12-05: 18.8 m/s at 38°, a 16 m peak and the far
        //  wall at 3.7 s, against 16.5 m/s at 44°, the same peak and the
        //  wall at 4.7 s. The share alone leaves a serve the whole court,
        //  since the ball's gravity holds it up 4 s and more.
        const less = measure("serve");
        const today = measure("serve", whole);
        expect(today.touched?.surface).toBe("end");
        expect(less.touched?.surface).toBe("end");
        expect(Math.abs(less.peak - today.peak)).toBeLessThan(0.5);
        expect(less.wallSeconds ?? 0).toBeGreaterThan(today.wallSeconds ?? 0);
    });

    it("sends a hover spike down across the net, and a boosted run-up's more than twice as fast", () => {
        const hover = measure("hover");
        const run = measure("runUp");
        expect(hover.elevation).toBeLessThan(-40);
        expect(hover.touched).toBeNull();
        expect(hover.net?.height ?? 0).toBeGreaterThan(
            referenceCourt.netHeight + radius,
        );
        expect(hover.landing.x).toBeGreaterThan(0);
        expect(run.touched).toBeNull();
        expect(run.landing.x).toBeGreaterThan(0);
        expect(run.hit.speed).toBeGreaterThan(2 * hover.hit.speed);
        expect(run.hit.speed).toBeGreaterThan(
            0.75 * tuningDefaults.ballSpeedCap,
        );
    });

    it("lets the steeper hover spike from the nearest set clear the net at the whole share and clip it at 0.8", () => {
        //  Measured 2026-12-05: the slower launch crosses the net's plane
        //  lower, meets its far edge and pops up.
        expect(measure("hoverSteep", whole).touched).toBeNull();
        expect(measure("hoverSteep").touched?.surface).toBe("net");
    });

    it("sends a serve off at the serve's cap, and lobs one the raise finds short", () => {
        const capped = measure("serve", { serveSpeedCap: 12 });
        expect(capped.launch.length()).toBeCloseTo(12, 6);
        expect(capped.hit.speed).toBeGreaterThan(12);
        const far = measure("serveFar");
        expect(far.touched).toBeNull();
        expect(
            Math.abs(far.landing.x - tuningDefaults.serveRaiseLanding),
        ).toBeLessThan(1);
        expect(measure("serveFar", { serveRaise: 0 }).touched?.surface).toBe(
            "roof",
        );
    });
    it(
        "traces a serve under a heavier gravity set on the room",
        async () => {
            //  Measured 2026-12-05: at 6.5 it lands 24 m past the net,
            //  peaking at 11.1 m, and meets nothing on the way.
            await tuneRoom({ ballGravity: 6.5 });
            try {
                const heavy = measure("serve", { ballGravity: 6.5 });
                expect(heavy.touched).toBeNull();
                expect(heavy.peak).toBeLessThan(12);
                expect(heavy.landing.x).toBeGreaterThan(20);
                expect(heavy.landing.x).toBeLessThan(28);
            } finally {
                await tuneRoom({ ballGravity: tuningDefaults.ballGravity });
            }
        },
        timeout,
    );
});
