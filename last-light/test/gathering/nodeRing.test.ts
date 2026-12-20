// @vitest-environment node
import { expect } from "vitest";
import {
    box,
    ColliderTrait,
    createQuery,
    definePrefab,
    InteractTrait,
    readEach,
    readTrait,
    requireAuthority,
    spawn,
    teleport,
    TransformTrait,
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
import { NodeKind } from "../../src/gathering/kinds";
import {
    farDestroyRadius,
    farSpawnRadius,
    forgetNodeRings,
    nearSpawnRadius,
    promptRadius,
    renewNodesAtDawn,
} from "../../src/gathering/nodeEntities";
import {
    findStandingNode,
    GatherNodeTrait,
    writeNodeState,
} from "../../src/gathering/nodes";
import { GatherSitesTrait } from "../../src/gathering/scatter";

//  The node pass beside itself: one world keeps each player's ring of
//  sites from pass to pass, the other forgets it before every step, so
//  each of its passes sweeps the scatter's cells as the full walk does.
//  Both take the same moves, fells and dawns, and stand the same nodes,
//  prompts and solids on every tick, and at the end each radius stands
//  what it names. `ringSites.test.ts` checks the ring's sets against the
//  sweep on its own.

const { plugins } = game;

/** Trees and rocks every 9 m over a square 270 m across, the rocks
 *  standing solids to the far radius. */
const sites = Array.from({ length: 31 * 31 }, (_, index) => ({
    id: `site ${index}`,
    kind: index % 3 === 0 ? NodeKind.OreOutcrop : NodeKind.MarkedTree,
    x: -135 + (index % 31) * 9,
    z: -135 + Math.floor(index / 31) * 9,
}));

const floor = definePrefab("nodeRingFloor", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

const nodes = createQuery(GatherNodeTrait);

/** Ticks the two worlds step side by side: two dawns' worth. */
const ticks = 330;

/** A world with the sites and three players. */
function makeValley(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins });
    spawn(requireAuthority(made.world), floor, { position: [0, -0.5, 0] });
    made.world.add(GatherSitesTrait({ sites }));
    const characters = ["Ada", "Bo", "Cy"].map((name, index) => {
        const character = spawnBareCharacter(made.world, {
            position: { x: -60 + index * 40, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addPlayer(made.world, { name, controlled: character });
        return character;
    });
    return { ...made, characters };
}

/** Each standing node, with whether it holds a prompt and how its solid
 *  stands, in site order. */
function readStanding(world: World) {
    const standing: string[] = [];
    readEach(world, nodes, ([node], entity) => {
        const collider = readTrait(entity, ColliderTrait)?.colliders[0];
        standing.push(
            `${node.siteId} prompt ${entity.has(InteractTrait)} solid ${
                collider ? (collider.trigger ? "trigger" : "solid") : "none"
            }`,
        );
    });
    return standing.sort();
}

/** Where each player stands on `tick`: one walking a circle, one
 *  sprinting across, one standing and jumping 60 m now and then. */
function readPath(tick: number) {
    const turn = tick * 0.004;
    const jumps = Math.floor(tick / 37);
    return [
        { x: -60 + 40 * Math.cos(turn), z: 40 * Math.sin(turn) },
        { x: -20 + ((tick * 0.4) % 160) - 80, z: 10 },
        { x: 20 + (jumps % 2) * 60, z: -30 + (jumps % 3) * 20 },
    ];
}

it("stands each tick the nodes, prompts and solids a sweep of the cells on every pass stands, while players walk, sprint and jump and nodes are felled and grow back", ({
    createTestWorld,
}) => {
    const kept = makeValley(createTestWorld);
    const swept = makeValley(createTestWorld);
    const valleys = [kept, swept];
    const differ: string[] = [];
    const felled: string[] = [];
    let compared = 0;
    let fells = 0;
    for (let tick = 0; tick < ticks; tick++) {
        const path = readPath(tick);
        for (const { world, characters } of valleys)
            characters.forEach((character: Entity, index) =>
                teleport(requireAuthority(world), character, {
                    position: { x: path[index].x, y: 0, z: path[index].z },
                }),
            );
        //  A tree or rock by the walker felled every 17 ticks, and a dawn
        //  that grows them back every 150.
        if (tick % 17 === 11) {
            const near = sites.find(
                ({ id, x, z }) =>
                    !felled.includes(id) &&
                    Math.hypot(x - path[0].x, z - path[0].z) < 9 &&
                    findStandingNode(kept.world, id),
            );
            if (near) {
                felled.push(near.id);
                fells++;
                for (const { world } of valleys) {
                    const node = findStandingNode(world, near.id);
                    if (!node) differ.push(`tick ${tick}: ${near.id} absent`);
                    else
                        writeNodeState(requireAuthority(world), world, node, {
                            health: 0,
                            dawnsLeft: 1,
                        });
                }
            }
        }
        if (tick % 150 === 149) {
            felled.length = 0;
            for (const made of valleys)
                for (const isDawn of [false, true])
                    runAuthoritativeSystemForTest(made, (authority) =>
                        renewNodesAtDawn(authority, isDawn),
                    );
        }
        forgetNodeRings(swept.world);
        kept.step(1);
        swept.step(1);
        const standing = readStanding(kept.world);
        if (standing.join("\n") !== readStanding(swept.world).join("\n"))
            differ.push(`tick ${tick}`);
        compared += standing.length;
    }
    expect(differ).toEqual([]);
    expect(fells).toBeGreaterThan(10);
    //  Each tick compared nodes.
    expect(compared).toBeGreaterThan(ticks * 20);
    //  Moved clear of where the last dawn read them, then still past two
    //  passes, each radius stands what it names, read from the sites alone.
    kept.characters.forEach((character: Entity, index) =>
        teleport(requireAuthority(kept.world), character, {
            position: { x: -50 + index * 33, y: 0, z: 47 },
        }),
    );
    kept.step(20);
    const at = kept.characters.map((character: Entity) => {
        const position = character.get(TransformTrait)?.position;
        if (!position) throw new Error("A player's character stands nowhere.");
        return position;
    });
    const isWithin = (site: { x: number; z: number }, radius: number) =>
        at.some(
            ({ x, z }) => (site.x - x) ** 2 + (site.z - z) ** 2 <= radius ** 2,
        );
    const wrong: string[] = [];
    let prompts = 0;
    for (const site of sites) {
        const node = findStandingNode(kept.world, site.id);
        const record = node?.get(GatherNodeTrait);
        const isRock = site.kind === NodeKind.OreOutcrop;
        if (!node && isWithin(site, isRock ? farSpawnRadius : nearSpawnRadius))
            wrong.push(`${site.id} stands no node`);
        if (node && isRock && !isWithin(site, farDestroyRadius))
            wrong.push(`${site.id} stands past the far radius`);
        const wantsPrompt =
            record !== undefined &&
            record.health > 0 &&
            isWithin(site, promptRadius);
        if (node && node.has(InteractTrait) !== wantsPrompt)
            wrong.push(`${site.id} prompt ${node.has(InteractTrait)}`);
        if (wantsPrompt) prompts++;
    }
    expect(wrong).toEqual([]);
    expect(prompts).toBeGreaterThan(3);
});
