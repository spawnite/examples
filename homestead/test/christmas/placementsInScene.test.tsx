import { act } from "react";
import { Quaternion, Vector3 } from "three";
import { expect } from "vitest";
import {
    setUnixSeconds,
    type CreateTestWorld,
    type Scene,
} from "@spawnite/engine/testing";
import {
    BodyTrait,
    ColliderTrait,
    readTrait,
    requireAuthority,
    RigidBodyType,
    stepSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    scatterSeasonPines,
    seasonPlans,
    type GroundSpot,
    type SeasonMap,
} from "../../src/christmas/placements";
import { holdSeason } from "../seasonHold";
import { BuildStageTrait } from "../../src/kits/diorama-village";
import { FarmMap } from "../../src/farm/maps";
import { Town, townMap } from "../../src/scenes/Town";
import { it, mapScenes, type Farmyard } from "../farm/farmyard";
import { setTrait } from "../writes";

//  A season's piece shares no spot with anything solid the map stands,
//  whether its map file places it or the game's code does: a lamp, a
//  sign, a stall, a cart, an enemy, a rock or an oak. Each map is mounted
//  headless, out of season so no piece of its own is read, and its fixed
//  colliders read, so a piece placed in code is held as a prop of the map
//  file is. It is read again with every staged build finished, such as
//  the quay's board and the forge. The ground's own chunks are left to
//  the scatter's open-grass rule.

/** Metres a piece keeps from a solid thing's footprint: past a pine's
 *  lowest boughs and a heap's widest present, so the two never stand in
 *  each other. */
const pieceClearance = 1;

/** A solid thing's footprint on the ground: a rectangle, `halfSize`
 *  each way from its middle, turned `yawRadians` about up, or a circle
 *  of `radius`. */
interface Footprint {
    at: GroundSpot;
    yawRadians: number;
    halfSize: readonly [x: number, z: number];
    radius: number;
    kind: string;
}

const readColliders = (entity: Entity) =>
    readTrait(entity, ColliderTrait)?.colliders ?? [];

type ColliderShape = ReturnType<typeof readColliders>[number]["shape"];

/** A shape's footprint in its collider's frame: its sizes, and where its
 *  middle stands off the collider's own, for a hull drawn from a corner. */
type ShapeFootprint = Pick<Footprint, "halfSize" | "radius"> & {
    middle?: GroundSpot;
};

/** A collider's footprint in its own frame, or null for the ground's own
 *  chunks: a box's or a hull's half sizes across the ground, or a round
 *  shape's radius. */
function measureShape(shape: ColliderShape): ShapeFootprint | null {
    switch (shape.type) {
        case "box":
            return {
                halfSize: [shape.size[0] / 2, shape.size[2] / 2],
                radius: 0,
            };
        case "cylinder":
        case "capsule":
        case "sphere":
            return { halfSize: [0, 0], radius: shape.radius };
        case "convex-hull": {
            const points = shape.points ?? [];
            const xs = points.filter((_, index) => index % 3 === 0);
            const zs = points.filter((_, index) => index % 3 === 2);
            const [left, right] = [Math.min(...xs), Math.max(...xs)];
            const [back, front] = [Math.min(...zs), Math.max(...zs)];
            return {
                halfSize: [(right - left) / 2, (front - back) / 2],
                radius: 0,
                middle: [(left + right) / 2, (back + front) / 2],
            };
        }
        default:
            return null;
    }
}

/** Every fixed collider's footprint among `entities`. */
function readFootprints(entities: Iterable<Entity>): Footprint[] {
    const middle = new Vector3();
    const turn = new Quaternion();
    const forward = new Vector3();
    const place = new Quaternion();
    return [...entities]
        .filter(
            (entity) =>
                readTrait(entity, BodyTrait)?.bodyType === RigidBodyType.Fixed,
        )
        .flatMap((entity) => {
            const transform = entity.get(TransformTrait);
            if (!transform) return [];
            const { x: px, y: py, z: pz, w: pw } = transform.rotation;
            place.set(px, py, pz, pw);
            return readColliders(entity).flatMap(
                ({ shape, offset: [x, y, z], rotation: [rx, ry, rz, rw] }) => {
                    const size = measureShape(shape);
                    if (!size) return [];
                    const [shapeX, shapeZ] = size.middle ?? [0, 0];
                    turn.set(rx, ry, rz, rw);
                    middle
                        .set(shapeX, 0, shapeZ)
                        .applyQuaternion(turn)
                        .add(forward.set(x, y, z))
                        .applyQuaternion(place)
                        .add(transform.position);
                    turn.premultiply(place);
                    forward.set(1, 0, 0).applyQuaternion(turn);
                    return [
                        {
                            at: [middle.x, middle.z] as GroundSpot,
                            yawRadians: Math.atan2(-forward.z, forward.x),
                            halfSize: size.halfSize,
                            radius: size.radius,
                            kind: shape.type,
                        },
                    ];
                },
            );
        });
}

/** How far `spot` stands from `footprint`'s edge, 0 inside it. */
function measureToFootprint(
    [x, z]: GroundSpot,
    { at, yawRadians, halfSize, radius }: Footprint,
) {
    const dx = x - at[0];
    const dz = z - at[1];
    const cos = Math.cos(yawRadians);
    const sin = Math.sin(yawRadians);
    const across = Math.abs(dx * cos - dz * sin) - halfSize[0];
    const along = Math.abs(dx * sin + dz * cos) - halfSize[1];
    return Math.max(
        0,
        Math.hypot(Math.max(across, 0), Math.max(along, 0)) - radius,
    );
}

const scenes: Partial<Record<SeasonMap, () => React.ReactNode>> = {
    ...mapScenes,
    [townMap]: Town,
};

const maps = (Object.keys(seasonPlans) as SeasonMap[]).filter(
    (map) => map !== FarmMap.MineInside,
);

/** Passes of finishing every staged build: a finished site can stand a
 *  new one, as the craft street stands its shops. */
const buildPasses = 3;

/** Raises every staged build on the map to its last stage, as a player
 *  who has built the map out leaves it. */
async function finishBuilds({ farm }: Pick<Farmyard, "farm">) {
    const authority = requireAuthority(farm.world);
    for (let pass = 0; pass < buildPasses; pass++) {
        const unfinished = farm.world.query(BuildStageTrait).filter((site) => {
            const build = site.get(BuildStageTrait);
            return build && build.stage < build.buildStages;
        });
        if (unfinished.length === 0) return;
        for (const site of unfinished) {
            const build = site.get(BuildStageTrait);
            if (build)
                setTrait(authority, site, BuildStageTrait, {
                    stage: build.buildStages,
                });
        }
        stepSeconds(farm, 0.1);
        await act(async () => undefined);
    }
}

//  A map a page plays alone wears the season as it is held, and the town
//  by its world's clock, which a test world starts on the first of
//  January. So both are set to the season the case names.
/** A world clock in the season and one out of it, by the UTC calendar. */
const seasonClocks = {
    on: Date.UTC(2026, 11, 15) / 1000,
    off: Date.UTC(2026, 6, 1) / 1000,
};

/** The fixtures a map's mount takes: the scene and a world to stamp. */
interface MountFixtures {
    scene: Scene;
    createTestWorld: CreateTestWorld;
}

/** `map`'s scene mounted with its season on or off, held on the page and
 *  on its world's clock alike. */
async function openInSeason(
    { scene, createTestWorld }: MountFixtures,
    map: SeasonMap,
    isOn: boolean,
) {
    const Scene = scenes[map];
    if (!Scene) throw new Error(`no scene for ${map}`);
    holdSeason(isOn);
    const { world } = createTestWorld();
    setUnixSeconds(world, isOn ? seasonClocks.on : seasonClocks.off);
    return scene(Scene, world, { name: map });
}

const formatSpot = (spot: GroundSpot) =>
    spot.map((each) => each.toFixed(1)).join();

it.for(maps)(
    "stands every season piece on %s clear of the solid things",
    async (map, { scene, createTestWorld }) => {
        const plan = seasonPlans[map];
        if (!plan) throw new Error(`no plan for ${map}`);
        const farm = await openInSeason({ scene, createTestWorld }, map, false);
        const unbuilt = readFootprints(farm.world.query(TransformTrait));
        await finishBuilds({ farm });
        const footprints = [
            ...unbuilt,
            ...readFootprints(farm.world.query(TransformTrait)),
        ];
        expect(unbuilt.length).toBeGreaterThan(0);
        const pieces = [...plan.pieces, ...scatterSeasonPines(map)];
        const crowded = pieces.flatMap(({ piece, at }) =>
            footprints
                .filter(
                    (footprint) =>
                        measureToFootprint(at, footprint) < pieceClearance,
                )
                .map(
                    (footprint) =>
                        `${piece} at ${formatSpot(at)} by ${footprint.kind} at ${formatSpot(footprint.at)}`,
                ),
        );
        expect(crowded).toEqual([]);
        await farm.unmount();
    },
);

//  A character walks round each of the season's pieces, a pine or a heap
//  of presents as much as the square's tree, so none is walked through.
it.for(maps)(
    "stands a solid body under every season piece on %s",
    async (map, { scene, createTestWorld }) => {
        const plan = seasonPlans[map];
        if (!plan) throw new Error(`no plan for ${map}`);
        const farm = await openInSeason({ scene, createTestWorld }, map, true);
        const footprints = readFootprints(farm.world.query(TransformTrait));
        const pieces = [...plan.pieces, ...scatterSeasonPines(map)];
        const hollow = pieces
            .filter(({ at }) =>
                footprints.every(
                    (footprint) => measureToFootprint(at, footprint) > 0,
                ),
            )
            .map(({ piece, at }) => `${piece} at ${formatSpot(at)}`);
        expect(hollow).toEqual([]);
        await farm.unmount();
    },
);
