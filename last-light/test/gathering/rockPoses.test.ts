// @vitest-environment node
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    MinedState,
    minedStates,
    oreRockBrokenModel,
    oreRockModel,
} from "../../src/content/ore-rock";
import {
    sulfurRockBrokenModel,
    sulfurRockModel,
} from "../../src/content/sulfur-rock";
import { rockRubbleModel } from "../../src/content/rock-rubble";
import {
    NodeKind,
    nodeGathers,
    nodeHealth,
    readHitDamage,
    toolTiers,
} from "../../src/gathering/kinds";
import {
    isCapsuleNearHull,
    poseMineralRock,
    readColliderHull,
    readMinedState,
    readRockColliderPoints,
    readRockPose,
    type MineralRock,
} from "../../src/gathering/rockPoses";
import { readStoneMatrix, type StoneHull } from "../../src/gathering/stoneFace";
import models from "../../src/models.json";

/** A plane rising `degrees` toward +x. */
function slopeOf(degrees: number) {
    const rise = Math.tan((degrees * Math.PI) / 180);
    return { readHeightAt: ({ x }: { x: number; z: number }) => x * rise };
}

/** The stages a rock passes through under one tier's hits, from whole. */
function listStages(damage: number) {
    const stages: (MinedState | null)[] = [];
    for (let health = nodeHealth; health > 0;) {
        health = Math.max(health - damage, 0);
        stages.push(readMinedState(health));
    }
    return stages;
}

describe("a mineable rock's stage", () => {
    it("follows the hits left in thirds: whole, half, last, then spent", () => {
        expect(readMinedState(nodeHealth)).toBe(MinedState.Full);
        expect(readMinedState(17)).toBe(MinedState.Full);
        expect(readMinedState(16)).toBe(MinedState.Half);
        expect(readMinedState(9)).toBe(MinedState.Half);
        expect(readMinedState(8)).toBe(MinedState.Last);
        expect(readMinedState(1)).toBe(MinedState.Last);
        expect(readMinedState(0)).toBeNull();
    });

    it("keeps every tier's hit count, each tier passing through the half and the last piece or past it", () => {
        const pick = toolTiers.filter(
            (tier) => tier.tool === nodeGathers[NodeKind.OreOutcrop].tool,
        );
        const stages = pick.map((tier) =>
            listStages(
                readHitDamage(
                    nodeGathers[NodeKind.OreOutcrop],
                    tier.gatherRate,
                ),
            ),
        );
        //  The first tier's eight hits, two or three to a stage.
        expect(stages[0]).toEqual([
            MinedState.Full,
            MinedState.Full,
            MinedState.Half,
            MinedState.Half,
            MinedState.Half,
            MinedState.Last,
            MinedState.Last,
            null,
        ]);
        //  No tier skips a stage: no hit takes more than a third.
        for (const tier of stages)
            expect(new Set(tier)).toEqual(
                new Set([
                    MinedState.Full,
                    MinedState.Half,
                    MinedState.Last,
                    null,
                ]),
            );
        for (const tier of stages) expect(tier.at(-1)).toBeNull();
    });
});

const kinds = [
    [NodeKind.OreOutcrop, oreRockModel, oreRockBrokenModel],
    [NodeKind.SulfurVein, sulfurRockModel, sulfurRockBrokenModel],
] as const;

describe("a mineable rock's poses", () => {
    for (const [kind, whole, broken] of kinds)
        it(`stands the ${kind}'s whole block and its broken block at the content's scales, a spent one's solid its last piece`, () => {
            const rock = poseMineralRock(slopeOf(0), kind, 4, -2, 0.6);
            expect(readRockPose(rock, nodeHealth).model).toBe(whole);
            expect(readRockPose(rock, 12).model).toBe(broken);
            expect(readRockPose(rock, 6).model).toBe(broken);
            expect(readRockPose(rock, nodeHealth).scale).toEqual(
                minedStates[MinedState.Full].scale,
            );
            expect(readRockPose(rock, 12).scale).toEqual(
                minedStates[MinedState.Half].scale,
            );
            expect(readRockPose(rock, 6).scale).toEqual(
                minedStates[MinedState.Last].scale,
            );
            expect(readRockPose(rock, 0)).toBe(readRockPose(rock, 6));
        });

    it("keeps the rubble and the spent solid lower than a crouching character's 0.8 m, so they hide nobody", () => {
        const rock = poseMineralRock(slopeOf(0), NodeKind.OreOutcrop, 0, 0, 0);
        expect(readTop(readRockPose(rock, 0), 0)).toBeLessThan(0.6);
        expect(readTop(readRubble(rock), 0)).toBeLessThan(0.3);
    });

    it("lies the rubble under half the last piece's height and wider than it, so it reads as finished", () => {
        const rock = poseMineralRock(slopeOf(0), NodeKind.SulfurVein, 0, 0, 0);
        const last = readTop(readRockPose(rock, 1), 0);
        expect(readTop(readRubble(rock), 0)).toBeLessThan(last / 2);
        const { min, max } = models[rockRubbleModel].bounds;
        const { bounds } = models[sulfurRockBrokenModel];
        const lastWidth =
            (bounds.max[0] - bounds.min[0]) *
            minedStates[MinedState.Last].scale[0];
        expect(max[0] - min[0]).toBeGreaterThan(lastWidth);
    });

    it("draws ore and sulfur as one rubble, at the site's own place and turn", () => {
        const pose = (kind: (typeof kinds)[number][0]) =>
            poseMineralRock(slopeOf(12), kind, 4, -2, 0.6).rubble;
        expect(pose(NodeKind.OreOutcrop)).toEqual(pose(NodeKind.SulfurVein));
    });

    for (const degrees of [0, 12, 19])
        it(`lies the rubble along a ${degrees}° slope, so its stones neither sink nor hang`, () => {
            const ground = slopeOf(degrees);
            const site = { x: 3, z: 1 };
            const matrix = readStoneMatrix(
                readRubble(
                    poseMineralRock(
                        ground,
                        NodeKind.OreOutcrop,
                        site.x,
                        site.z,
                        1.1,
                    ),
                ),
            );
            //  The file's ground line, out to its edge on every side.
            const { max } = models[rockRubbleModel].bounds;
            const point = new Vector3();
            for (const [x, z] of [
                [0, 0],
                [max[0], 0],
                [-max[0], 0],
                [0, max[2]],
                [0, -max[2]],
            ]) {
                point.set(x, 0, z).applyMatrix4(matrix);
                expect(
                    Math.abs(point.y - ground.readHeightAt(point)),
                ).toBeLessThan(0.01);
            }
        });
});

/** A spent `rock`'s drawn rubble as a hull, so it reads as the engine
 *  stands its turned copy. It is no stone a pick strikes, so its model is
 *  outside the type. */
const readRubble = (rock: MineralRock) =>
    ({ model: rockRubbleModel, ...rock.rubble }) as unknown as StoneHull;

/** The world height of the highest corner of `pose`'s model hull. */
function readTop(pose: StoneHull, groundY: number) {
    const matrix = readStoneMatrix(pose);
    const points = models[pose.model].hullPoints;
    let top = -Infinity;
    const corner = new Vector3();
    for (let index = 0; index < points.length; index += 3)
        top = Math.max(
            top,
            corner.fromArray(points, index).applyMatrix4(matrix).y,
        );
    return top - groundY;
}

describe("a mineable rock's solid", () => {
    for (const degrees of [0, 12, 19])
        it(`stands the drawn copy's own hull in each stage on a ${degrees}° slope, about the node's foot`, () => {
            const ground = slopeOf(degrees);
            const site = { x: 3, z: 1 };
            const y = ground.readHeightAt(site);
            const rock = poseMineralRock(
                ground,
                NodeKind.SulfurVein,
                site.x,
                site.z,
                1.1,
            );
            for (const health of [nodeHealth, 6, 3]) {
                const pose = readRockPose(rock, health);
                const points = readRockColliderPoints(pose, {
                    ...site,
                    y,
                });
                const hull = models[pose.model].collider.hull;
                expect(points).toHaveLength(hull.length);
                //  As the engine stands a turned copy: seated on its
                //  registration's hull, its collider's corners under the
                //  same frame.
                const frame = new Matrix4().compose(
                    new Vector3(),
                    new Quaternion(...pose.rotation),
                    new Vector3(...pose.scale),
                );
                const corner = new Vector3();
                let lowest = Infinity;
                const seats = models[pose.model].hullPoints;
                for (let index = 0; index < seats.length; index += 3)
                    lowest = Math.min(
                        lowest,
                        corner.fromArray(seats, index).applyMatrix4(frame).y,
                    );
                for (let index = 0; index < hull.length; index += 3) {
                    corner.fromArray(hull, index).applyMatrix4(frame);
                    expect(points[index]).toBeCloseTo(
                        corner.x + pose.position[0] - site.x,
                        5,
                    );
                    expect(points[index + 1]).toBeCloseTo(
                        corner.y + pose.position[1] - lowest - y,
                        5,
                    );
                    expect(points[index + 2]).toBeCloseTo(
                        corner.z + pose.position[2] - site.z,
                        5,
                    );
                }
            }
        });
});

describe("a capsule against a rock's solid", () => {
    //  A box 2 m wide and deep and 2 m tall over its foot at the origin.
    const box = readColliderHull([
        -1, 0, -1, 1, 0, -1, -1, 2, -1, 1, 2, -1, -1, 0, 1, 1, 0, 1, -1, 2, 1,
        1, 2, 1,
    ]);
    const radius = 0.28;
    /** A character's capsule, its feet at `x`, `y` and its axis upright. */
    const standing = (x: number, y: number, z = 0) =>
        [
            { x, y: y + radius, z },
            { x, y: y + 1.4 - radius, z },
        ] as const;
    /** A capsule upright off the box's corner edge, `gap` metres clear of
     *  it on the diagonal. */
    const offCorner = (gap: number) => {
        const off = 1 + (radius + gap) / Math.SQRT2;
        return standing(off, 0, off);
    };
    it.each([
        ["inside the solid", standing(0, 0), true],
        ["against a face, its skin touching", standing(1.27, 0), true],
        //  Touching counts to 2 cm, as the engine reads two bodies.
        ["1.5 cm off a face", standing(1.295, 0), true],
        ["3 cm off a face", standing(1.31, 0), false],
        ["1 cm off a corner edge", offCorner(0.01), true],
        //  Each face's plane alone holds it within reach here.
        ["4 cm off a corner edge", offCorner(0.04), false],
        ["a hand clear of a face", standing(1.4, 0), false],
        ["its head a hand under the solid's foot", standing(0, -1.5), false],
        ["its feet on the solid's top", standing(0, 2.05), false],
        //  Its axis passes the top edge a quarter of the way along, where
        //  its two ends and its middle all stand clear.
        [
            "its axis meeting the solid between its ends and its middle",
            [
                { x: 1.45, y: 1.85, z: 0 },
                { x: 0.25, y: 3.05, z: 0 },
            ] as const,
            true,
        ],
    ])("reads a capsule %s", (_, [bottom, top], isMet) => {
        expect(isCapsuleNearHull(box, bottom, top, radius)).toBe(isMet);
    });

    it.each([
        [NodeKind.OreOutcrop, nodeHealth],
        [NodeKind.OreOutcrop, 6],
        [NodeKind.OreOutcrop, 3],
        [NodeKind.SulfurVein, nodeHealth],
        [NodeKind.SulfurVein, 6],
        [NodeKind.SulfurVein, 3],
    ] as const)(
        "reads the reach at a %s corner with %i health",
        (kind, health) => {
            const ground = slopeOf(19);
            const site = { x: 3, z: 1, y: ground.readHeightAt({ x: 3, z: 1 }) };
            const rock = poseMineralRock(ground, kind, site.x, site.z, 1.1);
            const points = readRockColliderPoints(
                readRockPose(rock, health),
                site,
            );
            const hull = readColliderHull(points);
            let corner = 0;
            for (let index = 3; index < points.length; index += 3)
                if (points[index] > points[corner]) corner = index;

            // On the +x ray from the rightmost corner, that corner is the
            // nearest point on the hull. A zero-length axis isolates its reach.
            const point = {
                x: points[corner] + radius + 0.02,
                y: points[corner + 1],
                z: points[corner + 2],
            };
            const within = { ...point, x: point.x - 1e-9 };
            const beyond = { ...point, x: point.x + 1e-9 };
            expect(isCapsuleNearHull(hull, within, within, radius)).toBe(true);
            expect(isCapsuleNearHull(hull, beyond, beyond, radius)).toBe(false);
        },
    );
});
