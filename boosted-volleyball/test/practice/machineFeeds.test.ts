// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isInsideCourtVolume,
    readArenaNumbers,
} from "../../src/arena/dimensions";
import {
    MachineFeedKind,
    MachineFeedLimit,
    readMachineFeed,
} from "../../src/bots/machine";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import { pinnedCourtTuning } from "../arena/pinnedCourt";

//  The court whose walls the rows' targets and blocks were read on.
const court = readArenaNumbers(pinnedCourtTuning);
//  The feeds the rows' blocks were read with, a 10° drop for the dig and a
//  16° rise for the wall read, each from 6 m. The wall read banks 3 m past
//  the net, as the drill's short bank does, towards the centre line, at
//  the speed the machine solves.
const feedTuning = {
    ...pinnedCourtTuning,
    drillDigAngle: -10,
    drillDigHeight: 6,
    drillWallReadAngle: 16,
    drillWallReadHeight: 6,
};
const shortBank = { laneZ: 0, bankFromNet: 3 };

const netLip = {
    drillDigSpeed: 10.5,
    drillDigAngle: -19,
    ballDrag: 0.001551,
};

const decisions = [
    {
        name: "a Dig grazing the net lip at room precision",
        values: { ...netLip, drillDigHeight: 5.581 },
        blockedBy: "net",
    },
    {
        name: "a Dig just inside the net clearance margin",
        values: { ...netLip, drillDigHeight: 5.613 },
        blockedBy: "net",
    },
    {
        name: "a Dig just beyond the net clearance margin",
        values: { ...netLip, drillDigHeight: 5.62 },
        blockedBy: null,
    },
    {
        name: "a Dig whose target touches the end wall",
        courtEdits: { length: 34 },
        values: { ballRadius: 1, drillDigHeight: 8 },
        blockedBy: "end-wall",
        targetX: -16,
    },
    {
        name: "a Dig whose target is just inside the end-wall margin",
        courtEdits: { length: 34 },
        values: { ballRadius: 0.98, drillDigHeight: 8 },
        blockedBy: "end-wall",
        targetX: -16,
    },
    {
        name: "a Dig whose target is just beyond the end-wall margin",
        courtEdits: { length: 34 },
        values: { ballRadius: 0.96, drillDigHeight: 8 },
        blockedBy: null,
        targetX: -16,
    },
    { name: "a Dig with generous net clearance", values: {}, blockedBy: null },
    {
        name: "a descending Dig just past the net lip",
        values: { drillDigHeight: 5 },
        blockedBy: null,
    },
    {
        name: "a Dig into the net",
        values: { drillDigHeight: 4.2 },
        blockedBy: "net",
    },
    {
        name: "a Dig into the floor",
        values: { drillDigHeight: 1, drillDigAngle: -35 },
        blockedBy: "floor",
    },
    {
        name: "a Dig into a raised net",
        courtEdits: { netHeight: 6 },
        values: {},
        blockedBy: "net",
    },
    {
        name: "a high, wide Dig into the angled top edge",
        courtEdits: { topEdge: 6 },
        values: {
            drillDigHeight: 18,
            drillDigAngle: 0,
            drillDigSpeed: 36,
            drillDigTargetZ: 45,
        },
        blockedBy: "angled-top-edge",
    },
    {
        name: "a Dig with a larger ball that reaches the net lip",
        values: { drillDigHeight: 5, ballRadius: 1.5 },
        blockedBy: "net",
    },
    {
        name: "a rising bank just past the net lip",
        bank: true,
        values: { drillWallReadHeight: 3.8 },
        blockedBy: null,
    },
    {
        name: "a rising bank into the net lip",
        bank: true,
        values: { drillWallReadHeight: 3.7 },
        blockedBy: "net",
    },
    {
        name: "a bank into a raised net",
        bank: true,
        courtEdits: { netHeight: 6 },
        values: {},
        blockedBy: "net",
    },
    {
        name: "a bank launched down from low, which no speed carries to its line",
        bank: true,
        values: { drillWallReadHeight: 1, drillWallReadAngle: -15 },
        blockedBy: "floor",
    },
    {
        name: "a high bank below the angled face",
        bank: true,
        courtEdits: { topEdge: 6 },
        values: { drillWallReadHeight: 18, drillWallReadTargetZ: 4 },
        blockedBy: null,
    },
    {
        name: "a bank off a curved court's side wall",
        bank: true,
        courtEdits: { curveRadius: 2.5 },
        values: {},
        blockedBy: null,
    },
    {
        name: "a high bank below the curve into the angled face",
        bank: true,
        courtEdits: { topEdge: 6, curveRadius: 2.5 },
        values: { drillWallReadHeight: 18, drillWallReadTargetZ: 4 },
        blockedBy: null,
    },
    {
        name: "a bank at the negative target endpoint",
        bank: true,
        values: { ballBounce: 0.58, drillWallReadTargetZ: -4 },
        blockedBy: null,
        targetZ: -4,
    },
    {
        name: "a bank at the positive target endpoint",
        bank: true,
        values: { ballBounce: 0.36, drillWallReadTargetZ: 4 },
        blockedBy: null,
        targetZ: 4,
    },
    {
        name: "a soft bank at the far end of its target range, launched faster",
        bank: true,
        values: { ballBounce: 0.36, drillWallReadTargetZ: -4 },
        blockedBy: null,
        targetZ: -4,
    },
    {
        name: "a bank off a soft 0.3 bounce, launched faster",
        bank: true,
        values: { ballBounce: 0.3 },
        blockedBy: null,
    },
    {
        name: "a bank on a narrow court with low bounce",
        bank: true,
        aimX: -12,
        courtEdits: { length: 32, width: 30, cornerCut: 14 },
        values: { ballRadius: 1.5, ballBounce: 0.1 },
        blockedBy: "bank-angle",
    },
    {
        name: "a bank without restitution",
        bank: true,
        values: { ballBounce: 0 },
        blockedBy: "bank-angle",
    },
    {
        name: "a bank whose spawn line fits only the car",
        bank: true,
        courtEdits: { length: 42 },
        values: { ballRadius: 1.5 },
        blockedBy: "end-wall",
        targetX: -20,
    },
] satisfies ReadonlyArray<{
    name: string;
    bank?: boolean;
    aimX?: number;
    courtEdits?: Partial<typeof court>;
    values: Partial<Tuning>;
    blockedBy: string | null;
    targetX?: number;
    targetZ?: number;
}>;

for (const row of decisions) {
    it(`decides ${row.name}`, () => {
        //  The 10° launch the rows' paths were traced at.
        const tuning = {
            ...feedTuning,
            drillWallReadAngle: 10,
            ...row.values,
        };
        const applied = { ...court, ...row.courtEdits };
        const feed = readMachineFeed({
            kind: row.bank
                ? MachineFeedKind.OffWall
                : MachineFeedKind.FastDrive,
            aimX: row.aimX ?? (row.bank ? -20 : -16),
            ...(row.bank ? shortBank : {}),
            court: applied,
            tuning,
        });

        expect(feed.blockedBy).toBe(row.blockedBy);
        expect(
            isInsideCourtVolume(applied, feed.position, tuning.ballRadius),
        ).toBe(true);
        if (row.blockedBy) expect(feed.targetZ).toBeNull();
        if (row.targetX !== undefined) expect(feed.targetX).toBe(row.targetX);
        if (row.targetZ !== undefined)
            expect(feed.targetZ).toBeCloseTo(row.targetZ, 2);
    });
}

it("publishes stable machine feed identifiers", () => {
    expect(MachineFeedKind.FastDrive).toBe("fast-drive");
    expect(MachineFeedKind.OffWall).toBe("off-the-wall");
});

describe.each([
    {
        kind: MachineFeedKind.FastDrive,
        aimX: -14.45,
        heightKey: "drillDigHeight",
        targetKey: "drillDigTargetZ",
    },
    {
        kind: MachineFeedKind.OffWall,
        aimX: -14.45,
        heightKey: "drillWallReadHeight",
        targetKey: "drillWallReadTargetZ",
    },
] as const)("the $kind feed bounds", ({ kind, aimX, heightKey, targetKey }) => {
    it.each([
        {
            name: "speed cap",
            tuning: { ...tuningDefaults, ballSpeedCap: 10 },
            court,
            limit: MachineFeedLimit.SpeedCap,
        },
        {
            name: "roof",
            tuning: { ...tuningDefaults, [heightKey]: 18 },
            court: { ...court, roofHeight: 10, topEdge: 0 },
            limit: MachineFeedLimit.Roof,
        },
        {
            name: "corner wall",
            tuning: { ...tuningDefaults, ballRadius: 1.5, [targetKey]: 4 },
            court: { ...court, length: 32, width: 30, cornerCut: 14 },
            limit: MachineFeedLimit.CornerWall,
        },
    ])("names the $name while keeping the launch clear", (row) => {
        const feed = readMachineFeed({
            kind,
            aimX,
            ...(kind === MachineFeedKind.OffWall ? shortBank : {}),
            court: row.court,
            tuning: row.tuning,
        });
        const { position, targetZ, limits } = feed;
        const radius = row.tuning.ballRadius;
        //  A bank holds where its solved launch meets a bound.
        expect([...limits, feed.blockedBy]).toContain(row.limit);
        expect(isInsideCourtVolume(row.court, position, radius)).toBe(true);
        expect(position.y).toBeGreaterThan(radius);
        expect(position.y).toBeLessThan(row.court.roofHeight - radius);
        if (feed.blockedBy === null) {
            const { x, y, z } = feed.velocity;
            expect(Math.hypot(x, y, z)).toBeLessThan(
                row.tuning.ballSpeedCap + 1e-6,
            );
        }
        //  The drive comes down at a clamped target, and the faster bank
        //  meets the corner wall and holds.
        if (row.limit === MachineFeedLimit.CornerWall) {
            if (kind === MachineFeedKind.OffWall)
                expect(feed.blockedBy).toBe(MachineFeedLimit.CornerWall);
            else expect(targetZ).toBeCloseTo(0.385, 2);
        }
    });
});

it("keeps the wall read below the angled top edge on a low court", () => {
    // The 1.15 m ball must bank below the bevel. A 0.4 m ball fits higher.
    const low = { ...court, roofHeight: 10, topEdge: 6 };
    const feed = readMachineFeed({
        kind: MachineFeedKind.OffWall,
        aimX: -20,
        ...shortBank,
        court: low,
        tuning: {
            ...tuningDefaults,
            ballRadius: 1.15,
            drillWallReadHeight: 18,
        },
    });

    expect(feed.limits).toContain(MachineFeedLimit.TopEdge);
    const bankHeight = 10 - 6 / Math.SQRT2 - 0.9 * (Math.SQRT2 - 1);
    expect(feed.position.y).toBeLessThan(bankHeight);
    if (feed.blockedBy)
        throw new Error(`The bank is blocked by ${feed.blockedBy}.`);
    expect(feed.velocity.y).toBeLessThan(0.4);
});

it("banks off the side wall the asked depth past the net, on the receiving half, given the bank's depth", () => {
    const wallZ = court.width / 2 - tuningDefaults.ballRadius;
    for (const bankFromNet of [3, 7]) {
        const feed = readMachineFeed({
            kind: MachineFeedKind.OffWall,
            aimX: -20,
            laneZ: 12,
            bankFromNet,
            court,
            tuning: tuningDefaults,
        });
        if (feed.blockedBy)
            throw new Error(`The bank is blocked by ${feed.blockedBy}.`);
        //  Drag slows the ball along its path and keeps its heading, so
        //  the bank is where the launch's line across the floor meets the
        //  wall.
        const { position, velocity } = feed;
        const bankX =
            position.x + (velocity.x * (wallZ - position.z)) / velocity.z;
        expect(bankX).toBeCloseTo(-bankFromNet, 1);
        expect(feed.targetZ).toBeCloseTo(12, 5);
    }
});

it("holds a bank it cannot solve at a finite launcher spot inside the court", () => {
    const sideWall = court.width / 2;
    const cases = [
        //  No bounce leaves no sideways travel after the bank.
        {
            bankFromNet: 3,
            laneZ: 12,
            tuning: { ...tuningDefaults, ballBounce: 0 },
        },
        //  A bank at or past the aim line has no straight path to it.
        { bankFromNet: 20, laneZ: 12, tuning: tuningDefaults },
        { bankFromNet: 25, laneZ: 12, tuning: tuningDefaults },
        //  A bank so near the net that the launch would stand off the court.
        { bankFromNet: 19.5, laneZ: 12, tuning: tuningDefaults },
        //  A lane past the bank's own wall, which no bank reaches.
        { bankFromNet: 3, laneZ: 30, tuning: tuningDefaults },
    ];
    for (const { bankFromNet, laneZ, tuning } of cases) {
        const feed = readMachineFeed({
            kind: MachineFeedKind.OffWall,
            aimX: -20,
            laneZ,
            bankFromNet,
            court,
            tuning,
        });
        expect(feed.blockedBy).not.toBeNull();
        for (const value of [feed.position.x, feed.position.y, feed.position.z])
            expect(Number.isFinite(value)).toBe(true);
        expect(Math.abs(feed.position.z)).toBeLessThan(sideWall);
    }
});

it("banks every fitted wall read the asked depth past the net, or holds it, whatever the target's clamp", () => {
    const cases = [];
    for (const arenaWidth of [30, pinnedCourtTuning.arenaWidth])
        for (const laneZ of [6, 9.5, 12])
            for (const offset of [-4, 0, 4])
                for (const bankFromNet of [3, 7])
                    cases.push({ arenaWidth, laneZ, offset, bankFromNet });
    for (const { arenaWidth, laneZ, offset, bankFromNet } of cases) {
        const tuning = {
            ...pinnedCourtTuning,
            arenaWidth,
            drillWallReadTargetZ: offset,
        };
        const narrow = readArenaNumbers(tuning);
        const feed = readMachineFeed({
            kind: MachineFeedKind.OffWall,
            aimX: -20,
            laneZ,
            bankFromNet,
            court: narrow,
            tuning,
        });
        if (feed.blockedBy) continue;
        const wallZ = narrow.width / 2 - tuning.ballRadius;
        const { position, velocity } = feed;
        const bankX =
            position.x + (velocity.x * (wallZ - position.z)) / velocity.z;
        expect({ arenaWidth, laneZ, offset, bankFromNet, bankX }).toMatchObject(
            { bankX: expect.closeTo(-bankFromNet, 1) },
        );
    }
});

it("solves the bank's speed so each bank comes down on its line, faster for the deeper bank and the softer wall", () => {
    const speeds = [0.2, 0.3, 0.45, 0.6, 0.8, 1].map((ballBounce) => {
        const tuning = { ...tuningDefaults, ballBounce };
        return [3, 7].map((bankFromNet) => {
            const feed = readMachineFeed({
                kind: MachineFeedKind.OffWall,
                aimX: -20,
                laneZ: 12,
                bankFromNet,
                court,
                tuning,
            });
            if (feed.blockedBy)
                throw new Error(
                    `The ${bankFromNet} m bank at ${ballBounce} holds on ${feed.blockedBy}.`,
                );
            expect(feed.speed).toBeLessThan(tuning.ballSpeedCap);
            return feed.speed;
        });
    });
    for (const [index, [short, deep]] of speeds.entries()) {
        expect(deep).toBeGreaterThan(short ?? Infinity);
        const softer = speeds[index - 1];
        if (softer) expect(short).toBeLessThan(softer[0] ?? 0);
    }
});

it("holds a bank whose solved speed passes the speed cap, naming the cap", () => {
    const feedUnder = (ballSpeedCap: number) =>
        readMachineFeed({
            kind: MachineFeedKind.OffWall,
            aimX: -20,
            laneZ: 12,
            bankFromNet: 7,
            court,
            tuning: { ...tuningDefaults, ballBounce: 0.45, ballSpeedCap },
        });
    const free = feedUnder(tuningDefaults.ballSpeedCap);
    if (free.blockedBy) throw new Error(`The bank holds on ${free.blockedBy}.`);
    expect(feedUnder(free.speed + 0.1).blockedBy).toBeNull();
    const feed = feedUnder(free.speed - 0.1);
    expect(feed.blockedBy).toBe(MachineFeedLimit.SpeedCap);
    expect(
        isInsideCourtVolume(court, feed.position, tuningDefaults.ballRadius),
    ).toBe(true);
});

it("refuses an off-the-wall feed with no bank depth, naming the fix", () => {
    expect(() =>
        readMachineFeed({
            kind: MachineFeedKind.OffWall,
            aimX: -20,
            court,
            tuning: tuningDefaults,
        }),
    ).toThrow(/bankFromNet/);
});
