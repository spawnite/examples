// @vitest-environment node
import {
    readGameSeconds,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { describe, expect } from "vitest";
import { GatherableTrait } from "../../src/kits/diorama-village";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { FarmItem } from "../../src/farm/items";
import { JobCrateTrait, JobHeldTrait, VillagerJob } from "../../src/farm/jobs";
import {
    findNodeSpot,
    findSpotNode,
    MineNode,
    mineNodeRules,
    workingsNodes,
} from "../../src/farm/mineInside";
import { mineJobRules } from "../../src/farm/mineJob";
import { findJobCrate, it } from "./farmyard";
import {
    countLoad,
    findIsla,
    spendAwayFromWorkings,
    openPreparedMiner,
} from "./minerYard";
import { countCrate, findWorkingsNodes } from "./mineJobYard";
import { removeTrait, setTrait } from "../writes";

/** Seconds of a farm hour. */
const hourSeconds = farmDaySeconds / 24;

describe("Isla's cart through a run", () => {
    it("sizes her next load from the room her last leaves, so a crate that nearly fills between loads takes one more good", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene, 9);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        //  One boulder hers to work, every other source the player's.
        let boulder: Entity | undefined;
        for (const node of findWorkingsNodes(yard)) {
            if (node.has(JobHeldTrait))
                removeTrait(authority, node, JobHeldTrait);
            const kind = findSpotNode(findNodeSpot(world, node) ?? "");
            const isHers = !boulder && kind === MineNode.Boulder;
            if (isHers) boulder = node;
            setTrait(authority, node, GatherableTrait, {
                state: "whole",
                hits: isHers ? 0 : 1,
                waitStartAtSeconds: null,
                waitHeldAtSeconds: null,
            });
        }
        expect(boulder).toBeDefined();
        const { crateRoom, loadUnits } = mineJobRules;
        //  Six spaces free, a day away: her first load tips five, keeping
        //  her wage, and leaves one, which her next load fills.
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 24 * hourSeconds,
            job: {
                carried: {},
                crate: { [FarmItem.Stone]: crateRoom - loadUnits },
            },
        });
        expect(countCrate(back)).toBe(crateRoom);
        //  Play keeps at most two in her cart: a boulder gives three at
        //  most, and one fits.
        expect(countLoad(back)).toBeLessThanOrEqual(2);
        await back.farm.unmount();
    }, 60_000);

    it("mines a crate's last three spaces through a run and stops, with no more in her cart than play keeps", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom } = mineJobRules;
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 200,
            job: {
                carried: {},
                crate: { [FarmItem.Stone]: crateRoom - 3 },
            },
        });
        expect(countCrate(back)).toBe(crateRoom);
        expect(countLoad(back)).toBeLessThanOrEqual(2);
        await back.farm.unmount();
    }, 60_000);

    it("leaves the sources her last load took spent, the rest standing whole", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom } = mineJobRules;
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 200,
            job: {
                carried: {},
                crate: { [FarmItem.Stone]: crateRoom - 3 },
            },
        });
        const nodes = findWorkingsNodes(back);
        const spent = nodes.filter(
            (node) => node.get(GatherableTrait)?.state !== "whole",
        );
        expect(spent.length).toBeGreaterThan(0);
        expect(spent.length).toBeLessThan(nodes.length);
        await back.farm.unmount();
    }, 60_000);

    it("spends no source when her run only tips what her cart already held", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom } = mineJobRules;
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 60,
            job: {
                carried: { [FarmItem.Stone]: 1 },
                crate: { [FarmItem.Stone]: crateRoom - 1 },
            },
        });
        expect(countCrate(back)).toBe(crateRoom);
        for (const node of findWorkingsNodes(back))
            expect(node.get(GatherableTrait)?.state).toBe("whole");
        await back.farm.unmount();
    }, 60_000);

    it("leaves her seams grown back after a load settled partway through the time away, as a walk straight back does", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom } = mineJobRules;
        //  Her one load lands in her first minute, and every seam it took
        //  has grown back long before the settle near the span's end.
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 1000,
            settleAtSeconds: 990,
            job: {
                carried: {},
                crate: { [FarmItem.Stone]: crateRoom - 3 },
            },
        });
        expect(countCrate(back)).toBe(crateRoom);
        for (const node of findWorkingsNodes(back))
            expect(node.get(GatherableTrait)?.state).toBe("whole");
        await back.farm.unmount();
    }, 60_000);

    it("mines no coal through a run shorter than its seams' regrowth, though every other source is back first", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { world } = yard.farm;
        const now = readGameSeconds(world);
        //  None stands whole as she is left: the copper seams and the
        //  boulders back five seconds on, the coal seams just spent.
        for (const node of findWorkingsNodes(yard)) {
            const kind = findSpotNode(findNodeSpot(world, node) ?? "");
            if (!kind) throw new Error("a workings node with no kind");
            const isCoal = kind === MineNode.CoalSeam;
            setTrait(requireAuthority(world), node, GatherableTrait, {
                state: isCoal ? "depleted" : "regrowing",
                hits: 0,
                waitStartAtSeconds: isCoal
                    ? now
                    : now - mineNodeRules[kind].regrowSeconds + 5,
                waitHeldAtSeconds: null,
            });
        }
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 150,
        });
        const crate = findJobCrate(back, VillagerJob.Mine).get(JobCrateTrait);
        expect(countCrate(back)).toBeGreaterThan(0);
        expect(crate?.goods[FarmItem.Coal] ?? 0).toBe(0);
        expect(countItem(findIsla(back), FarmItem.Coal)).toBe(0);
        await back.farm.unmount();
    }, 60_000);

    it("mines no coal through a run shorter than its seams' regrowth", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { world } = yard.farm;
        const coalSpots = new Set(
            workingsNodes
                .filter(({ node }) => node === MineNode.CoalSeam)
                .map(({ spot }) => spot.id),
        );
        const coals = findWorkingsNodes(yard).filter((node) =>
            coalSpots.has(findNodeSpot(world, node) ?? ""),
        );
        expect(coals).toHaveLength(2);
        for (const coal of coals)
            setTrait(requireAuthority(world), coal, GatherableTrait, {
                state: "depleted",
                hits: 0,
                waitStartAtSeconds: readGameSeconds(world),
                waitHeldAtSeconds: null,
            });
        //  A load of her work and more, short of the 180 s a coal seam
        //  takes back.
        const back = await spendAwayFromWorkings(scene, yard, { seconds: 150 });
        const crate = findJobCrate(back, VillagerJob.Mine).get(JobCrateTrait);
        expect(countCrate(back)).toBeGreaterThan(0);
        expect(crate?.goods[FarmItem.Coal] ?? 0).toBe(0);
        expect(countItem(findIsla(back), FarmItem.Coal)).toBe(0);
        await back.farm.unmount();
    }, 60_000);
});
