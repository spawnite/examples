// @vitest-environment node
import { act } from "react";
import { Ray, Vector3 } from "three";
import { expect } from "vitest";
import {
    castCoverRay,
    Landscape,
    requireAuthority,
    stepSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine";
import { addPlayer, spawnBareCharacter, test } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import type { NodeSite } from "../../src/gathering/bands";
import { placeSite } from "../../src/gathering/forestSites";
import {
    findAimedSite,
    GatheringNodes,
} from "../../src/gathering/GatheringNodes";
import { GatherNodeTrait, writeNodeState } from "../../src/gathering/nodes";
import { NodeKind } from "../../src/gathering/resources";

//  The Deep's trunks stand as solids: the line from the follow camera's eye
//  to the character meets one standing between them, so the eye comes in
//  in front of it rather than through it, and a line beside it passes.
//  The camera's sweep and `castCoverRay` read the same cover layers.

const it = test.extend("plugins", () => game.plugins);

/** One trunk of each kind, apart, on open ground near the spawn. */
const trunks: (NodeSite & { radius: number })[] = [
    { id: "test-black", kind: NodeKind.Blackwood, x: 34, z: 30, radius: 0.7 },
    { id: "test-heart", kind: NodeKind.Heartwood, x: 44, z: 30, radius: 0.9 },
];

function DeepEdge() {
    return (
        <Landscape map="forest-edge">
            <GatheringNodes sites={trunks} />
        </Landscape>
    );
}

it(
    "stands each Deep trunk as a solid the camera's line meets behind it and passes beside it",
    { timeout: 120_000 },
    async ({ scene }) => {
        const forest = await scene(DeepEdge);
        //  A player's character beside the trunks, whose nearness makes
        //  each trunk's node stand.
        addPlayer(forest.world, {
            name: "Ada",
            controlled: spawnBareCharacter(forest.world, {
                position: { x: 34, y: 20, z: 24 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
        stepSeconds(forest, 0.5);
        await act(async () => undefined);
        const nodes: Entity[] = [];
        forest.world
            .query(GatherNodeTrait)
            .forEach((entity) => nodes.push(entity));
        for (const trunk of trunks) {
            const node = nodes.find((entity) => {
                const at = entity.get(TransformTrait)?.position;
                return (
                    entity.get(GatherNodeTrait)?.kind === trunk.kind &&
                    at !== undefined &&
                    Math.hypot(at.x - trunk.x, at.z - trunk.z) < 0.01
                );
            });
            expect(node, trunk.id).toBeDefined();
            const foot = node!.get(TransformTrait)!.position;
            //  A level line at a character's chest, from an eye 3 m west
            //  of the trunk to a character 3 m east, `offset` metres north
            //  of the trunk's axis: entering, behind and leaving it.
            const across = (offset: number) =>
                castCoverRay(forest.world, {
                    ray: new Ray(
                        new Vector3(foot.x - 3, foot.y + 1.4, foot.z + offset),
                        new Vector3(1, 0, 0),
                    ),
                    range: 6,
                })?.entity ?? null;
            expect(across(0), trunk.id).toBe(node);
            for (const side of [-1, 1]) {
                expect(across(side * (trunk.radius - 0.04)), trunk.id).toBe(
                    node,
                );
                expect(across(side * (trunk.radius + 0.04)), trunk.id).not.toBe(
                    node,
                );
            }
        }
    },
);

it(
    "takes a felled Deep trunk's solid away, so the camera's line passes where it stood",
    { timeout: 120_000 },
    async ({ scene }) => {
        const forest = await scene(DeepEdge);
        //  A player's character beside the trunks, whose nearness makes
        //  each trunk's node stand.
        addPlayer(forest.world, {
            name: "Ada",
            controlled: spawnBareCharacter(forest.world, {
                position: { x: 34, y: 20, z: 24 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
        stepSeconds(forest, 0.5);
        await act(async () => undefined);
        const black = forest.world.query(GatherNodeTrait).find((entity) => {
            const at = entity.get(TransformTrait)?.position;
            return (
                entity.get(GatherNodeTrait)?.kind === NodeKind.Blackwood &&
                at !== undefined &&
                Math.hypot(at.x - 34, at.z - 30) < 0.01
            );
        });
        if (!black) throw new Error("The blackwood stands nowhere.");
        const foot = black.get(TransformTrait)?.position ?? new Vector3();
        const across = () =>
            castCoverRay(forest.world, {
                ray: new Ray(
                    new Vector3(foot.x - 3, foot.y + 1.4, foot.z),
                    new Vector3(1, 0, 0),
                ),
                range: 6,
            })?.entity ?? null;
        expect(across()).toBe(black);
        writeNodeState(requireAuthority(forest.world), forest.world, black, {
            health: 0,
            dawnsLeft: 2,
        });
        stepSeconds(forest, 0.2);
        await act(async () => undefined);
        stepSeconds(forest, 0.2);
        expect(across()).not.toBe(black);
    },
);

it("aims past a mined rock at the whole rock behind it, and at a whole one in front", () => {
    const front = placeSite(
        { id: "front-ore", kind: NodeKind.OreOutcrop, x: 0, z: 0 },
        () => 0,
    );
    const behind = placeSite(
        { id: "behind-sulfur", kind: NodeKind.SulfurVein, x: 0, z: -3 },
        () => 0,
    );
    //  From an eye 4 m off and 1.6 m up, down past the front rock's top
    //  to the foot of the one behind.
    const eye = new Vector3(0, 1.6, 4);
    const ray = new Ray(eye, new Vector3(0, 0.3, -3).sub(eye).normalize());
    const aimAt = (frontHealth: number) =>
        findAimedSite([behind, front], ray, {
            readHealth: (siteId) => (siteId === front.id ? frontHealth : 12),
        })?.id;
    //  The half block and the last piece stand under the ray.
    expect([24, 18, 12, 6, 0].map(aimAt)).toEqual([
        front.id,
        front.id,
        behind.id,
        behind.id,
        behind.id,
    ]);
});
