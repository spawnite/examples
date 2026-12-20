// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useState } from "react";
import { expect, vi } from "vitest";
import {
    addOrSetTrait,
    requireAuthority,
    WorldProvider,
} from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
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
import { readSiteId } from "../../src/gathering/bands";
import { NodeKind } from "../../src/gathering/kinds";
import {
    MineralRocks,
    rubbleReach,
    type RockSite,
} from "../../src/gathering/MineralRocks";
import { poseMineralRock } from "../../src/gathering/rockPoses";
import { NodeStatesTrait, settleNodeStates } from "../../src/gathering/nodes";
import { pieceReach } from "../../src/landmarks/yardReach";

//  The ore and sulfur rocks draw from the load, each in the stage its
//  node's health or the ledger of spent rocks shows, and a walk draws no
//  batch again: an instanced batch's render cost 1.2 to 1.8 ms in the
//  walk's slowest frames, and a batch drawn again redraws the
//  sun's whole cached shadow.

/** What an InstancedModel was last handed, by its batch's model. */
interface Drawn {
    model: string;
    instances: readonly { scale?: readonly number[]; position: number[] }[];
    cullDistance?: number;
    decoration?: boolean;
    conceals?: boolean;
    cue?: boolean;
}
const drawn = vi.hoisted(() => new Map<string, Drawn>());
const renders = vi.hoisted(() => new Map<string, number>());
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InstancedModel: (props: Drawn) => {
        renders.set(props.model, (renders.get(props.model) ?? 0) + 1);
        drawn.set(props.model, props);
        return null;
    },
}));

const it = test;

const flat = { readHeightAt: () => 0 };

/** Two ore rocks and a sulfur rock, 400 m apart, as the scatter poses
 *  them. */
const rocks: RockSite[] = [
    [NodeKind.OreOutcrop, 0],
    [NodeKind.OreOutcrop, 400],
    [NodeKind.SulfurVein, 800],
].map(([kind, x]) => ({
    id: readSiteId(kind as NodeKind, x as number, 0),
    rock: poseMineralRock(
        flat,
        kind as NodeKind.OreOutcrop | NodeKind.SulfurVein,
        x as number,
        0,
        0.3,
    ),
}));
const noHealths = new Map<string, number>();

/** The copies a batch draws: a whole or broken rock's, or the rubble's. */
const copies = (model: string) => drawn.get(model)?.instances ?? [];

it("draws every rock whole from the load, however far, to the reach of what hides a crouching player, and its rubble shorter", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const page = await create(
        <WorldProvider world={world}>
            <MineralRocks sites={rocks} healths={noHealths} />
        </WorldProvider>,
    );
    expect(copies(oreRockModel)).toHaveLength(2);
    expect(copies(sulfurRockModel)).toHaveLength(1);
    for (const model of [oreRockModel, sulfurRockModel]) {
        const batch = drawn.get(model);
        expect(batch?.cullDistance).toBe(pieceReach);
        expect(batch).toMatchObject({ conceals: true, cue: true });
    }
    const rubble = drawn.get(rockRubbleModel);
    expect(rubble?.cullDistance).toBe(rubbleReach);
    expect(rubble?.decoration).toBe(true);
    await act(async () => page.unmount());
});

it("draws each rock in the stage its node's health shows: whole, broken, its last piece and its rubble", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    let strike: (healths: ReadonlyMap<string, number>) => void = () =>
        undefined;
    function Mining() {
        const [healths, setHealths] =
            useState<ReadonlyMap<string, number>>(noHealths);
        strike = setHealths;
        return <MineralRocks sites={rocks} healths={healths} />;
    }
    const page = await create(
        <WorldProvider world={world}>
            <Mining />
        </WorldProvider>,
    );
    const [ore, second, sulfur] = rocks;
    const scales = (model: string) => copies(model).map(({ scale }) => scale);
    await act(async () =>
        strike(
            new Map([
                [ore.id, 12],
                [second.id, 6],
                [sulfur.id, 0],
            ]),
        ),
    );
    expect(copies(oreRockModel)).toHaveLength(0);
    expect(scales(oreRockBrokenModel)).toEqual([
        minedStates[MinedState.Half].scale,
        minedStates[MinedState.Last].scale,
    ]);
    expect(copies(sulfurRockModel)).toHaveLength(0);
    //  The spent one leaves no piece of its own rock, so nothing with a
    //  vein or a struck face stands where no hit is left.
    expect(copies(sulfurRockBrokenModel)).toHaveLength(0);
    expect(copies(rockRubbleModel)).toHaveLength(1);
    await act(async () => strike(new Map([[ore.id, 0]])));
    expect(copies(oreRockBrokenModel)).toHaveLength(0);
    expect(copies(rockRubbleModel)).toHaveLength(1);
    await act(async () => page.unmount());
});

it("draws again only the batches a strike moves a rock between, and none for a walk", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    let set: (healths: ReadonlyMap<string, number>) => void = () => undefined;
    function Walk() {
        const [healths, setHealths] =
            useState<ReadonlyMap<string, number>>(noHealths);
        set = setHealths;
        return <MineralRocks sites={rocks} healths={healths} />;
    }
    const page = await create(
        <WorldProvider world={world}>
            <Walk />
        </WorldProvider>,
    );
    //  A walk brings a whole rock's node in: the same rocks, none struck.
    const before = new Map(renders);
    await act(async () => set(new Map([[rocks[0].id, 24]])));
    expect(new Map(renders)).toEqual(before);
    await act(async () => set(new Map([[rocks[0].id, 12]])));
    const again = [...renders]
        .filter(([key, count]) => count !== before.get(key))
        .map(([key]) => key)
        .sort();
    expect(again).toEqual([oreRockModel, oreRockBrokenModel].sort());
    await act(async () => page.unmount());
});

it("draws a rock as rubble while the ledger of spent rocks lists its site, and whole once it leaves", async ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld();
    const authority = requireAuthority(world);
    /** The world's states as the room writes them, `sites` spent, and the
     *  ledgers settled on them, then a step. */
    const spend = (sites: RockSite[], key: string) => {
        addOrSetTrait(authority, world, NodeStatesTrait, {
            checkedKey: "",
            nodes: new Map(
                sites.map(({ id }) => [
                    id,
                    {
                        kind: id.startsWith(NodeKind.SulfurVein)
                            ? NodeKind.SulfurVein
                            : NodeKind.OreOutcrop,
                        health: 0,
                        dawnsLeft: 1,
                    },
                ]),
            ),
        });
        settleNodeStates(authority, world, key, (id) =>
            id.startsWith(NodeKind.SulfurVein)
                ? NodeKind.SulfurVein
                : NodeKind.OreOutcrop,
        );
        step();
    };
    spend([rocks[1], rocks[2]], "spent");
    const page = await create(
        <WorldProvider world={world}>
            <MineralRocks sites={rocks} healths={noHealths} />
        </WorldProvider>,
    );
    //  The spent ore rock 400 m off and the sulfur rock 800 m off, rubble;
    //  the first ore rock whole.
    expect(copies(rockRubbleModel)).toHaveLength(2);
    expect(copies(oreRockModel)).toHaveLength(1);
    await act(async () => spend([], "renewed"));
    expect(copies(rockRubbleModel)).toHaveLength(0);
    expect(copies(oreRockModel)).toHaveLength(2);
    expect(copies(sulfurRockModel)).toHaveLength(1);
    await act(async () => page.unmount());
});

it("hands a rock the same copy while its stage stands, so a list that changes compares its other rocks by identity", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    let set: (healths: ReadonlyMap<string, number>) => void = () => undefined;
    function Strike() {
        const [healths, setHealths] =
            useState<ReadonlyMap<string, number>>(noHealths);
        set = setHealths;
        return <MineralRocks sites={rocks} healths={healths} />;
    }
    const page = await create(
        <WorldProvider world={world}>
            <Strike />
        </WorldProvider>,
    );
    const [first] = copies(oreRockModel);
    //  A strike breaks the second ore rock: the whole list loses it, and
    //  the first rock keeps its copy.
    await act(async () => set(new Map([[rocks[1].id, 12]])));
    expect(copies(oreRockModel)).toHaveLength(1);
    expect(copies(oreRockModel)[0]).toBe(first);
    await act(async () => page.unmount());
});
