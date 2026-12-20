// @vitest-environment node
import { OrderTrait } from "@spawnite/engine/orders";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { describe, expect } from "vitest";
import {
    GatherableMachine,
    GatherableTrait,
} from "../../src/kits/diorama-village";
import { JobHeldTrait } from "../../src/farm/jobs";
import { isWorkingsMined, MineMilestoneTrait } from "../../src/farm/mine";
import { workingsNodes } from "../../src/farm/mineInside";
import { MinerTrait } from "../../src/farm/mineJob";
import { setClock } from "./harbourYard";
import { MineRoom } from "../../src/farm/mineRooms";
import { it } from "./farmyard";
import { countMinerGoods, findIsla, openPreparedMiner } from "./minerYard";
import { findWorkingsNodes, findHeld } from "./mineJobYard";

describe("Isla's sources", () => {
    it("leaves every source the player started to the player", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const authority = requireAuthority(yard.farm.world);
        const nodes = findWorkingsNodes(yard);
        expect(nodes).toHaveLength(workingsNodes.length);
        for (const node of nodes)
            setTrait(authority, node, GatherableTrait, { hits: 1 });
        addOrSetTrait(authority, findIsla(yard), MinerTrait, {
            nextSourceAtSeconds: readGameSeconds(yard.farm.world),
        });
        stepSeconds(yard.farm, 2);
        expect(findIsla(yard).has(OrderTrait)).toBe(false);
        for (const node of nodes) {
            expect(node.get(GatherableTrait)?.hits).toBe(1);
            expect(node.has(JobHeldTrait)).toBe(false);
        }
        expect(countMinerGoods(yard)).toBe(0);
    }, 60_000);

    it("starts no source past her shift's end, though her pace held her at one till then", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { world } = yard.farm;
        const isla = findIsla(yard);
        addOrSetTrait(requireAuthority(world), isla, MinerTrait, {
            nextSourceAtSeconds: readGameSeconds(world) + 1,
        });
        stepSeconds(yard.farm, 0.5);
        expect(findHeld(yard)).toEqual([]);
        setClock(yard, 1, 21.1);
        stepSeconds(yard.farm, 2);
        expect(isla.has(OrderTrait)).toBe(false);
        expect(findHeld(yard)).toEqual([]);
        for (const node of findWorkingsNodes(yard))
            expect(node.get(GatherableTrait)?.hits).toBe(0);
    }, 60_000);

    it("never counts her swings as the player's seams", async ({ scene }) => {
        const yard = await openPreparedMiner(scene);
        stepUntil(
            yard.farm,
            () =>
                findWorkingsNodes(yard).some(
                    (node) => !node.has(GatherableMachine.is.whole),
                ),
            { maxSeconds: 400 },
        );
        expect(
            yard.farm.world.get(MineMilestoneTrait)?.firstSeams[
                MineRoom.Workings
            ],
        ).toBeUndefined();
        expect(isWorkingsMined(yard.farm.world)).toBe(false);
    }, 60_000);
});
