// @vitest-environment node
import { Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { defaultCharacterController, ShapeType } from "@spawnite/engine/core";
import { placeSite, type PlacedSite } from "../../src/gathering/forestSites";
import {
    findAimedSite,
    readPastReachNote,
} from "../../src/gathering/GatheringNodes";
import { GatherRefusal } from "../../src/gathering/gather";
import { Tool } from "../../src/gathering/tool";
import { readRockCollider } from "../../src/gathering/nodes";
import { NodeKind, nodeHealth } from "../../src/gathering/resources";
import {
    isCapsuleNearHull,
    readColliderHull,
    readRockPose,
} from "../../src/gathering/rockPoses";
import { isStrikeInReach } from "../../src/gathering/strike";
import { readStoneMatrix } from "../../src/gathering/stoneFace";
import { keeperCapsule } from "../../src/movement/keeperBody";
import { forestEdgeCamera } from "../../src/scenes/forestEdgeCamera";
import models from "../../src/models.json";

//  A rock takes every strike, its last included, from wherever a walk
//  into it stops. The walk stops beside each stage, never on it: a stage
//  lower than the step a body walks up, such as the last piece, is a
//  solid no walk steps up onto. From there, and a step back, the one reach
//  the prompt, the click and the room read lands, and the crosshair on the
//  piece finds it. So it does from on top of the piece, where a jump may
//  still land a keeper.

const kinds = [NodeKind.OreOutcrop, NodeKind.SulfurVein] as const;
/** Health left at each stage a first-tier pick leaves: whole, after one,
 *  two and three of its four hits. */
const stages = [
    ["whole", nodeHealth],
    ["after one hit", (nodeHealth * 3) / 4],
    ["half mined", nodeHealth / 2],
    ["the last piece", nodeHealth / 4],
] as const;
/** Flat ground, a valley slope and one steeper than any valley rock stands on (0.37 at most), rising along +z. */
const grounds = [
    ["flat", () => 0],
    ["a 0.3 slope", (_x: number, z: number) => 0.3 * z],
    ["a 0.4 slope", (_x: number, z: number) => 0.4 * z],
] as const;
/** Every 30 degrees round the rock. */
const bearings = Array.from(
    { length: 12 },
    (_, index) => (index * Math.PI) / 6,
);

type ReadHeight = (x: number, z: number) => number;

/** Each solid of `site`'s rock with `health` left that a walk meets: its
 *  corners about the foot, packed for the capsule test, its top, and
 *  whether a walk may step up onto it. */
function readSolids(site: PlacedSite, health: number) {
    const declared = readRockCollider(site, health, false);
    const colliders = Array.isArray(declared) ? declared : [declared];
    return colliders.flatMap((collider) => {
        const shape = collider.shape;
        if (
            collider.trigger ||
            !shape ||
            !("type" in shape) ||
            shape.type !== ShapeType.ConvexHull ||
            !shape.points
        )
            return [];
        const points = [...shape.points];
        let top = -Infinity;
        for (let index = 1; index < points.length; index += 3)
            top = Math.max(top, points[index]);
        return [
            {
                hull: readColliderHull(points),
                top: site.y + top,
                isStepped: collider.characterStepUp !== false,
            },
        ];
    });
}

/** Where a body walking in along `bearing` first meets `site`'s rock, its
 *  feet on the ground, and the solids it meets there. */
function findWalkStop(
    site: PlacedSite,
    health: number,
    readHeight: ReadHeight,
    bearing: number,
) {
    const solids = readSolids(site, health);
    const { radius, height } = keeperCapsule;
    const away = { x: Math.sin(bearing), z: Math.cos(bearing) };
    let stop = 3;
    let met: typeof solids = [];
    for (let distance = 3; distance > 0; distance -= 0.01) {
        const x = site.x + away.x * distance;
        const z = site.z + away.z * distance;
        const y = readHeight(x, z);
        met = solids.filter(({ hull }) =>
            isCapsuleNearHull(
                hull,
                { x: x - site.x, y: y - site.y + radius, z: z - site.z },
                {
                    x: x - site.x,
                    y: y - site.y + height - radius,
                    z: z - site.z,
                },
                radius,
            ),
        );
        if (met.length > 0) break;
        stop = distance;
    }
    const x = site.x + away.x * stop;
    const z = site.z + away.z * stop;
    return { feet: { x, y: readHeight(x, z), z }, met, away, stop };
}

/** The middle of the drawn stage of `site` with `health` left. */
function readPieceMiddle(site: PlacedSite, health: number) {
    if (!site.rock) throw new Error(`${site.id} stands no rock.`);
    const pose = readRockPose(site.rock, health);
    const corners = models[pose.model].collider.hull;
    const matrix = readStoneMatrix(pose);
    const middle = new Vector3();
    for (let index = 0; index < corners.length; index += 3)
        middle.add(
            new Vector3().fromArray(corners, index).applyMatrix4(matrix),
        );
    return middle.divideScalar(corners.length / 3);
}

/** The play camera's crosshair from a keeper at `feet`, on `target`. */
function readCrosshair(
    feet: { x: number; y: number; z: number },
    target: Vector3,
) {
    const pivot = new Vector3(
        feet.x,
        feet.y + 1.5 + forestEdgeCamera.pivotRise,
        feet.z,
    );
    const facing = new Vector3(
        target.x - feet.x,
        0,
        target.z - feet.z,
    ).normalize();
    pivot.addScaledVector(
        new Vector3(-facing.z, 0, facing.x),
        forestEdgeCamera.shoulderOffset,
    );
    const direction = target.clone().sub(pivot).normalize();
    return new Ray(
        pivot.clone().addScaledVector(direction, -forestEdgeCamera.distance),
        direction,
    );
}

const cases = kinds.flatMap((kind) =>
    grounds.flatMap(([ground, readHeight]) =>
        stages.map(
            ([stage, health]) =>
                [kind, stage, ground, health, readHeight] as const,
        ),
    ),
);

describe("a walk into a mineable rock", () => {
    it.each(cases)(
        "%s, %s, on %s: stops beside it, never stepping up, on every bearing",
        (kind, _, __, health, readHeight) => {
            const site = placeSite(
                { kind, x: 0, z: 0, id: `${kind}-0` },
                readHeight,
            );
            for (const bearing of bearings) {
                const { feet, met } = findWalkStop(
                    site,
                    health,
                    readHeight,
                    bearing,
                );
                expect(met.length).toBeGreaterThan(0);
                for (const solid of met)
                    expect(
                        !solid.isStepped ||
                            solid.top - feet.y >
                                defaultCharacterController.stepHeight,
                    ).toBe(true);
            }
        },
    );

    it.each(cases)(
        "%s, %s, on %s: lands from where the walk stops and a step back",
        (kind, _, __, health, readHeight) => {
            const site = placeSite(
                { kind, x: 0, z: 0, id: `${kind}-0` },
                readHeight,
            );
            for (const bearing of bearings) {
                const { away, stop } = findWalkStop(
                    site,
                    health,
                    readHeight,
                    bearing,
                );
                for (const distance of [stop, stop + 0.5]) {
                    const x = site.x + away.x * distance;
                    const z = site.z + away.z * distance;
                    const feet = { x, y: readHeight(x, z), z };
                    expect(isStrikeInReach(site, health, feet)).toBe(true);
                    const ray = readCrosshair(
                        feet,
                        readPieceMiddle(site, health),
                    );
                    expect(
                        findAimedSite([site], ray, {
                            readHealth: () => health,
                        }),
                    ).toBe(site);
                }
            }
        },
    );

    it.each(cases)(
        "%s, %s, on %s: a click swings at it where the pick reaches, and past the reach says why by the tool in hand",
        (kind, _, __, health, readHeight) => {
            const site = placeSite(
                { kind, x: 0, z: 0, id: `${kind}-0` },
                readHeight,
            );
            const middle = readPieceMiddle(site, health);
            for (const bearing of bearings) {
                const { away, stop } = findWalkStop(
                    site,
                    health,
                    readHeight,
                    bearing,
                );
                const readFeet = (distance: number) => {
                    const x = site.x + away.x * distance;
                    const z = site.z + away.z * distance;
                    return { x, y: readHeight(x, z), z };
                };
                let edge = stop;
                while (isStrikeInReach(site, health, readFeet(edge)))
                    edge += 0.05;
                //  Where the walk stops, a step back, and a step past the
                //  reach.
                for (const distance of [stop, stop + 0.5, edge + 0.3]) {
                    const feet = readFeet(distance);
                    const inReach = distance < edge;
                    //  At the piece, and level over it from the eyes.
                    const atPiece = readCrosshair(feet, middle);
                    const level = readCrosshair(
                        feet,
                        middle
                            .clone()
                            .setY(feet.y + 1.5 + forestEdgeCamera.pivotRise),
                    );
                    for (const tool of [Tool.Pick, Tool.Axe]) {
                        const readClick = (ray: Ray) => ({
                            target: findAimedSite(inReach ? [site] : [], ray, {
                                readHealth: () => health,
                            }),
                            note: readPastReachNote(
                                [site],
                                ray,
                                feet,
                                tool,
                                () => health,
                            ),
                        });
                        expect(readClick(atPiece)).toEqual(
                            inReach
                                ? { target: site, note: null }
                                : {
                                      target: null,
                                      note:
                                          tool === Tool.Pick
                                              ? GatherRefusal.OutOfReach
                                              : GatherRefusal.WrongTool,
                                  },
                        );
                        expect(readClick(level)).toEqual({
                            target: null,
                            note: null,
                        });
                    }
                }
            }
        },
    );

    it.each(
        kinds.flatMap((kind) =>
            grounds.map(
                ([ground, readHeight]) => [kind, ground, readHeight] as const,
            ),
        ),
    )(
        "%s, the last piece, on %s: lands from on top of it, where a jump stands a keeper, and the crosshair finds it",
        (kind, _, readHeight) => {
            const health = nodeHealth / 4;
            const site = placeSite(
                { kind, x: 0, z: 0, id: `${kind}-0` },
                readHeight,
            );
            const top = Math.max(
                ...readSolids(site, health).map((each) => each.top),
            );
            const middle = readPieceMiddle(site, health);
            for (const across of [0, 0.15, 0.3])
                for (const bearing of bearings) {
                    const feet = {
                        x: site.x + Math.sin(bearing) * across,
                        y: top,
                        z: site.z + Math.cos(bearing) * across,
                    };
                    expect(isStrikeInReach(site, health, feet)).toBe(true);
                    //  Looking down past the feet onto the stone.
                    const target = middle
                        .clone()
                        .add(
                            new Vector3(
                                Math.sin(bearing),
                                0,
                                Math.cos(bearing),
                            ).multiplyScalar(-0.2),
                        );
                    const ray = readCrosshair(feet, target);
                    expect(
                        findAimedSite([site], ray, {
                            readHealth: () => health,
                        }),
                    ).toBe(site);
                }
        },
    );
});
