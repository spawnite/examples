import {
    readGameSeconds,
    requireAuthority,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { barnRules, BarnTrait } from "../../src/farm/barn";
import { farm } from "../../src/farm/farm.plugin";
import { GuideStep } from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { bakery, mill } from "../../src/farm/workshops";
import {
    DebrisKind,
    DebrisTrait,
    GatherableMachine,
    GatherableTrait,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import {
    findWorkshop,
    growWhole,
    openFarm,
    openRoad,
    openVillage,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";
import { standGuideAt } from "./guideYard";
import { setTrait } from "../writes";

/** Presses the track icon on `item`, as a bag row does. */
export function track(yard: Farmyard, item: FarmItem) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farm.commands.trackGood,
        payload: { item, until: 0 },
    });
}

/** Sets `workshop` baking or grinding a batch begun now. */
export function startBatch(yard: Farmyard, workshop: Entity) {
    setTrait(requireAuthority(yard.farm.world), workshop, WorkshopTrait, {
        state: "working",
        units: 1,
        waitStartAtSeconds: readGameSeconds(yard.farm.world),
        waitHeldAtSeconds: null,
    });
}

/** Writes `workshop`'s batch done, ready to take. */
function finishBatch(yard: Farmyard, workshop: Entity) {
    setTrait(requireAuthority(yard.farm.world), workshop, WorkshopTrait, {
        state: "ready",
    });
}

const readWoodOaks = (yard: Farmyard) =>
    yard.farm.world
        .query(GatherableTrait)
        .filter((oak) => oak.get(GatherableTrait)?.item === FarmItem.Wood);

/** A goal that waits on time: how a farm of its map stands it up, and
 *  how the wait ends. */
export type TimedWait = {
    name: string;
    open: (scene: Parameters<typeof openFarm>[0]) => Promise<Farmyard>;
    wait: (yard: Farmyard) => Promise<void>;
    end: (yard: Farmyard) => void;
};

/** Each kind of goal that waits on time. */
export const timedWaits: TimedWait[] = [
    {
        name: "the bakery baking the step's bread",
        open: openFarm,
        wait: async (yard) => {
            standWorkshopBuilt(yard, bakery.name);
            await standGuideAt(yard, GuideStep.Bake);
            startBatch(yard, findWorkshop(yard, bakery.name));
        },
        end: (yard) => finishBatch(yard, findWorkshop(yard, bakery.name)),
    },
    {
        name: "the mill grinding the flour tracked",
        open: openFarm,
        wait: async (yard) => {
            standWorkshopBuilt(yard, mill.name);
            startBatch(yard, findWorkshop(yard, mill.name));
            track(yard, FarmItem.Flour);
        },
        end: (yard) => finishBatch(yard, findWorkshop(yard, mill.name)),
    },
    {
        name: "the fed barn before dawn, for the milk tracked",
        open: openVillage,
        wait: async (yard) => {
            openRoad(yard);
            const [barn] = yard.farm.world.query(BarnTrait);
            setTrait(requireAuthority(yard.farm.world), barn, BarnTrait, {
                fed: true,
                eggs: 0,
                milk: 0,
            });
            track(yard, FarmItem.Milk);
        },
        //  As the dawn leaves it.
        end: (yard) => {
            const [barn] = yard.farm.world.query(BarnTrait);
            setTrait(requireAuthority(yard.farm.world), barn, BarnTrait, {
                fed: false,
                eggs: barnRules.eggs,
                milk: barnRules.milk,
            });
        },
    },
    {
        name: "an oak growing back, for the wood tracked",
        open: openFarm,
        wait: async (yard) => {
            const authority = requireAuthority(yard.farm.world);
            for (const stump of yard.farm.world.query(DebrisTrait))
                if (stump.get(DebrisTrait)?.kind === DebrisKind.Stump)
                    setTrait(authority, stump, DebrisTrait, { cleared: true });
            for (const oak of readWoodOaks(yard))
                GatherableMachine.send(authority, oak, "deplete");
            track(yard, FarmItem.Wood);
        },
        end: (yard) => {
            for (const oak of readWoodOaks(yard)) growWhole(yard, oak);
        },
    },
];
