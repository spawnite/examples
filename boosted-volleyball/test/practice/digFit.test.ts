// @vitest-environment node
import { flight, measureLength } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import {
    isInsideCourt,
    readArenaNumbers,
    type ArenaNumbers,
} from "../../src/arena/dimensions";
import { readCurveRadius } from "../../src/arena/surface";
import {
    MachineFeedKind,
    readFeedLaunch,
    readMachineFeed,
} from "../../src/bots/machine";
import { readCarStance } from "../../src/car/car";
import {
    digRunUp,
    fitDigDrill,
    pickDigHeading,
} from "../../src/practice/drills";
import {
    tuningDefaults,
    tuningEntries,
    type Tuning,
} from "../../src/tuning/defaults";

//  The dig drill's car fitted to where its fast drive comes down, as a
//  pure decision: the defaults, diagonal drives, then every corner of the
//  ranges of the keys that move the drive's landing or bound the car,
//  each with the machine's own decision on the fitted aim, and each fed
//  drive's landing stepped from the machine's real launch.

const { footprintRadius } = readCarStance(tuningDefaults);
const tickSeconds = 1 / 60;

function fit(keys: Partial<Tuning>) {
    const tuning = { ...tuningDefaults, ...keys };
    const court = readArenaNumbers(tuning);
    const fitted = fitDigDrill({ court, tuning, footprintRadius, tickSeconds });
    const feed = readMachineFeed({
        kind: MachineFeedKind.FastDrive,
        aimX: fitted.aimX,
        aimZ: fitted.landing.z,
        court,
        tuning,
        tickSeconds,
    });
    return { court, tuning, feed, ...fitted };
}

/** Where a ball's centre comes down to `floor`, the floor by default,
 *  flown from `position` at `velocity` a tick at a time as the engine
 *  flies it, with no wall in the way: gravity, then drag on the whole
 *  speed, then the move. */
function land(
    position: { x: number; y: number; z: number },
    velocity: { x: number; y: number; z: number },
    tuning: Readonly<Tuning>,
    floor = tuning.ballRadius,
) {
    const { drag } = flight({
        drag: tuning.ballDrag,
        restitution: tuning.ballBounce,
    });
    const at = { ...position };
    const speed = { ...velocity };
    for (let tick = 0; tick < 6000; tick++) {
        speed.y -= tuning.ballGravity * tickSeconds;
        const kept =
            1 /
            (1 + drag * measureLength(speed.x, speed.y, speed.z) * tickSeconds);
        speed.x *= kept;
        speed.y *= kept;
        speed.z *= kept;
        const next = {
            x: at.x + speed.x * tickSeconds,
            y: at.y + speed.y * tickSeconds,
            z: at.z + speed.z * tickSeconds,
        };
        if (next.y <= floor) {
            const share = (at.y - floor) / (at.y - next.y);
            return {
                x: at.x + (next.x - at.x) * share,
                z: at.z + (next.z - at.z) * share,
            };
        }
        Object.assign(at, next);
    }
    throw new Error("The drive never came down.");
}

/** Whether the slab of the net, `half` either side of its plane and
 *  `top` high, comes within `clear` of the segment from `from` to `to`:
 *  the segment crosses its top or a side, or an end of one comes within
 *  `clear` of the other. */
function isNearNet(
    from: { x: number; y: number },
    to: { x: number; y: number },
    half: number,
    top: number,
    clear: number,
) {
    const pointGap = ({ x, y }: { x: number; y: number }) =>
        Math.hypot(Math.max(Math.abs(x) - half, 0), Math.max(y - top, 0, -y));
    const cornerGap = (x: number, y: number) => {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const share = Math.max(
            0,
            Math.min(
                1,
                ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy),
            ),
        );
        return Math.hypot(from.x + dx * share - x, from.y + dy * share - y);
    };
    if (Math.min(pointGap(from), pointGap(to)) <= clear) return true;
    for (const x of [-half, half])
        for (const y of [0, top]) if (cornerGap(x, y) <= clear) return true;
    if ((from.y - top) * (to.y - top) <= 0 && from.y !== to.y) {
        const x = from.x + ((top - from.y) / (to.y - from.y)) * (to.x - from.x);
        if (Math.abs(x) <= half) return true;
    }
    for (const x of [-half, half])
        if ((from.x - x) * (to.x - x) <= 0 && from.x !== to.x) {
            const y =
                from.y + ((x - from.x) / (to.x - from.x)) * (to.y - from.y);
            if (y >= 0 && y <= top) return true;
        }
    return false;
}

/** Whether any heading of the drive, within 60° of the cross-court line,
 *  comes down a millimetre inside every bound with room for a car behind
 *  it, flown and searched here rather than read from the fit: a held drive
 *  must have none. The net's bound is the widest heading whose flight
 *  clears the net, found by bisection. Each other bound is monotone in the
 *  heading on either side of 45°, so its edges are found by a scan for a
 *  change of sign and bisection, and one heading between each pair of
 *  edges stands for all the headings there. */
function hasHeadingThatFits(court: ArenaNumbers, tuning: Readonly<Tuning>) {
    const { y, speed, rise, launchDepth } = readFeedLaunch(
        MachineFeedKind.FastDrive,
        court,
        tuning,
    );
    const across = Math.sqrt(speed * speed - rise * rise);
    const radius = tuning.ballRadius;
    const { x: reach } = land(
        { x: 0, y, z: 0 },
        { x: across, y: rise, z: 0 },
        tuning,
    );
    const { drag } = flight({
        drag: tuning.ballDrag,
        restitution: tuning.ballBounce,
    });
    const half = court.netThickness / 2;
    //  The machine keeps the ball's centre a radius and 3 cm off the net,
    //  and counts it down past the net where it comes down to that height
    //  past the net's half and that much; here a millimetre more.
    const netClear = radius + 0.031;
    /** Whether the drive at `heading` clears the net and comes down past
     *  it, each tick's step checked. */
    const isClearOfNet = (heading: number) => {
        let at = { x: -launchDepth, y };
        const speedAt = {
            x: across * Math.cos(heading),
            y: rise,
            z: across * Math.sin(heading),
        };
        for (let tick = 0; tick < 6000; tick++) {
            speedAt.y -= tuning.ballGravity * tickSeconds;
            const kept =
                1 /
                (1 +
                    drag *
                        measureLength(speedAt.x, speedAt.y, speedAt.z) *
                        tickSeconds);
            speedAt.x *= kept;
            speedAt.y *= kept;
            speedAt.z *= kept;
            let next = {
                x: at.x + speedAt.x * tickSeconds,
                y: at.y + speedAt.y * tickSeconds,
            };
            const isDown = next.y <= netClear;
            if (isDown) {
                const share = (at.y - netClear) / (at.y - next.y);
                next = { x: at.x + (next.x - at.x) * share, y: netClear };
            }
            if (isNearNet(at, next, half, court.netHeight, netClear))
                return false;
            if (isDown) return next.x > half + netClear;
            if (at.x > half + netClear) return true;
            at = next;
        }
        throw new Error("The drive never came down.");
    };
    //  A wider heading is lower at every point past the machine, so the
    //  headings that clear the net run from 0 to one edge.
    const widest = Math.PI / 3;
    let netEdge = -1;
    if (isClearOfNet(widest)) netEdge = widest;
    else if (isClearOfNet(0)) {
        let [low, high] = [0, widest];
        for (let pass = 0; pass < 50; pass++) {
            const middle = (low + high) / 2;
            if (isClearOfNet(middle)) low = middle;
            else high = middle;
        }
        netEdge = low;
    }
    //  The farthest a car stands from the net on the centre line.
    let floorEnd = 0;
    let past = court.length / 2;
    for (let pass = 0; pass < 50; pass++) {
        const middle = (floorEnd + past) / 2;
        if (isInsideCourt(court, -middle, 0, footprintRadius))
            floorEnd = middle;
        else past = middle;
    }
    const landClear = Math.max(radius, readCurveRadius(court)) + 0.031;
    const depthAt = (heading: number) =>
        reach * Math.cos(heading) - launchDepth;
    const sideAt = (heading: number) => reach * Math.sin(heading);
    //  The net's margin is in radians, and its flight already keeps a
    //  millimetre more; the others are distances, a millimetre inside.
    const margins = [
        (heading: number) => netEdge - heading,
        ...[
            (heading: number) =>
                floorEnd - depthAt(heading) - (footprintRadius + radius),
            (heading: number) => court.width / 2 - landClear - sideAt(heading),
            (heading: number) =>
                court.cornerCut > 0
                    ? court.length / 2 +
                      court.width / 2 -
                      court.cornerCut -
                      landClear * Math.SQRT2 -
                      sideAt(heading) -
                      depthAt(heading)
                    : 1,
        ].map((margin) => (heading: number) => margin(heading) - 0.001),
    ];
    const edges = [0, Math.PI / 4, widest];
    const cell = Math.PI / 720;
    for (const margin of margins)
        for (let from = 0; from < widest; from += cell) {
            const to = Math.min(from + cell, widest);
            if (Math.sign(margin(from)) === Math.sign(margin(to))) continue;
            let [low, high] = [from, to];
            for (let pass = 0; pass < 60; pass++) {
                const middle = (low + high) / 2;
                if (Math.sign(margin(middle)) === Math.sign(margin(low)))
                    low = middle;
                else high = middle;
            }
            edges.push(low, high);
        }
    edges.sort((first, second) => first - second);
    const fitsAt = (heading: number) =>
        margins.every((margin) => margin(heading) >= 0);
    return edges.some(
        (edge, index) =>
            fitsAt(edge) ||
            (index > 0 && fitsAt((edge + (edges[index - 1] ?? edge)) / 2)),
    );
}

/** The fit is fair: the car on the flat floor, clear of the net, on the
 *  centre line; a drive the machine feeds comes down where the fit says,
 *  on the court, wholly ahead of the car's nose, and `digRunUp` ahead
 *  unless the floor's end shortens it. */
function expectFair({
    court,
    tuning,
    feed,
    car,
    landing,
    fits,
}: ReturnType<typeof fit>) {
    expect(isInsideCourt(court, car.x, car.z, footprintRadius)).toBe(true);
    expect(car.z).toBe(0);
    expect(-car.x).toBeGreaterThanOrEqual(
        court.netThickness / 2 + footprintRadius,
    );
    //  One net bound: a drive the fit finds no heading for, the machine
    //  holds, and one it finds a heading for, the machine never holds on
    //  the net or the floor.
    if (!fits) expect(feed.blockedBy).not.toBeNull();
    else expect(["net", "floor"]).not.toContain(feed.blockedBy);
    if (feed.blockedBy !== null) {
        //  A held drive had no heading that fits, or the machine's own
        //  trace refused the one the fit chose.
        if (!fits) expect(hasHeadingThatFits(court, tuning)).toBe(false);
        return;
    }
    const landed = land(feed.position, feed.velocity, tuning);
    expect(Math.abs(landed.x - landing.x)).toBeLessThan(0.02);
    expect(Math.abs(landed.z - landing.z)).toBeLessThan(0.02);
    expectOnFloor(court, landed, tuning.ballRadius);
    const ahead = car.x < landed.x ? landed.x - car.x : -Infinity;
    expect(ahead).toBeGreaterThanOrEqual(
        footprintRadius + tuning.ballRadius - 0.02,
    );
    expect(ahead).toBeLessThanOrEqual(digRunUp + 0.02);
}

/** The ball's centre meets the floor inside the walls and the corners. */
function expectOnFloor(
    court: ArenaNumbers,
    { x, z }: { x: number; z: number },
    radius: number,
) {
    expect(Math.abs(x)).toBeLessThan(court.length / 2 - radius);
    expect(Math.abs(z)).toBeLessThan(court.width / 2 - radius);
    if (court.cornerCut > 0)
        expect(Math.abs(x) + Math.abs(z)).toBeLessThan(
            court.length / 2 +
                court.width / 2 -
                court.cornerCut -
                radius * Math.SQRT2,
        );
}

describe("the dig drill's fit", () => {
    it("puts the car 10 m behind where the default drive comes down, and the machine aims there", () => {
        const fitted = fit({});
        expect(fitted.feed.blockedBy).toBeNull();
        //  The room's own flight comes down at x -16.73.
        expect(fitted.landing.x).toBeCloseTo(-16.73, 1);
        expect(fitted.landing.z).toBe(0);
        expect(fitted.car.x).toBeCloseTo(fitted.landing.x - digRunUp, 9);
        expect(fitted.aimX).toBeCloseTo(fitted.landing.x, 9);
        expect(fitted.feed.targetX).toBe(fitted.aimX);
        expectFair(fitted);
    });

    it.for([
        {
            name: "a fast drive that comes down past the shortest court's end wall",
            keys: { arenaLength: 32, arenaWidth: 30, drillDigSpeed: 60 },
        },
        {
            name: "a wide target where the corner closes the far arc and the near one leaves no room for the car",
            keys: {
                arenaLength: 32,
                arenaWidth: 47,
                curveRadius: 0,
                cornerCut: 14.1,
                drillDigTargetZ: 20,
            },
        },
        {
            name: "a drive whose only headings that fit are a hair wider, past the floor's end",
            keys: {
                arenaLength: 32,
                arenaWidth: 37.9,
                curveRadius: 0,
                cornerCut: 0,
                drillDigHeight: 9.8,
                ballGravity: 3.4,
                ballDrag: 0.0013,
            },
        },
    ] as const)("holds $name, the car on the floor's end", ({ keys }) => {
        const fitted = fit(keys);
        expect(fitted.fits).toBe(false);
        expect(fitted.feed.blockedBy).toBe("end-wall");
        expectFair(fitted);
    });

    it("swings the straight drive aside on the shortest court, whose end wall it comes down past", () => {
        const fitted = fit({ arenaLength: 32 });
        expect(fitted.feed.blockedBy).toBeNull();
        expect(fitted.sideLimit).toBe("end-wall");
        expect(Math.abs(fitted.landing.z)).toBeGreaterThan(0);
        expectFair(fitted);
    });

    //  A slow, steep drive from high up comes down almost straight, by
    //  the net; its height moves where.
    const byNet = {
        drillDigSpeed: 5,
        drillDigAngle: -35,
        ballGravity: 15,
        netHeight: 1,
        drillDigTargetZ: 5,
    };
    it("holds a drive that comes down just short of where the machine counts it over the net", () => {
        const fitted = fit({ ...byNet, drillDigHeight: 10.36 });
        expect(fitted.fits).toBe(false);
        expect(fitted.feed.blockedBy).toBe("floor");
        expectFair(fitted);
    });

    it("feeds a drive that comes down just past it, at its side target, where a 10 cm margin fed it straight", () => {
        const fitted = fit({ ...byNet, drillDigHeight: 10.4 });
        expect(fitted.fits).toBe(true);
        expect(fitted.feed.blockedBy).toBeNull();
        expect(fitted.feed.targetZ).toBeCloseTo(fitted.landing.z, 9);
        expect(fitted.landing.z).toBeGreaterThan(0);
        expect(fitted.sideLimit).toBe("net");
        expectFair(fitted);
    });

    it("holds a drive launched under the net's top, where no heading clears it", () => {
        const fitted = fit({ drillDigHeight: 3 });
        expect(fitted.fits).toBe(false);
        expect(fitted.feed.blockedBy).toBe("net");
        expectFair(fitted);
    });

    it("narrows a side target's heading to the widest that clears the net, where the straight drive feeds", () => {
        const keys = {
            drillDigSpeed: 5,
            drillDigAngle: -35,
            drillDigHeight: 18,
            ballSpeedCap: 10,
            ballGravity: 1,
            ballDrag: 0,
            ballRadius: 0.4,
            arenaLength: 32,
            arenaWidth: 30,
            roofHeight: 10,
            cornerCut: 0,
            curveRadius: 0,
            netThickness: 0.1,
        };
        expect(fit({ ...keys, drillDigTargetZ: 0 }).feed.blockedBy).toBeNull();
        const fitted = fit({ ...keys, drillDigTargetZ: 10 });
        expect(fitted.feed.blockedBy).toBeNull();
        expect(fitted.sideLimit).toBe("net");
        expect(fitted.landing.z).toBeGreaterThan(0);
        expect(fitted.landing.z).toBeLessThan(10);
        expect(fitted.feed.targetZ).toBeCloseTo(fitted.landing.z, 9);
        expectFair(fitted);
    });

    //  A drive whose straight heading clears the net by a hair: its net
    //  edge is a little over 0.064 rad.
    const byNetEdge = { ...byNet, drillDigHeight: 10.41 };
    const edgeTarget = 0.24385582803409678;
    it.for([
        { name: "a side target at the net's edge", target: edgeTarget },
        { name: "its mirror", target: -edgeTarget },
        {
            name: "a side target in the edge's last digits",
            target: edgeTarget * (1 - 1e-12),
        },
        {
            name: "one a hair past the edge",
            target: edgeTarget * (1 + 1e-12),
        },
    ])(
        "feeds $name, the machine's aim rounding as the fit's does",
        ({ target }) => {
            const fitted = fit({ ...byNetEdge, drillDigTargetZ: target });
            expect(fitted.fits).toBe(true);
            expect(fitted.feed.blockedBy).toBeNull();
            expect(fitted.landing.z).toBeCloseTo(target, 6);
            expectFair(fitted);
        },
    );

    it("finds a heading for a drive whose arc over the net is under a milliradian wide", () => {
        const fitted = fit({
            ...byNet,
            drillDigHeight: 10.382741693765434,
            drillDigTargetZ: 0,
        });
        expect(fitted.feed.blockedBy).toBeNull();
        expect(hasHeadingThatFits(fitted.court, fitted.tuning)).toBe(true);
        expectFair(fitted);
    });

    it("finds the fed drive's heading by the curve's clamped radius, on a court whose roof clamps it", () => {
        const fitted = fit({
            arenaLength: 34,
            arenaWidth: 38,
            curveRadius: 6,
            cornerCut: 0,
            roofHeight: 10,
            netHeight: 1,
            drillDigTargetZ: 20,
        });
        expect(readCurveRadius(fitted.court)).toBeLessThan(5);
        expect(fitted.feed.blockedBy).toBeNull();
        expect(fitted.sideLimit).toBe("side-wall");
        //  By the 6 m radius asked for, no heading would fit.
        expect(hasHeadingThatFits(fitted.court, fitted.tuning)).toBe(true);
        expectFair(fitted);
    });

    const shortFlat = { arenaLength: 32, curveRadius: 0, cornerCut: 0 };
    //  A corner whose walls split the headings that fit in two: the
    //  straight drive's line by the corner, and the widest heading's.
    const splitCorner = {
        arenaLength: 32,
        arenaWidth: 47,
        curveRadius: 0,
        cornerCut: 14,
    };
    it.for([
        {
            name: "a diagonal drive on the shortest flat court",
            keys: { ...shortFlat, drillDigTargetZ: 12 },
            //  A reach of about 19.2 m from 2.5 m past the net.
            landsAt: { x: -12.52, z: 12 },
            sideLimit: null,
        },
        {
            name: "the same drive to the other side",
            keys: { ...shortFlat, drillDigTargetZ: -12 },
            landsAt: { x: -12.52, z: -12 },
            sideLimit: null,
        },
        {
            name: "a side target wider than the drive reaches",
            keys: { ...shortFlat, drillDigTargetZ: 20 },
            landsAt: { x: -7.12, z: 16.65 },
            sideLimit: "widest-angle",
        },
        {
            name: "a wide target on the default court, short of its side wall",
            keys: { drillDigTargetZ: 20 },
            landsAt: { x: -7.12, z: 16.65 },
            sideLimit: "widest-angle",
        },
        {
            name: "the widest target on the default court",
            keys: { drillDigTargetZ: 45 },
            landsAt: { x: -7.12, z: 16.65 },
            sideLimit: "widest-angle",
        },
        {
            name: "a wide target by a split corner, on its far arc",
            keys: { ...splitCorner, drillDigTargetZ: 20 },
            landsAt: { x: -7.12, z: 16.65 },
            sideLimit: "widest-angle",
        },
        {
            name: "the same by the other corner",
            keys: { ...splitCorner, drillDigTargetZ: -20 },
            landsAt: { x: -7.12, z: -16.65 },
            sideLimit: "widest-angle",
        },
        {
            name: "a diagonal target the split corner clamps",
            keys: { ...splitCorner, drillDigTargetZ: 12 },
            landsAt: null,
            sideLimit: "corner-wall",
        },
        {
            name: "a drive whose headings that fit are a tenth of a degree wide",
            //  48.69° to 48.81°, between the car's room and the side wall.
            keys: {
                arenaLength: 32,
                arenaWidth: 38,
                curveRadius: 0,
                cornerCut: 0,
                drillDigHeight: 9.8,
                ballGravity: 3.4,
                ballDrag: 0.0013,
                drillDigTargetZ: 0,
            },
            landsAt: { x: -13.11, z: 17.8 },
            sideLimit: "end-wall",
        },
        {
            name: "a side target the side wall clamps",
            keys: { arenaWidth: 30, drillDigTargetZ: 45 },
            landsAt: null,
            sideLimit: "side-wall",
        },
        {
            name: "a wide target on a narrow cut court, the side wall first",
            keys: { arenaWidth: 30, cornerCut: 14, drillDigTargetZ: -45 },
            landsAt: null,
            sideLimit: "side-wall",
        },
    ] as const)(
        "feeds $name ahead of the car",
        ({ keys, landsAt, sideLimit }) => {
            const fitted = fit(keys);
            expect(fitted.feed.blockedBy).toBeNull();
            if (fitted.feed.blockedBy !== null) return;
            expect(fitted.feed.targetZ).toBeCloseTo(fitted.landing.z, 9);
            if (keys.drillDigTargetZ !== 0)
                expect(Math.sign(fitted.landing.z)).toBe(
                    Math.sign(keys.drillDigTargetZ),
                );
            expect(fitted.sideLimit).toBe(sideLimit);
            if (landsAt) {
                expect(fitted.landing.x).toBeCloseTo(landsAt.x, 1);
                expect(fitted.landing.z).toBeCloseTo(landsAt.z, 1);
            }
            expectFair(fitted);
        },
    );

    //  Every corner of the ranges of the keys that move the drive's
    //  landing or bound the car and the machine, with the side target at
    //  both ends, at the middle and at 10 m.
    const keys = [
        "drillDigSpeed",
        "drillDigAngle",
        "drillDigHeight",
        "ballSpeedCap",
        "ballGravity",
        "ballDrag",
        "ballRadius",
        "arenaLength",
        "arenaWidth",
        "roofHeight",
        "cornerCut",
        "curveRadius",
        "netThickness",
        "netHeight",
    ] as const;
    const bases = keys.reduce<Partial<Tuning>[]>(
        (rows, key) =>
            rows.flatMap((row) => [
                { ...row, [key]: tuningEntries[key].min },
                { ...row, [key]: tuningEntries[key].max },
            ]),
        [{}],
    );
    const targets = [
        tuningEntries.drillDigTargetZ.min,
        0,
        10,
        tuningEntries.drillDigTargetZ.max,
    ];
    const corners = bases.length * targets.length;

    it(`fits all ${corners} corners of the keys' ranges, and a side target never costs a drive the straight one gets`, () => {
        let fed = 0;
        for (const base of bases) {
            const straight = fit({ ...base, drillDigTargetZ: 0 });
            for (const drillDigTargetZ of targets) {
                const row = { ...base, drillDigTargetZ };
                try {
                    const fitted = drillDigTargetZ === 0 ? straight : fit(row);
                    if (fitted.feed.blockedBy === null) fed++;
                    expectFair(fitted);
                    if (straight.feed.blockedBy === null)
                        expect(fitted.feed.blockedBy).toBeNull();
                } catch (error) {
                    throw new Error(
                        `At ${JSON.stringify(row)}: ${String(error)}`,
                        { cause: error },
                    );
                }
            }
        }
        //  The table reaches fed drives, not only holds.
        expect(fed).toBeGreaterThan(corners / 10);
    }, 120_000);
});

describe("the dig's heading pick", () => {
    const hair = 1e-9;
    it.for([
        {
            name: "keeps a heading inside an interval",
            intervals: [[0, 0.5]],
            asked: 0.2,
            picked: 0.2,
        },
        {
            name: "keeps the straight drive at the interval's start",
            intervals: [[0, 0.5]],
            asked: 0,
            picked: 0,
        },
        {
            name: "moves a heading past the far edge a hair inside it",
            intervals: [[0, 0.5]],
            asked: 0.7,
            picked: 0.5 - hair,
        },
        {
            name: "moves one in the far edge's last digits a hair inside it",
            intervals: [[0, 0.5]],
            asked: 0.5 - 1e-12,
            picked: 0.5 - hair,
        },
        {
            name: "moves one by a near edge off the straight drive a hair inside it",
            intervals: [[0.3, 0.5]],
            asked: 0.3 + 1e-12,
            picked: 0.3 + hair,
        },
        {
            name: "takes the middle of an interval narrower than two hairs",
            intervals: [[0.3, 0.3 + hair]],
            asked: 0.6,
            picked: 0.3 + hair / 2,
        },
        {
            name: "mirrors a heading to the other side",
            intervals: [[0, 0.5]],
            asked: -0.7,
            picked: -(0.5 - hair),
        },
        {
            name: "takes the nearer of two intervals",
            intervals: [
                [0.1, 0.2],
                [0.6, 0.9],
            ],
            asked: 0.5,
            picked: 0.6 + hair,
        },
        {
            name: "finds none without an interval",
            intervals: [],
            asked: 0.2,
            picked: null,
        },
    ] as {
        name: string;
        intervals: [number, number][];
        asked: number;
        picked: number | null;
    }[])("$name", ({ intervals, asked, picked }) => {
        const heading = pickDigHeading(intervals, asked);
        if (picked === null) expect(heading).toBeNull();
        else expect(heading).toBeCloseTo(picked, 15);
    });
});
