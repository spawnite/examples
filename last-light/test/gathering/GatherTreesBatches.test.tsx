// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useState } from "react";
import { expect, vi } from "vitest";
import { MeshStandardMaterial } from "three";
import {
    readWornMaterials,
    WorldProvider,
    type ModelMaterial,
} from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
import {
    GatherTrees,
    placeGatherTree,
    type FelledState,
} from "../../src/gathering/GatherTrees";
import { readSiteId } from "../../src/gathering/bands";
import { NodeKind } from "../../src/gathering/resources";
import { nodeTrunkModels } from "../../src/forest/standTrees";

//  A tree's first stroke and its fall hand every batch whose copies stand
//  as they did the array it had, so the engine compares none of them: on
//  the valley each change sorted every tree and handed every batch a new
//  list.

/** Each batch the last render drew, by its kind and model, and the props
 *  that place it in the sun's shadow: whether it holds its copies in the
 *  static set the cached map draws, and whether it casts. */
const drawn = vi.hoisted(() => new Map<string, readonly Copy[]>());
const shadows = vi.hoisted(
    () =>
        new Map<
            string,
            { isStatic: boolean; casts: boolean; levelsCast: boolean[] }
        >(),
);
/** Each batch's paint: its material, or its first variant. */
const paints = vi.hoisted(() => new Map<string, unknown>());
type Copy = { position: readonly number[] };
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { createContext, createElement, use } = await import("react");
    //  Whether a batch draws under a ShadowsOnly, as its shadow alone.
    const ShadowOnly = createContext(false);
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        ShadowsOnly: ({ children }: { children?: unknown }) =>
            createElement(ShadowOnly, { value: true }, children as never),
        InstancedModel: (props: {
            model: string;
            instances: readonly Copy[];
            material?: unknown;
            variants?: unknown[];
            levels?: { castShadow?: boolean }[];
            castShadow?: boolean;
            collider?: unknown;
            decoration?: boolean;
            static?: boolean;
        }) => {
            const kind = use(ShadowOnly)
                ? props.collider === false
                    ? "struck-snag"
                    : "struck"
                : props.decoration
                  ? "stump"
                  : props.material
                    ? "motion"
                    : props.collider === false
                      ? "other"
                      : "whole";
            drawn.set(`${kind} ${props.model}`, props.instances);
            //  A level's own flag wins over the batch's, as the engine reads it.
            shadows.set(`${kind} ${props.model}`, {
                isStatic: props.static ?? true,
                casts: props.castShadow ?? true,
                levelsCast: (props.levels ?? []).map(
                    (level) => level.castShadow ?? props.castShadow ?? true,
                ),
            });
            paints.set(
                `${kind} ${props.model}`,
                props.material ?? props.variants?.[0],
            );
            return null;
        },
    };
});

const it = test;

//  Marked trees of every height and age along one row, so they stand in
//  several files' batches.
const trees = Array.from({ length: 48 }, (_, at) =>
    placeGatherTree(
        {
            id: readSiteId(NodeKind.MarkedTree, 100 + at * 7, -150),
            kind: NodeKind.MarkedTree,
            x: 100 + at * 7,
            z: -150,
            y: 0,
            reach: 2,
            tree: {
                height: 8 + (at % 12) * 3,
                age: ((at * 7) % 10) / 10,
                pick: ((at * 13) % 17) / 17,
            },
        },
        () => 0,
    ),
).filter((tree) => tree !== null);
const chopped = trees[5];
const at = (copy: Copy) =>
    copy.position[0] === chopped.placement.position[0] &&
    copy.position[2] === chopped.placement.position[2];
const whole = () => [...drawn].filter(([batch]) => batch.startsWith("whole "));

it("keeps every whole batch's array that a tree's first stroke and its fall leave as it was", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    let setStates: ((states: Map<string, FelledState>) => void) | undefined;
    function Gathering() {
        const [states, set] = useState(new Map<string, FelledState>());
        setStates = set;
        return <GatherTrees trees={trees} states={states} />;
    }
    drawn.clear();
    const page = await create(
        <WorldProvider world={world}>
            <Gathering />
        </WorldProvider>,
    );
    const first = new Map(whole());
    const [choppedFile] = [...first].find(([, copies]) => copies.some(at))!;
    expect(first.size).toBeGreaterThan(1);

    drawn.clear();
    await act(async () =>
        setStates?.(new Map([[chopped.id, { entity: null, health: 5 }]])),
    );
    const struck = new Map(whole());
    //  Every batch still draws, the struck tree's own as long as it holds
    //  another tree.
    expect([...struck.keys()].sort()).toEqual(
        [...first.keys()]
            .filter(
                (batch) =>
                    batch !== choppedFile || first.get(batch)!.length > 1,
            )
            .sort(),
    );
    for (const [batch, copies] of struck)
        if (batch !== choppedFile)
            expect(copies, `${batch} kept`).toBe(first.get(batch));
    expect(struck.get(choppedFile) ?? []).toEqual(
        first.get(choppedFile)!.filter((copy) => !at(copy)),
    );
    expect(
        [...drawn]
            .filter(([batch]) => batch.startsWith("struck "))
            .flatMap(([, copies]) => copies),
    ).toEqual([chopped.placement]);

    drawn.clear();
    await act(async () =>
        setStates?.(new Map([[chopped.id, { entity: null, health: 0 }]])),
    );
    expect(
        whole()
            .map(([batch]) => batch)
            .sort(),
    ).toEqual([...struck.keys()].sort());
    for (const [batch, copies] of whole())
        expect(copies, `${batch} kept`).toBe(struck.get(batch));
    expect([...drawn].some(([batch]) => batch.startsWith("struck "))).toBe(
        false,
    );
    const [stump] = drawn.get("stump stump-cut") ?? [];
    expect(stump.position[0]).toBe(chopped.placement.position[0]);
    expect(stump.position[2]).toBe(chopped.placement.position[2]);
    await act(async () => page.unmount());
});

//  The struck tree's copy shakes on each hit and tips over at the fall, so
//  it stands out of the static set: a member that moves drops the sun's
//  cached shadow map, and every receiver reads the coarser far map until
//  the next cached map lands. Its standing shadow stays in the
//  cached map from a still stand-in drawn as shadow alone, since no live
//  cascade draws the moving copy at Last Light's presets.

/** A Deep heartwood node's trunk, which stands no solid of its own. */
const snag = placeGatherTree(
    {
        id: readSiteId(NodeKind.Heartwood, 420, -150),
        kind: NodeKind.Heartwood,
        x: 420,
        z: -150,
        y: 0,
        reach: 2,
    },
    () => 0,
)!;

it("keeps a struck tree's shadow on a still stand-in and draws its moving copy out of the static set", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    drawn.clear();
    shadows.clear();
    const page = await create(
        <WorldProvider world={world}>
            <GatherTrees
                trees={[...trees, snag]}
                states={
                    new Map([
                        [chopped.id, { entity: null, health: 5 }],
                        [snag.id, { entity: null, health: 5 }],
                    ])
                }
            />
        </WorldProvider>,
    );
    const batches = (kind: string) =>
        [...drawn].filter(([batch]) => batch.startsWith(`${kind} `));
    //  Each struck tree stands still where it stood, in the static set, as
    //  its shadow alone: the marked tree with its solid, the snag without.
    for (const [kind, tree] of [
        ["struck", chopped],
        ["struck-snag", snag],
    ] as const) {
        const stood = batches(kind);
        expect(
            stood.flatMap(([, copies]) => copies),
            kind,
        ).toEqual([tree.placement]);
        expect(shadows.get(stood[0][0]), kind).toMatchObject({
            isStatic: true,
            casts: true,
        });
    }
    //  Each moving copy stands out of it, and casts nothing while the tree
    //  stands, so a page with live cascades draws one shadow of it.
    const motion = batches("motion");
    expect(motion).toHaveLength(2);
    for (const [batch] of motion) {
        const shadow = shadows.get(batch);
        expect(shadow, batch).toMatchObject({ isStatic: false, casts: false });
        //  A premium trunk draws one level, so its batch's flag alone says.
        if (nodeTrunkModels.includes(batch.slice("motion ".length)))
            expect(shadow?.levelsCast, batch).toEqual([]);
        else expect(shadow?.levelsCast.length, batch).toBeGreaterThan(0);
        expect(shadow?.levelsCast, batch).not.toContain(true);
    }
    //  The marked tree's stand-in wears its own copy of what its whole
    //  batch wears, so the shadow-only dressing reaches no whole batch.
    const original = new MeshStandardMaterial();
    const [standIn] = batches("struck");
    const file = standIn[0].slice("struck ".length);
    expect(drawn.has(`whole ${file}`), file).toBe(true);
    const wear = (batch: string) =>
        readWornMaterials(paints.get(batch) as ModelMaterial, original);
    expect(wear(standIn[0])).toBe(wear(standIn[0]));
    expect(wear(standIn[0])).not.toBe(wear(`whole ${file}`));
    expect(wear(standIn[0])).not.toBe(original);
    //  The standing trees still cache, an untouched one among them.
    const whole = batches("whole");
    expect(
        whole.some(([, copies]) =>
            copies.some(
                (copy) =>
                    copy.position[0] === trees[0].placement.position[0] &&
                    copy.position[2] === trees[0].placement.position[2],
            ),
        ),
    ).toBe(true);
    for (const [batch] of whole)
        expect(shadows.get(batch)?.isStatic, batch).toBe(true);
    await act(async () => page.unmount());
});

it("does not retain indexes for replaced tree lists in a mounted gathering", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const versions = Array.from({ length: 8 }, (_, version) =>
        trees.map((tree) => ({ ...tree, id: `${version}/${tree.id}` })),
    );
    const states = new Map<string, FelledState>();
    const render = (version: number) => (
        <WorldProvider world={world}>
            <GatherTrees trees={versions[version]} states={states} />
        </WorldProvider>
    );
    const obsolete = new Set<object>(versions.slice(0, -1));
    const caches = new Set<WeakMap<object, { byId: Map<string, unknown> }>>();
    const remember = WeakMap.prototype.set;
    // oxlint-disable-next-line eslint/no-extend-native -- Observe existing caches without retaining their keys in production. Restored below.
    WeakMap.prototype.set = function (key, value) {
        if (obsolete.has(key) && value?.byId instanceof Map) caches.add(this);
        return remember.call(this, key, value);
    };
    let page: Awaited<ReturnType<typeof create>> | undefined;
    try {
        const mounted = await create(render(0));
        page = mounted;
        for (let version = 1; version < versions.length; version++) {
            await act(async () => mounted.update(render(version)));
        }
        let retainedEntries = 0;
        for (const cache of caches)
            for (const trees of obsolete)
                retainedEntries += cache.get(trees)?.byId.size ?? 0;
        expect(retainedEntries).toBe(0);
    } finally {
        // oxlint-disable-next-line eslint/no-extend-native -- Restore the native method after the observation.
        WeakMap.prototype.set = remember;
        if (page) await act(async () => page?.unmount());
    }
});
