// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { measureLength } from "@spawnite/engine/core";
import { mineralRockRadius } from "../../src/content/ore-rock";
import { NodeKind } from "../../src/gathering/resources";
import { measureToSegment } from "../../src/pvp/light";
import {
    campSolids,
    layCamps,
    solidYardModels,
} from "../../src/landmarks/BurntCampYards";
import models from "../../src/models.json";
import {
    burntCamps,
    placeInYard,
    type YardPoint,
} from "../../src/landmarks/sites";
import {
    placeOnCopy,
    type HulledModelId,
    type PlacedSolid,
} from "../../src/landmarks/yardFit";

//  A burnt camp walked as a body walks it: its tall pieces, the lean-to's
//  frame and the cart, stand solid as boxes, and every way to the fire
//  pit from each side, and the guards' loop, stands a body's width clear
//  of every box, the palisade's run and the sulfur vein's rock, so a
//  guard, a creature and a player still reach the fire. The navmesh cuts
//  each solid out with a walker's radius, so a way clear here is a way
//  the navmesh keeps.

/** Metres a walking body needs round its middle: the navmesh's walker,
 *  0.35 m, and a margin, as the watchpost's walk test reads it. */
const bodyRadius = 0.5;
/** Metres over the ground a body stands to: a box wholly above it, such
 *  as the lean-to's ridge, stops no walker. */
const bodyHeight = 1.9;

const camp = burntCamps[0];
const laid = layCamps([camp], () => 0);

/** A footprint on the ground, as a segment and its half thickness. */
interface Footprint {
    from: { x: number; z: number };
    to: { x: number; z: number };
    half: number;
}

/** A box's corners where it stands. */
function listCorners(solid: PlacedSolid) {
    const turn = new Euler(...solid.rotation);
    const corners: Vector3[] = [];
    for (const x of [-0.5, 0.5])
        for (const y of [-0.5, 0.5])
            for (const z of [-0.5, 0.5])
                corners.push(
                    new Vector3(
                        x * solid.size[0],
                        y * solid.size[1],
                        z * solid.size[2],
                    )
                        .applyEuler(turn)
                        .add(new Vector3(...solid.position)),
                );
    return corners;
}

/** A box's footprint, its longest span over the ground with the rest as
 *  its half thickness: a pole or a bed reads as the segment it covers. */
function readFootprint(solid: PlacedSolid): Footprint | null {
    const corners = listCorners(solid);
    if (Math.min(...corners.map((corner) => corner.y)) > bodyHeight)
        return null;
    return spanOutline(corners.map(({ x, z }) => ({ x, z })));
}

/** A point on the ground. */
interface Ground {
    x: number;
    z: number;
}

/** The convex outline of `points` on the ground, counter-clockwise. */
function wrapOutline(points: readonly Ground[]): Ground[] {
    const sorted = [...points].sort((a, b) => a.x - b.x || a.z - b.z);
    const cross = (o: Ground, a: Ground, b: Ground) =>
        (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
    const half = (list: Ground[]) => {
        const kept: Ground[] = [];
        for (const point of list) {
            while (
                kept.length >= 2 &&
                cross(kept[kept.length - 2], kept[kept.length - 1], point) <= 0
            )
                kept.pop();
            kept.push(point);
        }
        return kept.slice(0, -1);
    };
    return [...half(sorted), ...half([...sorted].reverse())];
}

/** A copy's outline on the ground, from its model's baked hull, or its
 *  bounds where the bake kept none, turned and scaled as the yard lays
 *  it. */
/** The ground points of a box's part below `height`: its corners under
 *  it, and where each line between two corners crosses it. Lines across a
 *  face or through the box cross inside that part, so the wrap is the same
 *  as the edges' alone. */
function sliceBelow(corners: readonly Vector3[], height: number): Ground[] {
    const low: Ground[] = corners
        .filter((corner) => corner.y < height)
        .map(({ x, z }) => ({ x, z }));
    for (const [index, a] of corners.entries())
        for (const b of corners.slice(index + 1))
            if (a.y < height !== b.y < height) {
                const share = (height - a.y) / (b.y - a.y);
                low.push({
                    x: a.x + (b.x - a.x) * share,
                    z: a.z + (b.z - a.z) * share,
                });
            }
    return low;
}

/** A model's height as the engine stands it, from its lowest point. */
function readTall(model: keyof typeof models) {
    const { min, max } = (
        models[model] as { bounds: { min: number[]; max: number[] } }
    ).bounds;
    return max[1] - min[1];
}

function outlineCopy(
    model: keyof typeof models,
    copy: (typeof laid.props)[number][1][number],
): Ground[] {
    const entry = models[model] as {
        bounds: { min: number[]; max: number[] };
        hullPoints?: number[];
    };
    const local: Ground[] = [];
    if (entry.hullPoints)
        for (let index = 0; index + 2 < entry.hullPoints.length; index += 3)
            local.push({
                x: entry.hullPoints[index],
                z: entry.hullPoints[index + 2],
            });
    else
        for (const x of [entry.bounds.min[0], entry.bounds.max[0]])
            for (const z of [entry.bounds.min[2], entry.bounds.max[2]])
                local.push({ x, z });
    const scale =
        typeof copy.scale === "number" ? copy.scale : (copy.scale?.[0] ?? 1);
    const yaw = copy.yawRadians ?? 0;
    const [x, , z] = copy.position;
    return wrapOutline(
        local.map((point) => ({
            x: x + scale * (point.x * Math.cos(yaw) + point.z * Math.sin(yaw)),
            z: z + scale * (-point.x * Math.sin(yaw) + point.z * Math.cos(yaw)),
        })),
    );
}

/** An outline's footprint: its longest span, with the rest as its half
 *  thickness. */
function spanOutline(outline: readonly Ground[]): Footprint {
    let from = outline[0];
    let to = outline[0];
    for (const one of outline)
        for (const other of outline)
            if (
                measureLength(one.x - other.x, one.z - other.z) >
                measureLength(from.x - to.x, from.z - to.z)
            ) {
                from = one;
                to = other;
            }
    const half = Math.max(
        ...outline.map((point) => measureToSegment(point, from, to)),
    );
    return { from, to, half };
}

/** Every solid the camp stands, as footprints on the ground. */
function listSolids(): Footprint[] {
    const solids: Footprint[] = [];
    for (const solid of laid.solids) {
        const footprint = readFootprint(solid);
        if (footprint) solids.push(footprint);
    }
    //  The fence runs, seats and stores use their registered collision,
    //  the same set the scene mounts solid.
    for (const [model, instances] of laid.props) {
        if (!solidYardModels.has(model)) continue;
        for (const copy of instances)
            solids.push(spanOutline(outlineCopy(model, copy)));
    }
    for (const node of camp.nodes) {
        if (node.kind !== NodeKind.SulfurVein) continue;
        const at = placeInYard(camp, node.at);
        solids.push({ from: at, to: at, half: mineralRockRadius });
    }
    return solids;
}

/** The gap between two convex outlines along the axis that parts them
 *  most, negative where they overlap: never more than their true gap. */
function measureGap(a: readonly Ground[], b: readonly Ground[]) {
    let gap = -Infinity;
    for (const outline of [a, b])
        for (let index = 0; index < outline.length; index++) {
            const from = outline[index];
            const to = outline[(index + 1) % outline.length];
            const length = measureLength(to.x - from.x, to.z - from.z);
            if (length === 0) continue;
            const axis = {
                x: (to.z - from.z) / length,
                z: -(to.x - from.x) / length,
            };
            const project = (list: readonly Ground[]) =>
                list.map((point) => point.x * axis.x + point.z * axis.z);
            const [ofA, ofB] = [project(a), project(b)];
            gap = Math.max(
                gap,
                Math.min(...ofB) - Math.max(...ofA),
                Math.min(...ofA) - Math.max(...ofB),
            );
        }
    return gap;
}

/** A circle's outline on the ground, as twelve corners round it. */
function outlineCircle(middle: Ground, radius: number): Ground[] {
    return Array.from({ length: 12 }, (_, index) => ({
        x: middle.x + radius * Math.cos((index / 12) * Math.PI * 2),
        z: middle.z + radius * Math.sin((index / 12) * Math.PI * 2),
    }));
}

/** The nearest solid's clearance along the yard-frame way `points`,
 *  stepped every quarter metre. */
function readTightest(points: readonly YardPoint[]) {
    const solids = listSolids();
    let tightest = Infinity;
    for (let index = 0; index + 1 < points.length; index++) {
        const from = placeInYard(camp, points[index]);
        const to = placeInYard(camp, points[index + 1]);
        const count = Math.ceil(
            measureLength(to.x - from.x, to.z - from.z) / 0.25,
        );
        for (let step = 0; step <= count; step++) {
            const at = {
                x: from.x + ((to.x - from.x) * step) / count,
                z: from.z + ((to.z - from.z) * step) / count,
            };
            for (const solid of solids)
                tightest = Math.min(
                    tightest,
                    measureToSegment(at, solid.from, solid.to) - solid.half,
                );
        }
    }
    return tightest;
}

/** The corners of `name`'s drawn mesh in its file's frame, through each
 *  node's world matrix, those of the parts whose material name starts with
 *  `material` alone, read as `test/pvp/cargoSack.test.ts` reads a model. */
async function readModelCorners(name: keyof typeof models, material = "") {
    const document = await new NodeIO().read(
        join(import.meta.dirname, `../../public/assets/${name}.glb`),
    );
    const corners: Vector3[] = [];
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of mesh.listPrimitives()) {
            if (
                !(primitive.getMaterial()?.getName() ?? "").startsWith(material)
            )
                continue;
            const positions = primitive.getAttribute("POSITION")?.getArray();
            if (!positions) continue;
            for (let index = 0; index + 2 < positions.length; index += 3)
                corners.push(
                    new Vector3()
                        .fromArray(positions, index)
                        .applyMatrix4(world),
                );
        }
    }
    return corners;
}

/** Whether `point` lies inside `solid`, a box where the game stands it,
 *  with 2 cm to spare. */
function isInside(point: Vector3, solid: PlacedSolid) {
    const local = point
        .clone()
        .sub(new Vector3(...solid.position))
        .applyQuaternion(
            new Quaternion()
                .setFromEuler(new Euler(...solid.rotation))
                .invert(),
        );
    return local
        .toArray()
        .every((value, axis) => Math.abs(value) <= solid.size[axis] / 2 + 0.02);
}

/** A copy of `name` stood on a slope and turned, as a camp on the
 *  valley's ground stands one, through the same `placeOnCopy` the yard
 *  lays its boxes with. */
function standOnSlope(name: HulledModelId) {
    const solids = campSolids[name];
    if (!solids) throw new Error(`No solids for ${name}.`);
    const copy = placeOnCopy(
        models[name],
        { x: 3, z: -2 },
        { y: 1.5, rotation: [0.1, 0, 0.05] },
        0.7,
    );
    return {
        boxes: solids.map((solid) => copy.placeSolid(solid)),
        //  A corner of the model, x, y and z, is the file's right, up and
        //  -ahead.
        place: (corner: Vector3) =>
            new Vector3(...copy.placePoint(corner.x, -corner.z, corner.y)),
    };
}

describe("a burnt camp, walked", () => {
    it("covers every charred pole of the lean-to with a box, on a slope", async () => {
        const stood = standOnSlope("camp-lean-to");
        //  Its poles from knee to head height: the fallen pole and the
        //  stake lie under them, and the forks' tips stand over the ridge.
        const poles = (
            await readModelCorners("camp-lean-to", "camp-char-wood")
        ).filter((corner) => corner.y > 0.3 && corner.y < 2.2);
        //  A case that reads no corner checks nothing.
        expect(poles.length).toBeGreaterThan(300);
        const loose = poles.filter(
            (corner) =>
                !stood.boxes.some((box) => isInside(stood.place(corner), box)),
        );
        expect(loose.map((corner) => corner.toArray())).toEqual([]);
    });

    it("covers the cart's tipped bed with its box, on a slope", async () => {
        const stood = standOnSlope("camp-cart");
        const [bed, wheel] = stood.boxes;
        //  The bed's boards and sides, found by undoing the tip about the
        //  bed's tail, as `models/camp_kit.py` builds the cart: within its
        //  width and length, between its floor and its sides' tops, which
        //  leaves out the shafts under it and the wheels beside it.
        const untip = new Quaternion().setFromAxisAngle(
            new Vector3(1, 0, 0),
            (-48 * Math.PI) / 180,
        );
        const tail = new Vector3(0, 0, 0.6);
        const corners = await readModelCorners("camp-cart");
        const boards = corners.filter((corner) => {
            const flat = corner
                .clone()
                .sub(tail)
                .applyQuaternion(untip)
                .add(tail);
            return (
                Math.abs(flat.x) <= 0.6 &&
                Math.abs(flat.z) <= 0.75 &&
                flat.y >= 0.09 &&
                flat.y <= 0.47
            );
        });
        expect(boards.length).toBeGreaterThan(400);
        expect(
            boards.filter((corner) => !isInside(stood.place(corner), bed)),
        ).toHaveLength(0);
        //  The standing wheel's box holds its rim and spokes.
        expect(
            corners.filter((corner) => isInside(stood.place(corner), wheel))
                .length,
        ).toBeGreaterThan(20);
    });

    it("stands four solid shelter frames", () => {
        // Two uprights, the ridge and three rafters per shelter.
        expect(laid.solids).toHaveLength(24);
        for (const solid of laid.solids)
            expect(Math.min(...solid.size)).toBeGreaterThan(0);
    });

    it("lets a body reach the fire from the gate", () => {
        expect(
            readTightest([
                { right: 0, ahead: camp.clearing.radius },
                { right: 0, ahead: 1.9 },
            ]),
        ).toBeGreaterThan(bodyRadius);
    });

    it("lets a body reach the fire from the right", () => {
        expect(
            readTightest([
                { right: camp.clearing.radius, ahead: 2.7 },
                { right: 1.5, ahead: 2.7 },
                { right: 0.9, ahead: 1.9 },
            ]),
        ).toBeGreaterThan(bodyRadius);
    });

    it("lets a body reach the fire from the left, past the palisade", () => {
        expect(
            readTightest([
                { right: -camp.clearing.radius, ahead: 2.6 },
                { right: -0.9, ahead: 1.9 },
            ]),
        ).toBeGreaterThan(bodyRadius);
    });

    it("lets a body reach the fire from behind, between the shelters", () => {
        expect(
            readTightest([
                { right: 0, ahead: -camp.clearing.radius },
                { right: 0, ahead: -8 },
                { right: -1, ahead: -5 },
                { right: -0.9, ahead: -2 },
            ]),
        ).toBeGreaterThan(bodyRadius);
    });

    it("lets the guards walk their whole loop", () => {
        const loop: YardPoint[] = [];
        for (let step = 0; step <= 48; step++) {
            const angle = (step / 48) * Math.PI * 2;
            loop.push({
                right: camp.patrol.radius * Math.cos(angle),
                ahead: camp.patrol.radius * Math.sin(angle),
            });
        }
        expect(readTightest(loop)).toBeGreaterThan(bodyRadius);
    });

    it("lays the sleepers' things clear of the seats, the shelters, the chest, the vein and each other", () => {
        const dressing = new Set([
            "watchpost-bedroll",
            "watchpost-woodpile",
            "watchpost-crate",
            "watchpost-barrel",
            "cargo-sack",
            "pack-rucksack",
        ]);
        const things = laid.props
            .filter(([model]) => dressing.has(model))
            .flatMap(([model, copies]) =>
                copies.map((copy) => ({
                    name: model,
                    outline: outlineCopy(model, copy),
                    top: readTall(model),
                })),
            );
        //  A case that reads no copy checks nothing.
        expect(things).toHaveLength(24);
        const others = [
            ...laid.props
                .filter(
                    ([model]) =>
                        model === "log-fallen" ||
                        model === "watchpost-palisade",
                )
                .flatMap(([model, copies]) =>
                    copies.map((copy) => ({
                        name: model,
                        outline: outlineCopy(model, copy),
                    })),
                ),
            //  The chest and a body's room to stand at it and open it.
            {
                name: "chest",
                outline: outlineCircle(placeInYard(camp, camp.chest), 1.2),
            },
            //  The sulfur vein and a body's room to work it.
            ...camp.nodes
                .filter((node) => node.kind === NodeKind.SulfurVein)
                .map((node) => ({
                    name: "sulfur vein",
                    outline: outlineCircle(
                        placeInYard(camp, node.at),
                        mineralRockRadius + bodyRadius,
                    ),
                })),
        ];
        //  The part of a shelter's boxes below a thing's own top, so a
        //  bedroll lies under a rafter that rises over it and a standing
        //  pack does not.
        const shelterBelow = (top: number) =>
            laid.solids
                .map((solid) => sliceBelow(listCorners(solid), top))
                .filter((low) => low.length > 0)
                .map((low, index) => ({
                    name: `shelter box ${index}`,
                    outline: wrapOutline(low),
                }));
        const tight: string[] = [];
        for (const [index, thing] of things.entries())
            for (const other of [
                ...others,
                ...shelterBelow(thing.top),
                ...things.slice(index + 1),
            ])
                if (measureGap(thing.outline, other.outline) < 0.1)
                    tight.push(`${thing.name} by ${other.name}`);
        expect(tight).toEqual([]);
    });
});
