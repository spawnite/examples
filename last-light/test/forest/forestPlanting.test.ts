// @vitest-environment node
import { createHash } from "node:crypto";
import { createElement, type ComponentProps } from "react";
import { afterAll, expect, vi } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    castRay,
    GroundTrait,
    type InstancedModel,
    readTrait,
    requireHeightfieldSurface,
    TransformTrait,
} from "@spawnite/engine";
import {
    findCharacter,
    requireAuthority,
    stepSeconds,
    teleport,
} from "@spawnite/engine/core";
import {
    addPlayer,
    setWorldRole,
    test,
    WorldRole,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Valley } from "../../src/scenes/Valley";
//  The page's canopy, which fills the dressing's slot as the page's entry
//  loads it.
import "../../src/app/forestCanopy";
import {
    findForestCanopy,
    installForestCanopy,
    setCanopyClearings,
    writeForestCanopy,
} from "../../src/forest/forestCanopy";
import { plantForest } from "../../src/forest/forestPlanting";
import {
    readBirchCrownRadius,
    readDrawnHeight,
} from "../../src/forest/standTrees";
import { Band, isInsideLine, readBand } from "../../src/gathering/bands";
import { listForestSitesOn } from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/kinds";
import { graniteModels, listValleyGranite } from "../../src/forest/granite";
import { isInLandmarkCut } from "../../src/landmarks/sites";
import {
    type PlantingResult,
    readKeptCanopy,
    unpackPlanting,
} from "../../src/forest/forestTransfer";

//  The valley's rules, hoisted over the imports, before any module reads
//  its map: the config pins the forest edge.
const drawn = vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
    return new Map<string, ComponentProps<typeof InstancedModel>[]>();
});
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        InstancedModel: (props: ComponentProps<typeof InstancedModel>) => {
            if (props.instances.length) {
                const model = String(props.model);
                const batches = drawn.get(model) ?? [];
                batches.push(props);
                drawn.set(model, batches);
            }
            return createElement(engine.InstancedModel, props);
        },
    };
});
afterAll(() => {
    vi.unstubAllEnvs();
});

// Pin the kept trees and granite placements, including rotation and ground height.
// Gathering owns the reachable Deep spruce. The dressing keeps low young growth in Depth 1.
// The camp, working, fort and cache cuts move the shelter layout,
// including the two camps moved to clear the due-west PvP boundary,
// and the heart's open yard at 317 degrees.
// An ore stone stands as the gathering's ore rock, out of the granite. The
// birch's model adds an empty list to the stand's trees, since every tree of
// its groves is one the gathering draws, and the young growth under a grove
// reads the birch's own crown. The young growth draws two fuller
// shapes, the stick-like ones cut.
const keptPlacementDigest = "bec3ed92b766221b";
const farStandDigest = "26620278fad30389";

/** `value` as text with its keys sorted, -0 kept and a rotation tagged,
 *  so two plantings read alike only where every number is the same. */
function writeCanonical(value: unknown, out: string[]) {
    if (typeof value === "number") {
        out.push(Object.is(value, -0) ? "-0" : String(value));
        return;
    }
    if (value instanceof Quaternion) {
        out.push("Q");
        writeCanonical(value.toArray(), out);
        return;
    }
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
        out.push("[");
        for (const item of Array.from(value as ArrayLike<unknown>)) {
            writeCanonical(item, out);
            out.push(",");
        }
        out.push("]");
        return;
    }
    if (value && typeof value === "object") {
        out.push("{");
        for (const key of Object.keys(value).sort()) {
            const field = (value as Record<string, unknown>)[key];
            if (field === undefined) continue;
            out.push(key, ":");
            writeCanonical(field, out);
            out.push(",");
        }
        out.push("}");
        return;
    }
    out.push(JSON.stringify(value));
}

const readDigest = (value: unknown) => {
    const out: string[] = [];
    writeCanonical(value, out);
    return createHash("sha256").update(out.join("")).digest("hex").slice(0, 16);
};

/** The canopy's texels and mirrored crowns as the page's slot shows them. */
const readCanopyDigests = () => {
    const { options } = findForestCanopy()!;
    return {
        texels: readDigest(options.texture.image.data),
        mirrored: readDigest((options as { crowns?: unknown }).crowns),
    };
};

const it = test.extend("plugins", () => game.plugins);

it(
    "draws Valley granite, none at an ore rock, and the textured young growth",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        drawn.clear();
        const { world } = createTestWorld({ plugins: game.plugins });
        setWorldRole(world, WorldRole.Room);
        await scene(Valley, world);

        const youngModels = ["spruce-young-b-v2", "spruce-young-c-v2"];
        expect(
            [...drawn.keys()]
                .filter((model) =>
                    /(?:spruce-young|sapling-spruce)/.test(model),
                )
                .sort(),
        ).toEqual(youngModels.map((name) => `assets/forest/${name}.glb`));
        for (const name of youngModels) {
            const near = `assets/forest/${name}.glb`;
            for (const props of drawn.get(near)!) {
                expect(props.collider).toBe(false);
                expect(props.groundCover).toBe(true);
                expect(
                    props.levels
                        ?.filter(({ model }) => model !== near)
                        .map(({ model, distance }) => ({ model, distance })),
                ).toEqual([
                    { model: `assets/forest/${name}-far.glb`, distance: 25 },
                    {
                        model: `assets/forest/${name}-impostor.glb`,
                        distance: 100,
                    },
                ]);
            }
        }

        const ground = readTrait(world.query(GroundTrait)[0], GroundTrait)!;
        const surface = requireHeightfieldSurface(ground.surface);
        expect(
            drawn.get("assets/forest/log-fallen.glb")?.at(-1)?.levels,
        ).toEqual([
            { model: "assets/forest/log-fallen-far.glb", distance: 25 },
        ]);
        const scenery = drawn
            .get("assets/granite/granite-boulder.glb")!
            .at(-1)!.instances;
        expect(scenery.length).toBeGreaterThan(0);
        //  An ore rock stands where an ore stone was, and no granite.
        const ore = listForestSitesOn(surface).filter(
            ({ kind }) => kind === NodeKind.OreOutcrop,
        );
        expect(ore.length).toBeGreaterThan(0);
        const planting = plantForest(surface).lists;
        expect(scenery).toEqual(listValleyGranite(planting));
        const seats = new Set(
            scenery.map(({ position }) =>
                position
                    .filter((_, axis) => axis !== 1)
                    .map((value) => value.toFixed(2))
                    .join("/"),
            ),
        );
        expect(
            ore.filter(({ x, z }) =>
                seats.has(`${x.toFixed(2)}/${z.toFixed(2)}`),
            ),
        ).toEqual([]);
        for (const model of graniteModels)
            expect(drawn.get(model)?.at(-1)?.instances ?? []).toEqual([]);
    },
);

it(
    "keeps the camp gate track clear of the tip of a fallen log",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        setWorldRole(world, WorldRole.Room);
        const valley = await scene(Valley, world);
        stepSeconds(valley, 0.1);

        // Inside camp-3-7's track, just inboard of a log's former tip.
        const x = -103.13;
        const z = 937.968;
        expect(isInLandmarkCut(x, z)).toBe(true);
        const ground = readTrait(world.query(GroundTrait)[0], GroundTrait);
        if (!ground) throw new Error("Valley has no ground");
        const surface = requireHeightfieldSurface(ground.surface);
        const y = surface.readHeightAt({ x, z });
        const hit = castRay(world, {
            from: new Vector3(x, y + 5, z),
            direction: new Vector3(0, -1, 0),
            maxDistance: 10,
        });
        expect(hit?.distance).toBeCloseTo(5, 1);
    },
);

it(
    "lets a keeper stand where a valley trunk stood",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        setWorldRole(world, WorldRole.Room);
        const valley = await scene(Valley, world);
        stepSeconds(valley, 0.1);

        // The standing trunk's recorded position on the base.
        const x = -79.05870643816888;
        const z = 9.118400897830725;
        const ground = world.query(GroundTrait)[0];
        const surface = requireHeightfieldSurface(
            readTrait(ground, GroundTrait)!.surface,
        );
        const y = surface.readHeightAt({ x, z });
        const hit = castRay(world, {
            from: new Vector3(x, y + 16, z),
            direction: new Vector3(0, -1, 0),
            maxDistance: 20,
        });
        expect(hit?.distance).toBeCloseTo(16, 1);

        const player = addPlayer(world, { name: "Keeper" });
        const keeper = findCharacter(world, player)!;
        teleport(requireAuthority(world), keeper, {
            position: { x, y: y + 0.25, z },
        });
        stepSeconds(valley, 0.5);
        const feet = readTrait(keeper, TransformTrait)!.position;
        expect(feet.x).toBeCloseTo(x, 1);
        expect(feet.z).toBeCloseTo(z, 1);
        expect(feet.y).toBeCloseTo(y, 1);
    },
);

/** The stand's copies `lists` plants inside the line, each of them the
 *  gathering's to draw. */
const countStandInsideLine = (lists: {
    standTrees: Record<string, readonly { position: unknown }[]>;
}) =>
    Object.values(lists.standTrees)
        .flat()
        .filter(({ position }) => {
            const [x, , z] = position as readonly number[];
            return isInsideLine(x, z);
        }).length;

it(
    "keeps the Valley planting identical in the worker and its page fallback",
    { timeout: 600_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(Valley, world);
        const ground = world.query(GroundTrait)[0];
        const surface = requireHeightfieldSurface(
            readTrait(ground, GroundTrait)!.surface,
        );

        //  On the page's own thread, as a room and a fallback plant.
        const direct = plantForest(surface);
        const source = direct.canopy.source!;
        //  The canopy shades and mirrors each grove's birch at the height
        //  it draws, not the spruce's whose place it took.
        const birches = listForestSitesOn(surface).filter(
            (site) => site.tree?.isBirch,
        );
        expect(birches.length).toBeGreaterThan(100);
        for (const site of birches) {
            const crown = source.trees.find(
                ({ x, z }) => x === site.x && z === site.z,
            );
            expect(crown?.height).toBeCloseTo(
                readDrawnHeight({ ...site.tree!, x: site.x, z: site.z }),
                6,
            );
            expect(crown!.height).toBeLessThan(site.tree!.height);
            //  Its crown as wide as the birch draws, which a spruce's of the
            //  same height is not.
            const index = source.trees.indexOf(crown!);
            expect(source.crowns[index].radius).toBeCloseTo(
                readBirchCrownRadius({
                    ...site.tree!,
                    x: site.x,
                    z: site.z,
                }),
                6,
            );
        }
        const deepGrowth = source.trees
            .slice(source.youngFrom)
            .filter(({ x, z }) => readBand(x, z) !== Band.Woods);
        expect(
            deepGrowth.every(
                ({ x, z, height }) =>
                    readBand(x, z) === Band.First && height <= 0.6,
            ),
        ).toBe(true);
        const {
            rightFramePlacement,
            hero,
            lifted,
            pines,
            standTrees,
            granitePlacements,
            growth,
            regenerationPlacements,
        } = direct.lists;
        const keptPlacements = {
            rightFramePlacement,
            hero,
            lifted,
            pines,
            standTrees,
            granitePlacements,
            growth,
            regenerationPlacements,
        };
        expect(readDigest(keptPlacements)).toBe(keptPlacementDigest);
        expect(readDigest(direct.farStands.high)).toBe(farStandDigest);
        expect(readDigest(direct.farStands.low)).toBe(farStandDigest);
        expect(
            source.trees.some(
                ({ x, z }) =>
                    x === -79.05870643816888 && z === 9.118400897830725,
            ),
        ).toBe(false);
        // The longer log stood in 7,581 copies. Keep roughly that density.
        expect(direct.lists.logs.length).toBeGreaterThan(6_500);
        expect(direct.lists.logs.length).toBeLessThan(8_700);
        writeForestCanopy(source);
        const canopyDigests = readCanopyDigests();
        //  No tree of the stand inside the line, which the gathering draws.
        expect(countStandInsideLine(direct.lists)).toBe(0);

        //  Through the worker's own entry, from the ground's map and terrain
        //  through a structured clone, with their answer's buffers transferred.
        const scope = globalThis as unknown as {
            onmessage: ((event: { data: unknown }) => void) | null;
            postMessage?: unknown;
        };
        const posted: { message: unknown; transfer: Transferable[] }[] = [];
        const kept = {
            onmessage: scope.onmessage,
            postMessage: scope.postMessage,
        };
        scope.postMessage = (
            message: unknown,
            options?: StructuredSerializeOptions,
        ) => posted.push({ message, transfer: options?.transfer ?? [] });
        try {
            await import("../../src/forest/forest.worker");
            scope.onmessage?.({
                data: structuredClone({
                    plant: {
                        map: surface.map,
                        terrain: surface.terrain,
                        withCanopy: true,
                    },
                }),
            });
        } finally {
            scope.onmessage = kept.onmessage;
            scope.postMessage = kept.postMessage;
        }
        expect(posted).toHaveLength(1);
        const result = (posted[0].message as { result: PlantingResult }).result;
        const answered = unpackPlanting(
            structuredClone(result, { transfer: posted[0].transfer }),
        );
        //  Every array the worker made moved, found by walking its answer
        //  rather than by the list it handed over: its copies are empty now.
        const arrays: ArrayBufferView[] = [];
        const findArrays = (value: unknown) => {
            if (ArrayBuffer.isView(value)) arrays.push(value);
            else if (value && typeof value === "object")
                for (const field of Object.values(value)) findArrays(field);
        };
        findArrays(result);
        expect(arrays.length).toBeGreaterThan(0);
        for (const array of arrays) expect(array.byteLength).toBe(0);
        //  An array that started empty moves too: its buffer is detached.
        for (const array of arrays)
            expect(
                (array.buffer as ArrayBuffer & { detached: boolean }).detached,
            ).toBe(true);
        expect(answered.lists).toEqual(direct.lists);
        expect(answered.farStands).toEqual(direct.farStands);
        expect(countStandInsideLine(answered.lists)).toBe(0);
        const installed = answered.canopy.installed!;
        //  The worker's texels as it wrote them, before a clearing writes
        //  into the ones the texture shows.
        const pristine = installed.written.texels.slice();
        expect(installed.kept.youngFrom).toBe(source.youngFrom);
        //  The young trees' end, which a home's land clears from the canopy:
        //  the regeneration, the bowl's pines and the thickets, the last.
        expect(source.youngTo).toBe(source.trees.length);
        expect(installed.kept.youngTo).toBe(source.youngTo);
        expect(readDigest(installed.kept.trees)).toBe(
            readDigest(
                source.trees.map(({ x, z, height }) => ({ x, z, height })),
            ),
        );
        expect(installed.kept.crowns).toEqual(source.crowns);
        installForestCanopy(
            installed.written,
            readKeptCanopy(surface, installed.kept),
        );
        expect(readCanopyDigests()).toEqual(canopyDigests);
        //  A home's land over a young tree takes its crown's shade and its
        //  reflection out of the canopy the worker wrote, and gives both
        //  back once the home goes.
        const clearOver = ({ x, z }: { x: number; z: number }) => [
            { x, z, radius: 0.5 },
        ];
        const { trees: keptTrees, youngFrom } = installed.kept;
        setCanopyClearings(clearOver(keptTrees[youngFrom]));
        const cleared = readCanopyDigests();
        expect(cleared.texels).not.toBe(canopyDigests.texels);
        expect(cleared.mirrored).not.toBe(canopyDigests.mirrored);
        setCanopyClearings([]);
        expect(readCanopyDigests()).toEqual(canopyDigests);
        //  A home that stood before the install, over the last young crown
        //  well inside the map.
        const { half } = installed.kept;
        const last = [...keptTrees]
            .reverse()
            .find(
                ({ x, z, height }) =>
                    height >= 3 &&
                    isInsideLine(x, z) &&
                    Math.abs(x) < half / 2 &&
                    Math.abs(z) < half / 2,
            )!;
        expect(keptTrees.indexOf(last)).toBeGreaterThan(youngFrom);
        setCanopyClearings(clearOver(last));
        installForestCanopy(
            { ...installed.written, texels: pristine.slice() },
            readKeptCanopy(surface, installed.kept),
        );
        const before = readCanopyDigests();
        expect(before.texels).not.toBe(canopyDigests.texels);
        expect(before.mirrored).not.toBe(canopyDigests.mirrored);
        setCanopyClearings([]);
        expect(readCanopyDigests()).toEqual(canopyDigests);
    },
);
