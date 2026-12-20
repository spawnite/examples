// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { InstancePlacement } from "@spawnite/engine";
import {
    joinYardProps,
    layYards,
    listYardMounts,
} from "../../src/landmarks/LandmarkYards";
import { layCamps, layWorkings } from "../../src/landmarks/BurntCampYards";
import {
    bandOneFort,
    landmarkSites,
    listCampYards,
    burntCamps,
    sulfurWorkings,
    watchpost,
} from "../../src/landmarks/sites";
import type { YardModelId } from "../../src/landmarks/yardReach";

//  The camps and the watchposts stand several of the same files: each file
//  is one batch set, whichever yard lays its copies, since every set costs
//  each pass its bookkeeping.

const at = (x: number): InstancePlacement => ({ position: [x, 0, 0] });

describe("the yards' prop mounts", () => {
    it("mounts each file once, with every yard's copies of it", () => {
        const camps: [YardModelId, InstancePlacement[]][] = [
            ["watchpost-palisade", [at(1)]],
            ["watchpost-fire", [at(2), at(3)]],
            ["camp-cart", [at(4)]],
        ];
        const runs: [YardModelId, InstancePlacement[]][] = [
            ["watchpost-palisade", [at(5), at(6)]],
            ["watchpost-palisade", [at(7)]],
        ];
        const watchposts: [YardModelId, InstancePlacement[]][] = [
            ["watchpost-fire", [at(8)]],
            ["watchpost-hut", [at(9)]],
        ];
        const joined = joinYardProps([camps, runs, watchposts]);
        expect(joined.map(([model]) => model)).toEqual([
            "watchpost-palisade",
            "watchpost-fire",
            "camp-cart",
            "watchpost-hut",
        ]);
        const copies = Object.fromEntries(
            joined.map(([model, instances]) => [
                model,
                instances.map(({ position }) => position[0]),
            ]),
        );
        expect(copies["watchpost-palisade"]).toEqual([1, 5, 6, 7]);
        expect(copies["watchpost-fire"]).toEqual([2, 3, 8]);
    });

    it("keeps each copy's own tint", () => {
        const sooted = { ...at(1), tint: "#555555" };
        const [[, instances]] = joinYardProps([
            [["camp-lean-to", [sooted]]],
            [["camp-lean-to", [at(2)]]],
        ]);
        expect(instances[0].tint).toBe("#555555");
        expect(instances[1].tint).toBeUndefined();
    });

    it("mounts no file with no copies", () => {
        expect(joinYardProps([[["camp-cart", []]]])).toEqual([]);
    });
});

describe("the valley's yards, mounted", () => {
    const flat = () => 0;
    const camps = layCamps(burntCamps, flat);
    const watchposts = layYards([watchpost, bandOneFort], flat);
    const workings = layWorkings(sulfurWorkings, flat);
    const mounts = listYardMounts({ camps, watchposts, workings });
    const byModel = new Map(mounts.map((mount) => [mount.model, mount]));

    it("mounts only the working modules in forts, camps, and sulfur workings", () => {
        const modelIds = (laid: Pick<ReturnType<typeof layCamps>, "props">) =>
            laid.props.map(([model]) => model).sort();
        expect(modelIds(watchposts)).toEqual([
            "watchpost-fire",
            "watchpost-hut",
        ]);
        expect(modelIds(camps)).toEqual([
            "camp-lean-to",
            "cargo-sack",
            "log-fallen",
            "pack-rucksack",
            "watchpost-barrel",
            "watchpost-bedroll",
            "watchpost-crate",
            "watchpost-fire",
            "watchpost-palisade",
            "watchpost-woodpile",
        ]);
        expect(modelIds(workings)).toEqual([
            "camp-cart",
            "rock-painted-b",
            "working-hoist",
        ]);
        expect(byModel.get("working-hoist")?.instances).toHaveLength(
            sulfurWorkings.length,
        );
        expect(byModel.get("rock-painted-b")?.instances).toHaveLength(
            sulfurWorkings.length * 8,
        );
        expect(workings.embers).toHaveLength(0);
    });

    it("lays four shelters round one fire in every camp", () => {
        expect(byModel.get("camp-lean-to")?.instances).toHaveLength(
            4 * burntCamps.length,
        );
        expect(camps.embers).toHaveLength(burntCamps.length);
        expect(camps.canvases).toHaveLength(4 * burntCamps.length);
    });

    it("keeps the camp's fire and shelters out of the workings", () => {
        const workingIds = new Set(sulfurWorkings.map(({ id }) => id));
        expect(
            listCampYards(landmarkSites).filter(({ id }) => workingIds.has(id)),
        ).toHaveLength(0);
    });

    it("mounts each shared file once", () => {
        expect(mounts.length).toBe(byModel.size);
        for (const model of ["watchpost-palisade", "watchpost-fire"] as const)
            expect(byModel.has(model)).toBe(true);
    });

    it("keeps every copy of both yards", () => {
        const laid = [
            ...camps.props.flatMap(([, copies]) => copies),
            ...workings.props.flatMap(([, copies]) => copies),
            ...watchposts.runs,
            ...watchposts.fallen,
            ...watchposts.props.flatMap(([, copies]) => copies),
        ];
        const mounted = mounts.flatMap((mount) => mount.instances);
        expect(mounted.length).toBe(laid.length);
        for (const copy of laid) expect(mounted).toContain(copy);
    });

    it("mounts baked collision on the fence, seats, hoist, heaps and camp stores", () => {
        const solid = mounts
            .filter(({ isSolid }) => isSolid)
            .map(({ model }) => model);
        expect(solid.sort()).toEqual([
            "log-fallen",
            "rock-painted-b",
            "watchpost-barrel",
            "watchpost-crate",
            "watchpost-palisade",
            "watchpost-woodpile",
            "working-hoist",
        ]);
    });
});
