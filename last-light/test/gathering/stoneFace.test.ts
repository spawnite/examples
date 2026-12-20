// @vitest-environment node
import { NodeIO } from "@gltf-transform/core";
import { readFile } from "node:fs/promises";
import {
    Box3,
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Raycaster,
    Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import {
    oreRockBrokenModel,
    oreRockModel,
    seatMineralRock,
    type MineralRockModel,
} from "../../src/content/ore-rock";
import {
    sulfurRockBrokenModel,
    sulfurRockModel,
} from "../../src/content/sulfur-rock";
import { pickBite, pickReachPastFace } from "../../src/gathering/bite";
import models from "../../src/models.json";
import {
    isWithinPickReach,
    maxStrikeDrop,
    measureHullAim,
    readStoneMatrix,
    measureStrikeWarp,
    readMeanFaceRadius,
    readStoneContact,
    type StoneHull,
    type StoneSite,
} from "../../src/gathering/stoneFace";

const flat = { readHeightAt: () => 0 };

/** The whole ore rock, or `model`, at the origin on flat ground, seated
 *  as the gathering seats it, turned `yawRadians` and scaled `scale`
 *  across and `tall` up. Its thin side faces +z, its long side +x. */
function placeLow(
    yawRadians = 0,
    scale = 1,
    tall = 1,
    model: MineralRockModel = oreRockModel,
): StoneSite {
    const placed = seatMineralRock(flat, {
        model,
        x: 0,
        z: 0,
        yawRadians,
        scale: [scale, scale * tall, scale],
    });
    const turn = placed.rotation;
    const stone: StoneHull = {
        model,
        position: [...placed.position],
        rotation: [turn.x, turn.y, turn.z, turn.w],
        scale: [scale, scale * tall, scale],
    };
    return { x: 0, y: 0, z: 0, stone };
}

/** Radians from +z toward +x of the rock's thin and long sides. */
const thinSide = 0;
const longSide = Math.PI / 2;

const feetAt = (angle: number, away: number, y = 0) => ({
    x: Math.sin(angle) * away,
    y,
    z: Math.cos(angle) * away,
});

/** Where the drawn point stands, in the world, once the warp lays the
 *  clip's point toward `contact` for feet at `feet` facing it: the bend
 *  about the feet, then the turn and the slide, as `useChopWarp` lays the
 *  body. */
function placeWarpedPoint(
    feet: { x: number; y: number; z: number },
    contact: { x: number; y: number; z: number },
) {
    //  His axes: facing the contact, +x to his right, -z ahead.
    const facing = Math.atan2(contact.x - feet.x, contact.z - feet.z);
    const body = new Matrix4().makeRotationY(facing + Math.PI);
    const local = new Vector3(
        contact.x - feet.x,
        contact.y - feet.y,
        contact.z - feet.z,
    ).applyMatrix4(body.clone().invert());
    const bite = { right: local.x, ahead: -local.z, up: local.y };
    const warp = measureStrikeWarp(bite);
    const point = new Vector3(pickBite.right, pickBite.up, -pickBite.ahead)
        .applyAxisAngle(new Vector3(1, 0, 0), -warp.bendRadians)
        .applyAxisAngle(new Vector3(0, 1, 0), -warp.turnRadians)
        .add(
            new Vector3(bite.right, 0, -bite.ahead)
                .normalize()
                .multiplyScalar(warp.slide),
        );
    return point.applyMatrix4(body).add(new Vector3(feet.x, feet.y, feet.z));
}

describe("the contact read from a rock's hull", () => {
    it("reads the rock's thin side nearer its axis than its long side, and follows its turn", () => {
        const low = placeLow();
        const thin = readStoneContact(low, feetAt(thinSide, 3))!;
        const long = readStoneContact(low, feetAt(longSide, 3))!;
        expect(thin.radius).toBeLessThan(0.7);
        expect(long.radius).toBeGreaterThan(thin.radius + 0.1);
        expect(thin.y).toBeCloseTo(pickBite.up, 6);
        const turned = readStoneContact(
            placeLow(Math.PI / 2),
            feetAt(thinSide + Math.PI / 2, 3),
        )!;
        expect(turned.radius).toBeCloseTo(thin.radius, 2);
    });

    it("stands within 4 cm of the drawn mesh's face, and 1 cm on the mean, round each rock model", async () => {
        const io = new NodeIO();
        const rockModels: MineralRockModel[] = [
            oreRockModel,
            oreRockBrokenModel,
            sulfurRockModel,
            sulfurRockBrokenModel,
        ];
        for (const model of rockModels) {
            const glb = await readFile(
                new URL(`../../public/${models[model].path}`, import.meta.url),
            );
            const document = await io.readBinary(new Uint8Array(glb));
            const meshes: Mesh[] = [];
            for (const node of document.getRoot().listNodes()) {
                const mesh = node.getMesh();
                if (!mesh) continue;
                for (const primitive of mesh.listPrimitives()) {
                    const geometry = new BufferGeometry();
                    geometry.setAttribute(
                        "position",
                        new BufferAttribute(
                            Float32Array.from(
                                primitive.getAttribute("POSITION")!.getArray()!,
                            ),
                            3,
                        ),
                    );
                    const indices = primitive.getIndices()?.getArray();
                    if (indices)
                        geometry.setIndex(
                            new BufferAttribute(Uint32Array.from(indices), 1),
                        );
                    //  The file's origin on the ground: the seat beds its
                    //  depth under it, as `placeLow` stands the hull.
                    geometry.applyMatrix4(
                        new Matrix4().fromArray(node.getWorldMatrix()),
                    );
                    meshes.push(
                        new Mesh(
                            geometry,
                            new MeshBasicMaterial({ side: DoubleSide }),
                        ),
                    );
                }
            }
            const site = placeLow(0, 1, 1, model);
            const ray = new Raycaster();
            const gaps: number[] = [];
            for (let index = 0; index < 72; index++) {
                const angle = (index / 72) * Math.PI * 2;
                const contact = readStoneContact(site, feetAt(angle, 2))!;
                ray.set(
                    new Vector3(
                        Math.sin(angle) * 4,
                        pickBite.up,
                        Math.cos(angle) * 4,
                    ),
                    new Vector3(-Math.sin(angle), 0, -Math.cos(angle)),
                );
                const hit = ray.intersectObjects(meshes, false)[0];
                gaps.push(
                    contact.radius - Math.hypot(hit.point.x, hit.point.z),
                );
            }
            const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
            expect(Math.max(...gaps.map(Math.abs))).toBeLessThan(0.04);
            expect(Math.abs(mean)).toBeLessThan(0.01);
        }
    });

    it("takes the point onto a stone lower than it, at its top, within the bend", () => {
        //  The rock at a fifth of its height: its top, about 0.21 m, stands
        //  under the point's 0.31 m.
        const slab = placeLow(0, 1, 0.2);
        const feet = feetAt(thinSide, 1.6);
        const contact = readStoneContact(slab, feet)!;
        expect(contact.y).toBeLessThan(pickBite.up - 0.03);
        expect(pickBite.up - contact.y).toBeLessThan(maxStrikeDrop);
        expect(isWithinPickReach(feet, slab)).toBe(true);
        expect(
            placeWarpedPoint(feet, contact).distanceTo(
                new Vector3(contact.x, contact.y, contact.z),
            ),
        ).toBeLessThan(0.001);
    });

    it("takes the top nearer the feet uphill of a rock, where its face at the point's height stands past the stroke", () => {
        //  The feet 0.85 m over the rock's ground: the stone stands lower
        //  than the point there, and the point drops onto its top.
        const low = placeLow();
        const feet = feetAt(thinSide, 1.4, 0.85);
        const contact = readStoneContact(low, feet)!;
        expect(
            Math.hypot(contact.x - feet.x, contact.z - feet.z),
        ).toBeLessThanOrEqual(pickReachPastFace);
        expect(feet.y + pickBite.up - contact.y).toBeGreaterThan(0);
        expect(
            placeWarpedPoint(feet, contact).distanceTo(
                new Vector3(contact.x, contact.y, contact.z),
            ),
        ).toBeLessThan(0.001);
    });
});

describe("the reach by the bearing struck", () => {
    it("lays the point on the stone from every stance it takes round each stage of the rock, and takes none the warp cannot close", () => {
        for (const [scale, tall, model] of [
            [1, 1, oreRockModel],
            [1, 1, oreRockBrokenModel],
            [0.62, 0.6 / 0.62, oreRockBrokenModel],
        ] as const) {
            const low = placeLow(0.4, scale, tall, model);
            const mean = readMeanFaceRadius(low);
            for (let index = 0; index < 72; index++) {
                const angle = (index / 72) * Math.PI * 2;
                for (
                    let away = 0.6;
                    away <= mean + pickReachPastFace + 0.5;
                    away += 0.05
                ) {
                    const feet = feetAt(angle, away);
                    const contact = readStoneContact(low, feet)!;
                    //  Inside the stone, or nearer it than a body stands:
                    //  no stance.
                    if (away - contact.radius < 0.45) continue;
                    const point = placeWarpedPoint(feet, contact);
                    const meets =
                        point.distanceTo(
                            new Vector3(contact.x, contact.y, contact.z),
                        ) < 1e-6;
                    if (isWithinPickReach(feet, low)) expect(meets).toBe(true);
                    else expect(meets).toBe(false);
                }
            }
        }
    });

    it("reaches the long side from farther than the thin side, by its own face and not one mean radius", () => {
        const low = placeLow();
        const farthest = (side: number) => {
            let away = 0.6;
            while (isWithinPickReach(feetAt(side, away + 0.01), low))
                away += 0.01;
            return away;
        };
        //  The long side's face stands 0.19 m farther out than the thin
        //  side's at the point's height.
        expect(farthest(longSide) - farthest(thinSide)).toBeGreaterThan(0.1);
    });

    it("takes no contact under a stone that stands over the point", () => {
        //  The rock with its foot 0.4 m over the feet: the point at 0.31 m
        //  meets nothing under it.
        const raised = placeLow();
        const [x, y, z] = (raised.stone as StoneHull).position;
        const over: StoneSite = {
            ...raised,
            stone: {
                ...(raised.stone as StoneHull),
                position: [x, y + 0.5, z],
            },
        };
        expect(isWithinPickReach(feetAt(thinSide, 1.3), over)).toBe(false);
        //  A post whose foot stands 0.4 m over the feet: the point at 0.32 m
        //  meets nothing.
        const post: StoneSite = {
            x: 0,
            y: 0.4,
            z: 0,
            stone: { radius: 0.7, height: 0.8 },
        };
        expect(isWithinPickReach({ x: 1.5, y: 0, z: 0 }, post)).toBe(false);
    });

    it("allows the room's slack past the reach and no more", () => {
        const low = placeLow();
        const thin = thinSide;
        let edge = 0.6;
        while (isWithinPickReach(feetAt(thin, edge + 0.01), low)) edge += 0.01;
        expect(isWithinPickReach(feetAt(thin, edge + 0.9), low, 1)).toBe(true);
        expect(isWithinPickReach(feetAt(thin, edge + 1.1), low, 1)).toBe(false);
    });
});

describe("the crosshair's aim at a rock's hull", () => {
    //  The last piece: the broken block at its last stage's scale.
    const [across, tall] = [0.62, 0.6 / 0.62];
    const stone = placeLow(0.4, across, tall, oreRockBrokenModel)
        .stone as StoneHull;
    const top = new Box3().setFromPoints(readCorners(stone)).max.y;
    /** The aim along `direction` from `origin`, a camera 4 m off. */
    const aim = (origin: Vector3, direction: Vector3) =>
        measureHullAim(stone, { origin, direction: direction.normalize() });
    it("misses a last piece a level ray passes over", () => {
        expect(aim(new Vector3(-4, top + 0.3, 0), new Vector3(1, 0, 0))).toBe(
            Infinity,
        );
    });
    it("meets a last piece a ray comes down into from above", () => {
        const along = aim(
            new Vector3(-3, top + 1.5, 0),
            new Vector3(3, -1.5 - top / 2, 0),
        );
        expect(along).toBeLessThan(4);
    });
    it.each([
        ["east", 1],
        ["west", -1],
    ])(
        "meets the block's edge from the %s, where a ray past it misses",
        (_, side) => {
            //  Just inside and just outside its widest corner on that side.
            const corners = readCorners(stone);
            const edge = corners.reduce((best, corner) =>
                corner.x * side > best.x * side ? corner : best,
            );
            const from = (past: number) =>
                aim(
                    new Vector3(edge.x + side * past, edge.y, -4),
                    new Vector3(0, 0, 1),
                );
            expect(from(-0.02)).toBeLessThan(Infinity);
            expect(from(0.02)).toBe(Infinity);
        },
    );
});

/** `stone`'s hull corners, as it stands in the world. */
function readCorners(stone: StoneHull): Vector3[] {
    const points = (models[stone.model] as { hullPoints: number[] }).hullPoints;
    const matrix = readStoneMatrix(stone);
    const corners: Vector3[] = [];
    for (let index = 0; index < points.length; index += 3)
        corners.push(
            new Vector3().fromArray(points, index).applyMatrix4(matrix),
        );
    return corners;
}
