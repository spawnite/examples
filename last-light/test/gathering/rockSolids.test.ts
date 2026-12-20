// @vitest-environment node
import { expect, vi } from "vitest";
import {
    addTrait,
    box,
    capsule,
    ColliderTrait,
    InteractTrait,
    overlapShape,
    readCharacterCapsule,
    SurfaceType,
    createGroundSurface,
    definePrefab,
    destroy,
    GroundTrait,
    readTrait,
    requireAuthority,
    setCollider,
    spawn,
    teleport,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { GatherRefusal } from "../../src/gathering/gather";
import { nodeHealth, NodeKind } from "../../src/gathering/kinds";
import {
    farSpawnRadius,
    findOrSpawnNode,
    renewNodesAtDawn,
} from "../../src/gathering/nodeEntities";
import {
    isCapsuleNearHull,
    readColliderHull,
    readRockColliderPoints,
    readRockPose,
} from "../../src/gathering/rockPoses";
import * as rockPoses from "../../src/gathering/rockPoses";
import { isRockOccupied } from "../../src/gathering/rockSolids";
import { findStandingNode, writeNodeState } from "../../src/gathering/nodes";
import { weaponData, weaponIds } from "../../src/weapons/arms";
import { spawnTestLantern } from "../group/fixtures";
import {
    findSite,
    GatherSitesTrait,
    readWorldScatter,
} from "../../src/gathering/scatter";

//  A rock's solid on the room stands the stage its health shows, a trigger
//  once spent, and, renewed at a dawn with a character standing inside it,
//  a trigger until the character steps clear, so the renewed rock never
//  closes round a body. `minedRocks.test.tsx` reads the same solid on two
//  joined pages.

const { plugins } = game;

const rockSite = {
    id: "solid-rock",
    kind: NodeKind.OreOutcrop,
    x: 0,
    z: 0,
};

/** The engine's default ground, flat, and its height at the rock. */
const surface = createGroundSurface();
const groundY = surface.readHeightAt(rockSite);

/** A floor the character stands on and the physics' scene stands with. */
const floor = definePrefab("rockSolidsFloor", {
    collider: { shape: box({ size: [60, 1, 60] }) },
});

/** A world with the rock by hand on the floor, and Ada standing `x`
 *  metres east of its axis. */
function makeRock(createTestWorld: CreateTestWorld, x: number) {
    const made = createTestWorld({ plugins });
    const writer = requireAuthority(made.world);
    const ground = spawn(writer, floor, { position: [0, groundY - 0.5, 0] });
    addTrait(writer, ground, GroundTrait, { surface });
    made.world.add(GatherSitesTrait({ sites: [rockSite] }));
    const character = spawnBareCharacter(made.world, {
        position: { x, y: groundY, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, { name: "Ada", controlled: character });
    made.step(2);
    return { ...made, character, surface };
}

/** Steps past a node pass, which hands out and takes back the prompts. */
const passSteps = 40;

/** Ada's feet `x` metres east of the rock's axis. */
const at = (x: number) => ({ position: { x, y: groundY, z: 0 } });

/** The rock's node's one collider: its corners and whether it is a
 *  trigger. */
function readSolid(node: Entity) {
    const held = readTrait(node, ColliderTrait)?.colliders[0];
    if (!held || held.shape.type !== "convex-hull" || !held.shape.points)
        throw new Error("The rock's node stands no hull.");
    return { points: [...held.shape.points], trigger: held.trigger };
}

/** Whether Ada's capsule, her feet `x`, `z` from the rock's axis, meets
 *  the rock's solid with `health` left. */
function isMet(
    world: World,
    character: Entity,
    health: number,
    x: number,
    z: number,
) {
    const hull = readColliderHull(expectedPoints(world, health));
    const { radius, height } = readCharacterCapsule(character);
    return isCapsuleNearHull(
        hull,
        { x, y: radius, z },
        { x, y: height - radius, z },
        radius,
    );
}

/** The farthest from the rock's axis along `bearing` radians, to a
 *  millimetre, that Ada's capsule still meets its solid with `health`
 *  left: where the solid only grazes her. The places her capsule meets a
 *  convex solid are convex round the axis, so a halving finds it. */
function findGrazing(
    world: World,
    character: Entity,
    health: number,
    bearing: number,
) {
    const place = (away: number) => ({
        x: Math.cos(bearing) * away,
        z: Math.sin(bearing) * away,
        away,
    });
    let met = 0;
    let clear = 3;
    while (clear - met > 0.001) {
        const middle = (met + clear) / 2;
        const { x, z } = place(middle);
        if (isMet(world, character, health, x, z)) met = middle;
        else clear = middle;
    }
    return place(met);
}

/** Whether the physics' own overlap reads Ada's capsule, her feet `x`,
 *  `z` from the rock's axis, as touching the rock's node: a read apart
 *  from the one the rock's solid takes, her capsule grown by the 2 cm the
 *  engine reads two bodies as touching within. */
const touching = 0.02;
function isTouchingRock(
    made: Parameters<typeof runAuthoritativeSystemForTest>[0],
    character: Entity,
    node: Entity,
    x: number,
    z: number,
) {
    const { radius, height } = readCharacterCapsule(character);
    return runAuthoritativeSystemForTest(made, (authority) =>
        overlapShape(authority, {
            shape: capsule({
                radius: radius + touching,
                height: height + touching * 2,
            }),
            position: { x, y: groundY + height / 2, z },
            includeTriggers: true,
        }).some((touched) => touched.entity === node),
    );
}

/** The corners of the rock's solid with `health` left, as `world`'s
 *  scatter places it. */
function expectedPoints(world: World, health: number) {
    const scatter = readWorldScatter(world);
    const placed = scatter && findSite(scatter, rockSite.id);
    if (!placed?.rock) throw new Error("The scatter places no rock.");
    return [
        ...readRockColliderPoints(readRockPose(placed.rock, health), placed),
    ];
}

/** The rock's node on `world`, or a throw. */
function requireRock(world: World) {
    const node = findStandingNode(world, rockSite.id);
    if (!node) throw new Error("The room stands no node for the rock.");
    return node;
}

it("stands the solid of each stage the pick takes the rock through, and a trigger once spent", ({
    createTestWorld,
}) => {
    const { world, step } = makeRock(createTestWorld, 3);
    const node = requireRock(world);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, nodeHealth),
        trigger: false,
    });
    for (const health of [18, 12, 6, 0]) {
        writeNodeState(requireAuthority(world), world, node, {
            health,
            dawnsLeft: health === 0 ? 2 : 0,
        });
        step(1);
        expect(readSolid(node)).toEqual({
            points: expectedPoints(world, health),
            trigger: health === 0,
        });
    }
});

/** Ada's rock, its solid as a world image made before the step-up option
 *  restores it: with no `characterStepUp`. */
function makeRestoredRock(createTestWorld: CreateTestWorld) {
    const made = makeRock(createTestWorld, 3);
    const node = requireRock(made.world);
    setCollider(requireAuthority(made.world), node, {
        characterStepUp: true,
    });
    expect(
        readTrait(node, ColliderTrait)?.colliders[0]?.characterStepUp,
    ).toBeUndefined();
    return { ...made, node };
}

for (const place of ["touches its side", "stands on its top"] as const)
    it(`keeps a restored solid solid where a character ${place}, and sets its step-up option`, ({
        createTestWorld,
    }) => {
        const made = makeRestoredRock(createTestWorld);
        const { world, step, character, node } = made;
        const graze = findGrazing(world, character, nodeHealth, 0);
        const top = Math.max(
            ...readSolid(node).points.filter((_, index) => index % 3 === 1),
        );
        teleport(requireAuthority(world), character, {
            position:
                place === "touches its side"
                    ? { x: graze.x, y: groundY, z: graze.z }
                    : { x: 0, y: groundY + top, z: 0 },
        });
        //  A home's land changing reads every rock again, as a restored
        //  world's first settle does.
        const lantern = spawnTestLantern(world, { position: [6, groundY, 0] });
        step(passSteps);
        expect(readTrait(node, ColliderTrait)?.colliders[0]).toMatchObject({
            characterStepUp: false,
            trigger: false,
        });
        destroy(requireAuthority(world), lantern);
    });

it("sets a restored solid to one no walk steps up onto at the rock's next stage", ({
    createTestWorld,
}) => {
    const { world, step, node } = makeRestoredRock(createTestWorld);
    writeNodeState(requireAuthority(world), world, node, {
        health: 18,
        dawnsLeft: 0,
    });
    step(1);
    expect(readTrait(node, ColliderTrait)?.colliders[0]).toMatchObject({
        characterStepUp: false,
        trigger: false,
    });
});

it("sets a restored solid to one no walk steps up onto at the stage it stands at, on the settle that reads every rock", ({
    createTestWorld,
}) => {
    const { world, step, node } = makeRestoredRock(createTestWorld);
    //  A home's land changing reads every rock again, as a restored
    //  world's first settle does.
    const lantern = spawnTestLantern(world, { position: [6, groundY, 0] });
    step(passSteps);
    expect(readTrait(node, ColliderTrait)?.colliders[0]).toMatchObject({
        characterStepUp: false,
        trigger: false,
    });
    destroy(requireAuthority(world), lantern);
});

it("renews the rock's solid only once the character standing in it steps clear", ({
    createTestWorld,
}) => {
    const { world, step, character } = makeRock(createTestWorld, 3);
    const node = requireRock(world);
    writeNodeState(requireAuthority(world), world, node, {
        health: 0,
        dawnsLeft: 2,
    });
    step(1);
    //  She stands on the rubble, where the whole rock stood.
    teleport(requireAuthority(world), character, at(0.2));
    step(2);
    //  The dawn renews it while she stands there.
    writeNodeState(requireAuthority(world), world, node, {
        health: nodeHealth,
        dawnsLeft: 0,
    });
    step(3);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, nodeHealth),
        trigger: true,
    });
    //  She steps clear, and the solid stands the step after.
    teleport(requireAuthority(world), character, at(3));
    step(2);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, nodeHealth),
        trigger: false,
    });
});

it("spawns a renewed rock's node a trigger while a character stands inside it", ({
    createTestWorld,
}) => {
    const { world, step, character } = makeRock(createTestWorld, 0.2);
    expect(readSolid(requireRock(world)).trigger).toBe(true);
    teleport(requireAuthority(world), character, at(3));
    step(2);
    expect(readSolid(requireRock(world)).trigger).toBe(false);
});

it("skips the occupancy hull when every character is more than 3 m away", ({
    createTestWorld,
}) => {
    const readHull = vi.spyOn(rockPoses, "readColliderHull");
    try {
        const { world, character } = makeRock(createTestWorld, 4);
        expect(readSolid(requireRock(world)).trigger).toBe(false);
        expect(readHull).not.toHaveBeenCalled();

        const scatter = readWorldScatter(world);
        const site = scatter && findSite(scatter, rockSite.id);
        if (!site?.rock) throw new Error("The scatter places no rock.");
        expect(isRockOccupied(world, site, nodeHealth)).toBe(false);
        expect(readHull).not.toHaveBeenCalled();

        teleport(requireAuthority(world), character, at(0.2));
        expect(isRockOccupied(world, site, nodeHealth)).toBe(true);
        expect(readHull).toHaveBeenCalledTimes(1);
    } finally {
        readHull.mockRestore();
    }
});

it("renews a rock that grazes a character standing at its edge as a trigger until she steps clear", ({
    createTestWorld,
}) => {
    const made = makeRock(createTestWorld, 3);
    const { world, step, character } = made;
    const node = requireRock(world);
    //  Only her capsule's flank meets the whole rock's widest part, as
    //  the physics reads it too.
    const graze = findGrazing(world, character, nodeHealth, 0);
    expect(isTouchingRock(made, character, node, graze.x, graze.z)).toBe(true);
    expect(isTouchingRock(made, character, node, graze.away + 0.03, 0)).toBe(
        false,
    );
    writeNodeState(requireAuthority(world), world, node, {
        health: 0,
        dawnsLeft: 2,
    });
    step(1);
    teleport(requireAuthority(world), character, {
        position: { x: graze.x, y: groundY, z: graze.z },
    });
    step(2);
    writeNodeState(requireAuthority(world), world, node, {
        health: nodeHealth,
        dawnsLeft: 0,
    });
    step(2);
    expect(readSolid(node).trigger).toBe(true);
    teleport(requireAuthority(world), character, at(graze.away + 0.4));
    step(2);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, nodeHealth),
        trigger: false,
    });
});

it("renews a rock solid beside a character a few centimetres clear of its corner", ({
    createTestWorld,
}) => {
    const made = makeRock(createTestWorld, 3);
    const { world, step, character } = made;
    const node = requireRock(world);
    //  About 4 cm off the whole rock's corner, where each face's plane
    //  alone would still hold her within reach.
    const clear = { x: 0.4352, z: -0.9775 };
    expect(isTouchingRock(made, character, node, clear.x, clear.z)).toBe(false);
    writeNodeState(requireAuthority(world), world, node, {
        health: 0,
        dawnsLeft: 2,
    });
    step(1);
    teleport(requireAuthority(world), character, {
        position: { x: clear.x, y: groundY, z: clear.z },
    });
    step(2);
    writeNodeState(requireAuthority(world), world, node, {
        health: nodeHealth,
        dawnsLeft: 0,
    });
    step(1);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, nodeHealth),
        trigger: false,
    });
});

it("holds a stage that reaches past the one before as a trigger while it meets a character", ({
    createTestWorld,
}) => {
    const { world, step, character } = makeRock(createTestWorld, 3);
    const node = requireRock(world);
    //  A place round the rock the half-mined block reaches and the whole
    //  rock does not, as its broken face stands out past the whole one.
    let place: { x: number; z: number } | undefined;
    for (let degrees = 0; degrees < 360 && !place; degrees += 5) {
        const bearing = (degrees * Math.PI) / 180;
        const graze = findGrazing(world, character, 12, bearing);
        if (!isMet(world, character, 18, graze.x, graze.z)) place = graze;
    }
    if (!place)
        throw new Error("The half block reaches past the whole nowhere.");
    writeNodeState(requireAuthority(world), world, node, {
        health: 18,
        dawnsLeft: 0,
    });
    teleport(requireAuthority(world), character, {
        position: { x: place.x, y: groundY, z: place.z },
    });
    step(2);
    expect(readSolid(node).trigger).toBe(false);
    writeNodeState(requireAuthority(world), world, node, {
        health: 12,
        dawnsLeft: 0,
    });
    step(1);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, 12),
        trigger: true,
    });
    teleport(requireAuthority(world), character, at(3));
    step(2);
    expect(readSolid(node).trigger).toBe(false);
});

it("keeps a rock on a home's land whole and solid as cover, with no pick, until the home packs", ({
    createTestWorld,
}) => {
    const made = makeRock(createTestWorld, 3);
    const { world, step, character } = made;
    writeNodeState(requireAuthority(world), world, requireRock(world), {
        health: 0,
        dawnsLeft: 2,
    });
    step(1);
    const lantern = spawnTestLantern(world, { position: [6, groundY, 0] });
    step(passSteps);
    const node = requireRock(world);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, nodeHealth),
        trigger: false,
    });
    expect(readTrait(node, ColliderTrait)?.colliders[0]?.surface).toBe(
        SurfaceType.Rock,
    );
    expect(node.has(InteractTrait)).toBe(false);
    expect(
        runAuthoritativeSystemForTest(made, (authority) =>
            findOrSpawnNode(authority, rockSite.id, character),
        ),
    ).toBe(GatherRefusal.NotANode);
    //  The home packs: the rock is the rubble it was, until its dawns.
    destroy(requireAuthority(world), lantern);
    step(passSteps);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, 0),
        trigger: true,
    });
    for (const isDawn of [false, true, false, true])
        runAuthoritativeSystemForTest(made, (authority) =>
            renewNodesAtDawn(authority, isDawn),
        );
    step(1);
    expect(readSolid(node)).toEqual({
        points: expectedPoints(world, nodeHealth),
        trigger: false,
    });
    expect(node.has(InteractTrait)).toBe(true);
});

it("gives a rock the dawn renews its prompt on the dawn's own step", ({
    createTestWorld,
}) => {
    const made = makeRock(createTestWorld, 1.5);
    const { world, step } = made;
    const node = requireRock(world);
    writeNodeState(requireAuthority(world), world, node, {
        health: 0,
        dawnsLeft: 1,
    });
    step(passSteps);
    expect(node.has(InteractTrait)).toBe(false);
    runAuthoritativeSystemForTest(made, (authority) =>
        renewNodesAtDawn(authority, false),
    );
    const isPrompted = runAuthoritativeSystemForTest(made, (authority) => {
        renewNodesAtDawn(authority, true);
        return node.has(InteractTrait);
    });
    expect(isPrompted).toBe(true);
});

it("gives a renewed rock its prompt from where the world's characters stand at the dawn", ({
    createTestWorld,
}) => {
    //  Ada stands 30 m off, past a prompt's reach, when the rock is spent.
    const made = makeRock(createTestWorld, 30);
    const { world, step, character } = made;
    const node = requireRock(world);
    writeNodeState(requireAuthority(world), world, node, {
        health: 0,
        dawnsLeft: 1,
    });
    step(passSteps);
    runAuthoritativeSystemForTest(made, (authority) =>
        renewNodesAtDawn(authority, false),
    );
    //  Another world, with no character in it, passes its nodes.
    const other = createTestWorld({ plugins });
    other.world.add(GatherSitesTrait({ sites: [rockSite] }));
    other.step(passSteps);
    //  She walks up to the rock between two of the world's passes.
    teleport(requireAuthority(world), character, at(1.5));
    const isPrompted = runAuthoritativeSystemForTest(made, (authority) => {
        renewNodesAtDawn(authority, true);
        return node.has(InteractTrait);
    });
    expect(isPrompted).toBe(true);
});

it("pins the solid nodes' spawn radius beside the longest shot", () => {
    //  A shot past the radius can pass a rock no player stood near, and
    //  a change to either reads here.
    const longest = Math.max(
        ...weaponIds.map((id) => weaponData[id].weapon.range ?? 0),
    );
    expect({ longest, farSpawnRadius }).toEqual({
        longest: 60,
        farSpawnRadius: 75,
    });
});
