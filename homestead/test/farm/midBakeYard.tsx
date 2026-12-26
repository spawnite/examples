import { expect } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { FarmCrop } from "../../src/farm/crops";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait, VillagerJob } from "../../src/farm/jobs";
import { PlotTrait } from "../../src/farm/plot";
import { bakery, breadPudding, villageBakery } from "../../src/farm/workshops";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { setTrait } from "../writes";
import {
    openOvenPartBaked,
    openWorkingBakery,
    readBakerCrate,
    readLarder,
    requireBaker,
} from "./bakeryYard";
import { bakeLoaves } from "./cartAwayYard";
import { openHiredFarm } from "./cartYard";
import {
    findMeadow,
    findWorkshop,
    harvestCount,
    meadowPosition,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";

//  The farms and the bakery a return mid-bake is read on, shared by the
//  standard file, which reads what the return finds, and the extended file,
//  which also waits each out live and plays each return on.

/** The working bakery at the start of Elsie's afternoon, her oven idle. */
export async function openAfternoonBakery(scene: Scene) {
    const yard = await openWorkingBakery(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.afterNoon);
    return yard;
}

/** The working bakery with 12 s of the bake left in Elsie's first batch. */
export const openFirstPartBaked = async (scene: Scene) =>
    (await openOvenPartBaked(scene, 12)).yard;

/** The batch in `recipe`'s oven: whose it is, what it bakes, and its units,
 *  the wage not yet kept. */
export function readOvenBatch(yard: Farmyard, recipe: string) {
    const oven = findWorkshop(yard, recipe);
    const { good, units = 0 } = oven.get(WorkshopTrait) ?? {};
    return {
        heldBy: oven.get(JobHeldTrait)?.job,
        good: good || recipe,
        units,
    };
}

/** The puddings and their goods of Elsie's on the village: in her crate
 *  and her bag, and each input in her larder, her bag and her oven. */
export function readBakeryTotals(yard: Farmyard) {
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

/** Seconds either side of waiting's landing a return mid-bake lands the
 *  same batch in: the run's walks, stand to stand, against live play's
 *  from where the return stands her. Measured: Elsie 3.7 s late at every
 *  return through her bake, Hazel from 1.6 s early to 4.7 s late in the
 *  last two thirds of hers. The old run landed them 10 s to 47 s late. */
export const midBakeMarginSeconds = 5;

/** Seconds the return's oven may hold past the bake waiting's batch had
 *  left at the same second, where it still baked: the run's put-in
 *  against live play's. Measured: Elsie 3.7 s for a batch from idle and
 *  1.0 s for a second batch. */
const bakeLeftMarginSeconds = 5;

/** Seconds a return steps past its arrival, which the waited read of a
 *  batch coming ready can also lag it by. */
export const arrivalStepSeconds = 0.1;

/** What `expectNearWaiting` reads of a comparison. */
interface Compared {
    waitedSeconds: number;
    returnedSeconds: number;
    leftSeconds: number | null;
    waitedLeftSeconds: number | null;
}

/** Expects the bake left in the return's oven to end no sooner than
 *  waiting's, and about then where waiting's still baked at the return's
 *  second. */
export function expectOvenNearWaiting(
    leftSeconds: number | null,
    waitedLeftSeconds: number | null,
) {
    if (leftSeconds === null || waitedLeftSeconds === null)
        throw new Error("no bake to compare");
    expect(leftSeconds).toBeGreaterThanOrEqual(
        waitedLeftSeconds - arrivalStepSeconds,
    );
    if (waitedLeftSeconds > 0)
        expect(leftSeconds - waitedLeftSeconds).toBeLessThanOrEqual(
            bakeLeftMarginSeconds,
        );
}

/** Expects the return's oven near waiting's, as `expectOvenNearWaiting`
 *  does, and its batch to land about when waiting's does. Live Hazel's
 *  bake can end before the return's second while she works a plot, and she
 *  collects it later, so only the landing bounds hers. */
export function expectNearWaiting(compared: Compared) {
    expectOvenNearWaiting(compared.leftSeconds, compared.waitedLeftSeconds);
    expect(
        Math.abs(compared.returnedSeconds - compared.waitedSeconds),
    ).toBeLessThanOrEqual(midBakeMarginSeconds);
}

/** The wheat on each plot she works: the home plot, and the meadow's
 *  where it is open. */
export const readHazelsWheat = (yard: Farmyard, isMeadowOpen: boolean) =>
    (isMeadowOpen ? [yard.plot, findMeadow(yard).plot] : [yard.plot]).map(
        (plot) => plot.get(PlotTrait)?.planted,
    );

/** Sows her home plot with wheat a second short of ripe, so her first
 *  round of the run cuts it. */
function sowNearlyRipe(yard: Farmyard) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, yard.plot, PlotTrait, {
        state: "growing",
        planted: harvestCount,
        crop: FarmCrop.Wheat,
        waitStartAtSeconds: readGameSeconds(world) - 3,
        waitHeldAtSeconds: null,
    });
    addOrSetTrait(authority, yard.plot, JobHeldTrait, {
        job: VillagerJob.Farm,
    });
}

/** One of Hazel's rounds from the start of her day: the loaves of each of
 *  its bakes in turn, and how its farm stands at the leaving. */
export interface HazelsRound {
    name: string;
    loaves: number[];
    /** The units its last bake puts in the oven. */
    lastUnits: number;
    isMeadowOpen: boolean;
    isSown: boolean;
    /** @defaultValue the start of her day */
    hour?: number;
}

export const homeRound: HazelsRound = {
    name: "from empty soil on the home plot",
    loaves: [bakeLoaves],
    lastUnits: bakery.most,
    isMeadowOpen: false,
    isSown: false,
};

/** Its wheat grinds to two full bakes and a loaf over. */
export const bothPlotsRound: HazelsRound = {
    name: "from empty soil on the home plot and the meadow",
    loaves: [bakeLoaves, bakeLoaves, 1],
    lastUnits: 1,
    isMeadowOpen: true,
    isSown: false,
    hour: 11,
};

/** The round cuts the plot the run began with, which live play would cut
 *  again if the return left it. */
export const sownRound: HazelsRound = {
    name: "of her wheat nearly ripe at the leaving",
    loaves: [bakeLoaves],
    lastUnits: bakery.most,
    isMeadowOpen: false,
    isSown: true,
};

/** The loaves of `round`'s bakes before its last. */
export const countEarlierLoaves = ({ loaves }: HazelsRound) =>
    loaves.slice(0, -1).reduce((sum, count) => sum + count, 0);

/** The farm at the start of `round`. */
export async function openRound(
    scene: Scene,
    { isMeadowOpen, isSown, hour }: HazelsRound,
) {
    const yard = await openHiredFarm(scene);
    if (isMeadowOpen) await writePatchOpen(yard, meadowPosition);
    if (isSown) sowNearlyRipe(yard);
    if (hour !== undefined) {
        setTimeOfDay(requireAuthority(yard.farm.world), hour);
        stepSeconds(yard.farm, 0.05);
    }
    return yard;
}
