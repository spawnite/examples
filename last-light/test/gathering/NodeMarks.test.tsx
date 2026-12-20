// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useState } from "react";
import { beforeAll, expect, vi } from "vitest";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
import {
    GatherTrees,
    placeGatherTree,
    type FelledState,
    type GatherTree,
} from "../../src/gathering/GatherTrees";
import { readSiteId } from "../../src/gathering/bands";
import { NodeKind } from "../../src/gathering/resources";
import { standCanopy } from "../../src/forest/treeLevels";

//  A walk draws no marked tree's batch again: an instanced batch's render
//  cost 1.2 to 1.8 ms in the walk's slowest frames. The rocks'
//  batches are `MineralRocks.test.tsx`'s.

//  Each model's renders, by the batch an InstancedModel draws.
const renders = vi.hoisted(() => new Map<string, number>());
//  Each model's last props, by the batch an InstancedModel draws.
const drawn = vi.hoisted(
    () =>
        new Map<
            string,
            { instances: readonly unknown[]; cullDistance?: number }
        >(),
);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InstancedModel: (props: {
        model: string;
        instances: readonly unknown[];
        cullDistance?: number;
    }) => {
        renders.set(props.model, (renders.get(props.model) ?? 0) + 1);
        drawn.set(props.model, props);
        return null;
    },
}));

const it = test;

//  A struck tree's stand-in draws under `ShadowsOnly`, which reads the
//  renderer's node parts.
beforeAll(() => readyRendererForTest());

it("draws no marked tree's batch again as the gathering renders for a walk", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const trees: GatherTree[] = [];
    const states = new Map();
    //  The gathering renders on each change of the nodes in sight, with
    //  the same trees and states.
    let walk: () => void = () => undefined;
    function Gathering() {
        const [steps, setSteps] = useState(0);
        walk = () => setSteps(steps + 1);
        return <GatherTrees trees={trees} states={states} />;
    }
    const page = await create(
        <WorldProvider world={world}>
            <Gathering />
        </WorldProvider>,
    );
    const before = new Map(renders);
    await act(async () => walk());

    expect(new Map(renders)).toEqual(before);
    await act(async () => page.unmount());
});

it("draws each standing marked tree's blaze from the tree and no felled one's", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    //  Three marked trees 400 m apart: whole, under the hatchet and felled.
    const trees = [0, 400, 800].map((x) =>
        placeGatherTree(
            {
                id: readSiteId(NodeKind.MarkedTree, x, 0),
                kind: NodeKind.MarkedTree,
                x,
                z: 0,
                y: 0,
                reach: 2,
                tree: { height: 18, age: 0.8, pick: 0.3 },
            },
            () => 0,
        ),
    ) as GatherTree[];
    const states = new Map<string, FelledState>([
        [trees[1].id, { entity: null, health: 2 }],
        [trees[2].id, { entity: null, health: 0 }],
    ]);
    const page = await create(
        <WorldProvider world={world}>
            <GatherTrees trees={trees} states={states} />
        </WorldProvider>,
    );
    const blazes = drawn.get("mark-blaze");
    //  Drawn from the trees themselves, not from the nodes near a player,
    //  so no blaze appears as a player walks up to its tree.
    expect(blazes?.instances).toEqual([...trees[0].blazes, ...trees[1].blazes]);
    //  Until the stand's trunks turn to cards.
    expect(blazes?.cullDistance).toBeGreaterThanOrEqual(standCanopy);
    await act(async () => page.unmount());
});
