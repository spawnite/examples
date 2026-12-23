import { FarmItem } from "../items";
import { findCounterStop, pastriesPerVisit } from "../customers";
import { customerDays } from "../days";
import { GuideStep, isStepReached } from "../guide";
import { HoeState } from "../hoe";
import { VillagerJob } from "../jobs";
import { isPlantedState } from "../plot";
import { countUp } from "../tally";
import { FarmMap } from "../maps";
import type { SavedLand, SavedMapLand } from "../save";

/** The land version that opened the game on the glade. Every farm saved
 *  before it starts over as a new farm, as the plan page says, so the
 *  steps up to it pass a record through unread. */
export const gladeLandVersion = 33;

//  ponytail: the engine asks for a step at every version from 2, so the
//  dead versions before the glade keep a pass-through each; a save option
//  that starts every record below a version over would take them out.
/** A pass-through step for each land version before the glade's. */
export const passedVersions = Object.fromEntries(
    Array.from({ length: gladeLandVersion - 2 }, (_, index) => [
        index + 2,
        (saved: unknown) => saved,
    ]),
);

/** The land version that moved the farm's bakery beside the farmhouse. A
 *  land before it keeps the bakery by its place north of the stall. */
export const bakeryLandVersion = 34;
const bakeryPlaceByStall = "1.70,-2.00";
const bakeryPlaceByHouse = "1.70,-6.45";

/** `saved` with the farm's bakery kept by its place beside the
 *  farmhouse, so one built by the stall loads built there. */
export const moveBakery = (saved: unknown) => {
    const land = saved as SavedLand;
    const farm = land.maps[FarmMap.Farm];
    if (!farm) return land;
    const move = (at: string) =>
        at === bakeryPlaceByStall ? bakeryPlaceByHouse : at;
    const job = farm.jobs[VillagerJob.Farm];
    return {
        ...land,
        maps: {
            ...land.maps,
            [FarmMap.Farm]: {
                ...farm,
                workshops: farm.workshops.map((workshop) => ({
                    ...workshop,
                    at: move(workshop.at),
                })),
                jobs: {
                    ...farm.jobs,
                    ...(job && {
                        [VillagerJob.Farm]: {
                            ...job,
                            held: job.held.map(move),
                        },
                    }),
                },
            },
        },
    } satisfies SavedLand;
};

/** The land version that asks for all four of the farm's areas before
 *  its farming. Before it the stall's and the meadow's fights came after
 *  the first harvest and the gathering. */
export const areaOrderLandVersion = 35;

/** The step a land saved under the old order goes back to: the first
 *  area the old order had not yet asked for, so a load clears none of
 *  them unfought. */
const areaOrderSteps: Partial<Record<GuideStep, GuideStep>> = {
    [GuideStep.Sow]: GuideStep.ClearStall,
    [GuideStep.Harvest]: GuideStep.ClearStall,
    [GuideStep.Sell]: GuideStep.ClearMeadow,
    [GuideStep.Gather]: GuideStep.ClearMeadow,
};

/** The old order's steps a land reached only once it had sown. */
const areaOrderFarmedSteps = new Set([
    GuideStep.Harvest,
    GuideStep.Sell,
    GuideStep.Gather,
]);

/** `saved` with its guide's step moved back to the first area its old
 *  order still held ahead, and the hoe kept where the step it leaves
 *  shows the land had farmed, since the step it moves to does not. */
export const moveToAreaOrder = (saved: unknown) => {
    const land = saved as SavedLand;
    return {
        ...land,
        guide: areaOrderSteps[land.guide] ?? land.guide,
        ...(areaOrderFarmedSteps.has(land.guide) && { hoe: HoeState.Kept }),
    } satisfies SavedLand;
};

/** The land version that stands the hoe by the home plot. A land before
 *  it that farmed holds the hoe with no lesson, and one that never did
 *  finds it standing. */
export const hoeLandVersion = 36;

/** Whether `land`, saved before the hoe stood by the home plot, has
 *  farmed: its guide past the first sowing, or a plot on any map sown or
 *  cut. A home plot a new farm left tilled counts as no farming. */
function hasFarmed(land: SavedLand) {
    if (isStepReached(land.guide, GuideStep.Water)) return true;
    return Object.values(land.maps).some((map) =>
        map?.plots.some(
            ({ state }) => isPlantedState(state) || state === "stubble",
        ),
    );
}

/** `saved` with the hoe kept where the land has farmed. Where it never
 *  has, the hoe stands and a guide already past it goes back to it. */
export const addHoe = (saved: unknown) => {
    const land = saved as SavedLand;
    if (land.hoe === HoeState.Kept || hasFarmed(land))
        return { ...land, hoe: HoeState.Kept } satisfies SavedLand;
    return {
        ...land,
        hoe: HoeState.Standing,
        guide: isStepReached(land.guide, GuideStep.TakeHoe)
            ? GuideStep.TakeHoe
            : land.guide,
    } satisfies SavedLand;
};

/** The land version that drops the bakery's held visits and the weed
 *  holes. A run through skipped time pays each visit as it serves it, so
 *  none is held, and no map stands a weed. */
export const heldVisitsLandVersion = 37;

/** A visit a land before the held visits' drop kept served and unpaid:
 *  the pastry it took, or null for an empty crate, the day it chose on,
 *  and whether its stop still stood as the run that served it ended. */
interface HeldVisit {
    job: VillagerJob;
    item: FarmItem | null;
    day: number;
    isCurrent: boolean;
}

/** A map's part of a land before the drop, with its weed holes. */
type MapLandWithHoles = SavedMapLand & { holes?: string[] };

/** A land as it stood before the held visits' drop. */
type LandWithHeldVisits = Omit<SavedLand, "maps"> & {
    heldVisits?: HeldVisit[];
    maps: Partial<Record<FarmMap, MapLandWithHoles>>;
};

/** `saved` with no held visit and no weed hole. Each held visit pays as
 *  live play paid it: a pastry goes back to the bakery's crate, for the
 *  customer's walk or the next settle to sell, and an empty crate's miss
 *  settles its customer's visit. */
export const dropHeldVisits = (saved: unknown) => {
    const { heldVisits = [], ...land } = saved as LandWithHeldVisits;
    const maps: SavedLand["maps"] = {};
    for (const [map, part] of Object.entries(land.maps) as [
        FarmMap,
        MapLandWithHoles,
    ][]) {
        const kept = { ...part, jobs: { ...part.jobs } };
        delete kept.holes;
        maps[map] = kept;
    }
    const bakery = maps[FarmMap.Village]?.jobs[VillagerJob.Bakery];
    const crate = { ...bakery?.crate };
    const customers = { ...land.customers };
    for (const { job, item, day, isCurrent } of heldVisits) {
        const schedule = customerDays[job];
        if (item) countUp(crate, item, pastriesPerVisit);
        else if (isCurrent && schedule)
            customers[job] = { day, stopIndex: findCounterStop(schedule) };
    }
    const village = maps[FarmMap.Village];
    if (village && bakery)
        village.jobs[VillagerJob.Bakery] = { ...bakery, crate };
    return { ...land, maps, customers } satisfies SavedLand;
};
