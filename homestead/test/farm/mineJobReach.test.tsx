// @vitest-environment node
import { defaultOrderReach, OrderTrait } from "@spawnite/engine/orders";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    stepUntil,
} from "@spawnite/engine/core";
import { describe, expect } from "vitest";
import { GatherableTrait } from "../../src/kits/diorama-village";
import { JobHeldTrait, VillagerJob } from "../../src/farm/jobs";
import { findNodeSpot, workingsNodes } from "../../src/farm/mineInside";
import { MinerTrait } from "../../src/farm/mineJob";
import { findJobCrate, it } from "./farmyard";
import { findIsla, openPreparedMiner } from "./minerYard";
import { findWorkingsNodes } from "./mineJobYard";
import { removeTrait, setTrait } from "../writes";

describe("Isla's sources", () => {
    it("works each seam and boulder of the workings at the order's own reach, her crate standing", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        const isla = findIsla(yard);
        const nodes = findWorkingsNodes(yard);
        expect(nodes).toHaveLength(workingsNodes.length);
        expect(findJobCrate(yard, VillagerJob.Mine)).toBeDefined();
        for (const node of nodes) {
            //  Every other source spent and held from regrowing, so the one
            //  left is hers to walk to.
            const now = readGameSeconds(world);
            for (const other of nodes) {
                if (other.has(JobHeldTrait))
                    removeTrait(authority, other, JobHeldTrait);
                setTrait(authority, other, GatherableTrait, {
                    state: other === node ? "whole" : "depleted",
                    hits: 0,
                    waitStartAtSeconds: other === node ? null : now,
                    waitHeldAtSeconds: other === node ? null : now,
                });
            }
            addOrSetTrait(authority, isla, MinerTrait, {
                nextSourceAtSeconds: now,
            });
            const id = findNodeSpot(world, node);
            //  The reach of her order at this node, read as she works it.
            let reach: number | null = null;
            try {
                stepUntil(
                    yard.farm,
                    () => {
                        const order = isla.get(OrderTrait);
                        if (order?.station === node) reach = order.reach;
                        return (node.get(GatherableTrait)?.hits ?? 0) > 0;
                    },
                    { maxSeconds: 120 },
                );
            } catch (error) {
                throw new Error(`Isla never swung at ${id}`, { cause: error });
            }
            expect(reach, id ?? "").toBe(defaultOrderReach);
        }
    }, 180_000);
});
