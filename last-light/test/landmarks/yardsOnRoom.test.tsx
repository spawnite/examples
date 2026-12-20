// @vitest-environment node
import { afterAll, expect, it, onTestFinished } from "vitest";
import type { ReactNode } from "react";
import {
    capsule,
    castRay,
    castShape,
    createQuery,
    Entity,
    GroundTrait,
    NavMeshTrait,
    NavMeshAround,
    createGameWorld,
    Landscape,
    mountHeadlessScene,
    overlapShape,
    registerMap,
    stepSeconds,
} from "@spawnite/engine";
import { createGroundSurface, findPath } from "@spawnite/engine/core";
import { setWorldRole, WorldRole } from "@spawnite/engine/testing";
import { heightfieldMapSchema, terrainMap } from "@spawnite/schema";
import valley from "../../src/maps/valley.json";
import { game } from "../../src/game";
import "../../src/models";
import { Vector3 } from "three";
import { LandmarkYards } from "../../src/landmarks/LandmarkYards";
import { layCamps, layWorkings } from "../../src/landmarks/BurntCampYards";
import {
    burntCamps,
    placeInYard,
    sulfurWorkings,
    type CampYard,
    type SiteNode,
    type YardPoint,
} from "../../src/landmarks/sites";
import { readNodeCollider } from "../../src/gathering/nodes";
import { keeperCapsule } from "../../src/movement/keeperBody";
import {
    placeOnCopy,
    scaleModelShape,
    turnHull,
} from "../../src/landmarks/yardFit";
import models from "../../src/models.json";

//  The yards mount on a room, which has no canvas and runs no frame: what
//  reads the camera, such as the nearest yards' pick, stands inside their
//  views, which a room skips.

/** A flat field wide enough for depth 1's camps, so the camps' fires
 *  mount beside every fort's lights. */
const flatField = {
    ...terrainMap,
    size: 1800,
    hills: { ...terrainMap.hills, amplitude: 0 },
    regions: {},
    paths: {},
    props: {},
    scatter: Object.fromEntries(
        Object.keys(terrainMap.scatter).map((kind) => [kind, 0]),
    ),
    materials: valley.materials,
    ground: valley.ground,
};
const unregisterField = registerMap("yards-on-room", flatField);
const slopeField = heightfieldMapSchema.parse({
    ...valley,
    props: {},
    scatter: flatField.scatter,
});
const unregisterSlope = registerMap("yards-on-slope", slopeField);
afterAll(unregisterField);
afterAll(unregisterSlope);

async function standYards(map = "yards-on-room", nodes?: ReactNode) {
    const world = createGameWorld(game);
    setWorldRole(world, WorldRole.Room);
    const scene = await mountHeadlessScene(
        () => (
            <Landscape map={map} navMesh={{ around: NavMeshAround.Invokers }}>
                <LandmarkYards />
                {nodes}
            </Landscape>
        ),
        world,
    );
    onTestFinished(async () => {
        await scene.unmount();
        scene.world.destroy();
    });
    stepSeconds(scene, 0.5);
    return scene;
}

it("mounts every yard on a room and steps it", async () => {
    await standYards();
}, 120_000);

it("stops shots on both sides of the lean-to canvas while leaving its burnt corner open", async () => {
    const { world } = await standYards();
    const laid = layCamps([burntCamps[0]], () => 0);
    const [, [leanTo]] = laid.props.find(([id]) => id === "camp-lean-to")!;
    const [x, y, z] = leanTo.position;
    const copy = placeOnCopy(
        models["camp-lean-to"],
        { x, z },
        { y, rotation: [0, 0, 0] },
        leanTo.yawRadians!,
    );
    function cast(right: number, up: number, start: number, end: number) {
        const from = new Vector3(...copy.placePoint(right, start, up));
        const to = new Vector3(...copy.placePoint(right, end, up));
        return castRay(world, {
            from,
            direction: to.sub(from).normalize(),
            maxDistance: Math.abs(end - start),
        });
    }
    // The sheet crosses these two rays at the middle, clear of the frame.
    expect(cast(-0.55, 1.5, 1, -1)?.distance).toBeCloseTo(0.982, 2);
    expect(cast(-0.55, 1.5, -1, 1)?.distance).toBeCloseTo(1.018, 2);
    expect(cast(1.1, 1, 1, -1)).toBeNull();
}, 120_000);

const slope = createGroundSurface(slopeField);
const readHeight = (x: number, z: number) => slope.readHeightAt({ x, z });

function standVeins(site: CampYard & { nodes: readonly SiteNode[] }) {
    return site.nodes.map(({ at, kind }) => {
        const { x, z } = placeInYard(site, at);
        const y = readHeight(x, z);
        return (
            <Entity
                key={[x, z].join(",")}
                position={[x, y, z]}
                collider={readNodeCollider({ kind, x, y, z }, false)}
            />
        );
    });
}

function feet(site: CampYard, point: YardPoint) {
    const { x, z } = placeInYard(site, point);
    return new Vector3(x, readHeight(x, z), z);
}

const standingKeeper = capsule(keeperCapsule);

function walkRoute(
    scene: Awaited<ReturnType<typeof standYards>>,
    from: Vector3,
    to: Vector3,
) {
    const ground = scene.world.queryFirst(createQuery(GroundTrait))!;
    for (const [label, feet] of [
        ["start", from],
        ["end", to],
    ] as const) {
        const position = feet.clone();
        position.y += keeperCapsule.height / 2;
        expect(
            overlapShape(scene.world, {
                shape: standingKeeper,
                position,
                ignore: [ground],
            }),
            `keeper's capsule fits at route ${label}`,
        ).toHaveLength(0);
    }
    const handle = ground.get(NavMeshTrait)?.handle;
    expect(handle).toBeDefined();
    findPath(handle!, { from, to });
    stepSeconds(scene, 0.35);
    const route = findPath(handle!, { from, to });
    expect(route).toMatchObject({ partial: false });
    const corners = route.corners!;
    expect(
        corners[0].distanceTo(from),
        "distance from route start",
    ).toBeLessThan(0.75);
    expect(
        corners[corners.length - 1].distanceTo(to),
        "distance from route end",
    ).toBeLessThan(0.75);
    return corners;
}

/** The feet of each placed fence run or heap stay within a hand of the ground. */
function checkGroundContact(
    yard: ReturnType<typeof layCamps>,
    model: "watchpost-palisade" | "rock-painted-b",
) {
    const instances = yard.props.find(([id]) => id === model)?.[1];
    expect(instances?.length).toBeGreaterThan(0);
    for (const instance of instances!) {
        const scale = instance.scale as [number, number, number];
        const rotation = instance.rotation as [number, number, number];
        const corners = turnHull(
            scaleModelShape(models[model], scale),
            rotation,
            instance.yawRadians!,
        );
        const [x, y, z] = instance.position;
        const floor = Math.min(...corners.map((point) => point.y));
        for (const point of corners.filter((point) => point.y <= floor + 0.08))
            expect(
                Math.abs(
                    y + point.y - floor - readHeight(x + point.x, z + point.z),
                ),
            ).toBeLessThan(0.2);
    }
}

it("lets a body reach the fire through the north-east camp's gate on its actual slope", async () => {
    const camp = burntCamps.find(({ id }) => id === "camp-north-east")!;
    const scene = await standYards("yards-on-slope", standVeins(camp));
    const laid = layCamps([camp], readHeight);
    expect(laid.canvases).toHaveLength(4);
    const from = feet(camp, { right: 0, ahead: camp.yardRadius + 4 });
    const to = feet(camp, { right: 0, ahead: 1.75 });
    const route = walkRoute(scene, from, to);
    // The ends of the two fence runs leave the central strip open at the gate.
    const gate = feet(camp, { right: 0, ahead: 12.5 });
    const ahead = from.clone().sub(gate).setY(0).normalize();
    const right = new Vector3(-ahead.z, 0, ahead.x);
    const offset = (corner: Vector3) => corner.clone().sub(gate).dot(ahead);
    const crossing = route.findIndex(
        (corner, index) =>
            index > 0 && offset(route[index - 1]) >= 0 && offset(corner) < 0,
    );
    expect(crossing, "route enters across the gate plane").toBeGreaterThan(0);
    const before = route[crossing - 1];
    const after = route[crossing];
    const atGate = before
        .clone()
        .lerp(after, offset(before) / (offset(before) - offset(after)));
    expect(
        Math.abs(atGate.sub(gate).dot(right)),
        "route crosses inside the open gate",
    ).toBeLessThan(4);
    checkGroundContact(laid, "watchpost-palisade");

    // A body hits the canvas down its slope.
    const [, [leanTo]] = laid.props.find(([id]) => id === "camp-lean-to")!;
    const [x, y, z] = leanTo.position;
    const copy = placeOnCopy(
        models["camp-lean-to"],
        { x, z },
        { y, rotation: leanTo.rotation as [number, number, number] },
        leanTo.yawRadians!,
    );
    const start = new Vector3(...copy.placePoint(-0.55, -2.35, 0.98));
    const end = new Vector3(...copy.placePoint(-0.55, 0.7, 0.98));
    const direction = end.clone().sub(start);
    const ground = scene.world.queryFirst(createQuery(GroundTrait))!;
    expect(
        castShape(scene.world, {
            shape: capsule({ radius: 0.35, height: 1.8 }),
            from: start,
            direction: direction.clone().normalize(),
            maxDistance: direction.length(),
            ignore: [ground],
        }),
    ).not.toBeNull();
}, 120_000);

it.each([
    ["working-north-west", 6],
    ["working-2-3", 6],
    ["working-4-3", 8],
] as const)(
    "lets a body walk between every pair of rocks at %s",
    async (id, count) => {
        const working = sulfurWorkings.find((site) => site.id === id)!;
        const scene = await standYards("yards-on-slope", standVeins(working));
        const stands = working.nodes.map(({ at }) => {
            const towards = 1 - 1.5 / Math.hypot(at.right, at.ahead);
            return feet(working, {
                right: at.right * towards,
                ahead: at.ahead * towards,
            });
        });
        expect(stands).toHaveLength(count);
        for (const [index, from] of stands.entries())
            for (const to of stands.slice(index + 1)) {
                const route = walkRoute(scene, from, to);
                for (const corner of route)
                    expect(
                        Math.hypot(
                            corner.x - working.middle.x,
                            corner.z - working.middle.z,
                        ),
                    ).toBeLessThan(working.yardRadius);
            }
        checkGroundContact(
            layWorkings([working], readHeight),
            "rock-painted-b",
        );
    },
    120_000,
);
