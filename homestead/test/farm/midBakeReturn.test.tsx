// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait, readWage, VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { bakery, breadPudding, villageBakery } from "../../src/farm/workshops";
import {
    openWorkingBakery,
    readBakerCrate,
    readLarder,
    requireBaker,
    stepUntilBaking,
} from "./bakeryYard";
import { openFirstBake } from "./cartAwayYard";
import { BakeSource } from "./farmJobYard";
import {
    compareMidBakeReturn,
    findWorkshop,
    it,
    type Farmyard,
} from "./farmyard";

//  A time away that ends while a batch the run started still bakes: the
//  batch stands in its oven with the bake it has left, so play lands it
//  about when waiting does, rather than baking it again from its start.

/** The working bakery at the start of Elsie's afternoon, her oven idle. */
async function openAfternoonBakery(scene: Scene) {
    const yard = await openWorkingBakery(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.afterNoon);
    return yard;
}

/** Seconds either side of waiting's landing a return mid-bake lands the
 *  same batch in: the run's walks, stand to stand, against live play's
 *  from where the return stands her. Measured: Elsie 3.7 s late at every
 *  return through her bake, Hazel from 1.6 s early to 4.7 s late in the
 *  last two thirds of hers. The old run landed them 10 s to 47 s late. */
const midBakeMarginSeconds = 5;

/** Seconds the return's oven may hold past the bake waiting's batch had
 *  left at the same second, where it still baked: the run's put-in
 *  against live play's. Measured: Elsie 3.7 s for a batch from idle and
 *  1.0 s for a second batch. */
const bakeLeftMarginSeconds = 5;

/** Seconds the waited read of a batch coming ready can lag it: the
 *  arrival's step. */
const readLagSeconds = 0.1;

it.for([
    {
        name: "Elsie's puddings",
        map: FarmMap.Village,
        job: VillagerJob.Bakery,
        recipe: villageBakery.name,
        bakeSeconds: breadPudding.seconds,
        open: openAfternoonBakery,
    },
    //  A return early in her bake finds her plot as the run left it, so
    //  she sows, cuts and takes it to the mill before her collection.
    {
        name: "Hazel's loaves",
        map: FarmMap.Farm,
        job: VillagerJob.Farm,
        recipe: bakery.name,
        bakeSeconds: bakery.seconds,
        open: (scene: Scene) =>
            openFirstBake(scene, { source: BakeSource.Bag }),
    },
])(
    "lands $name about when waiting does after a return mid-bake",
    { timeout: 300_000 },
    async ({ map, job, recipe, bakeSeconds, open }, { scene }) => {
        const compared = await compareMidBakeReturn(scene, {
            map,
            open,
            job,
            recipe,
            earlySeconds: bakeSeconds / 2,
        });

        expect(compared.atReturn).toEqual({
            isLanded: false,
            state: "working",
            heldBy: job,
        });
        expectNearWaiting(compared);
    },
);

/** What `expectNearWaiting` reads of a comparison. */
interface Compared {
    waitedSeconds: number;
    returnedSeconds: number;
    leftSeconds: number | null;
    waitedLeftSeconds: number | null;
}

/** Expects the return's oven to come ready no sooner than waiting's did,
 *  and about then where waiting's still baked at the return's second, and
 *  its batch to land about when waiting's does. Live Hazel's bake can end
 *  before the return's second while she works a plot, and she collects it
 *  later, so only the landing bounds hers. */
function expectNearWaiting(compared: Compared) {
    const { leftSeconds, waitedLeftSeconds } = compared;
    if (leftSeconds === null || waitedLeftSeconds === null)
        throw new Error("no bake to compare");
    expect(leftSeconds).toBeGreaterThanOrEqual(
        waitedLeftSeconds - readLagSeconds,
    );
    if (waitedLeftSeconds > 0)
        expect(leftSeconds - waitedLeftSeconds).toBeLessThanOrEqual(
            bakeLeftMarginSeconds,
        );
    expect(
        Math.abs(compared.returnedSeconds - compared.waitedSeconds),
    ).toBeLessThanOrEqual(midBakeMarginSeconds);
}

/** Seconds of the bake left in Elsie's first batch as the span starts. */
const firstLeftSeconds = 12;

/** The working bakery with Elsie's first batch of puddings in the oven,
 *  `firstLeftSeconds` of its bake left, and the larder holding two more
 *  batches. */
async function openOvenPartBaked(scene: Scene) {
    const yard = await openWorkingBakery(scene);
    const { oven } = stepUntilBaking(yard);
    setTrait(requireAuthority(yard.farm.world), oven, WorkshopTrait, {
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) -
            breadPudding.seconds +
            firstLeftSeconds,
    });
    return yard;
}

/** The puddings and their goods of Elsie's on the village: in her crate
 *  and her bag, and each input in her larder, her bag and her oven. */
function readBakeryTotals(yard: Farmyard) {
    const baker = requireBaker(yard);
    const oven = findWorkshop(yard, villageBakery.name);
    const ovenUnits = oven.has(JobHeldTrait)
        ? (oven.get(WorkshopTrait)?.units ?? 0)
        : 0;
    const larder = readLarder(yard);
    return {
        crate: readBakerCrate(yard)[FarmItem.BreadPudding] ?? 0,
        carried: countItem(baker, FarmItem.BreadPudding),
        inputs: breadPudding.inputs.map(
            ({ item, count }) =>
                (larder[item] ?? 0) +
                countItem(baker, item) +
                ovenUnits * count,
        ),
    };
}

it(
    "takes out Elsie's first batch once and leaves her second in the oven after a return in its bake",
    {
        timeout: 300_000,
    },
    async ({ scene }) => {
        const puddings = breadPudding.most - readWage(breadPudding.most);
        const compared = await compareMidBakeReturn(scene, {
            map: FarmMap.Village,
            open: openOvenPartBaked,
            job: VillagerJob.Bakery,
            recipe: villageBakery.name,
            earlySeconds: breadPudding.seconds / 2,
            gain: 2 * puddings,
            readTotals: readBakeryTotals,
        });

        expect(compared.atReturn).toEqual({
            isLanded: false,
            state: "working",
            heldBy: VillagerJob.Bakery,
        });
        expect(compared.returnedTotals).toEqual(compared.waitedTotals);
        expectNearWaiting(compared);
    },
);
