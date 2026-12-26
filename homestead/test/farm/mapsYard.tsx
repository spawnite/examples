import { act } from "react";
import {
    addCoins,
    addOrSetTrait,
    DayClockTrait,
    findCharacter,
    findTimeOfDay,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { type Scene } from "@spawnite/engine/testing";
import type { Position } from "@spawnite/engine";
import { expect } from "vitest";
import { RequestBoardTrait, sleeps } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { PlotPartTrait, PlotTrait } from "../../src/farm/plot";
import { SavedLandTrait } from "../../src/farm/save";
import { bakery, mill } from "../../src/farm/workshops";
import { jobRules } from "../../src/farm/farmJob";
import { readSpanStartHour } from "../../src/farm/villagerJobs";
import {
    bedtimeHour,
    innNightPrice,
    readDoorStand,
    SleepDoorTrait,
    wakeHour,
} from "../../src/farm/sleep";
import { JobCrateTrait, JobTrait, VillagerJobTrait } from "../../src/farm/jobs";
import { plotPosition } from "../../src/maps/farmPlaces";
import { villagePlotPosition } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    findAt,
    findNearest,
    leaveEarlier,
    loadFarmWorld,
    mapScenes,
    openSavedFarm,
    press,
    readPosition,
    standAt,
    standWorkshopBuilt,
    travel,
    type Farmyard,
    joinWithSave,
} from "./farmyard";
import { commitWrites, runInAct } from "../runInAct";
import { setTrait } from "../writes";

//  The farm's maps as the maps tests stand them, shared by their files.

/** A spot on the village east of its road, which no spawn stands on. */
export const standingSpot: Position = [4.5, 1.5, -3];

/** `Map`'s scene on a world `record` loaded into, its player's save
 *  attached before the first step, as a page restores the character's
 *  place as the character spawns. `openSavedFarm` attaches it after,
 *  which moves a character the record keeps on a road onto it as a walk
 *  would. */
export async function openLoadedFarm(
    scene: Scene,
    record: unknown,
    map: FarmMap = FarmMap.Farm,
) {
    const { world, session } = loadFarmWorld(record);
    const farm = await scene(mapScenes[map], world);
    const player = joinWithSave(world, session);
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    const plotAt = map === FarmMap.Farm ? plotPosition : villagePlotPosition;
    const plot = findAt(farm, PlotTrait, plotAt);
    if (!character || !plot) throw new Error(`no ${map}`);
    return { farm, character, player, plot, session };
}

/** Sows the village's plot from the path beside its east edge. */
export async function sowVillagePlot(yard: Farmyard) {
    const [x, y, z] = villagePlotPosition;
    await standAt(yard, [x + 3.8, y + 0.5, z]);
    press(yard, findNearest(yard, PlotPartTrait));
}

/** Builds the mill and the bakery, moves Hazel in and gives her the
 *  standing job, as a handshake would. */
export async function startJob(yard: Farmyard) {
    const authority = requireAuthority(yard.farm.world);
    for (const recipe of [mill, bakery]) standWorkshopBuilt(yard, recipe.name);
    const [board] = yard.farm.world.query(RequestBoardTrait);
    if (!board) throw new Error("no board");
    setTrait(authority, board, RequestBoardTrait, {
        reputation: jobRules.reputationMark,
    });
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    const [hand] = yard.farm.world.query(VillagerJobTrait);
    if (!hand) throw new Error("no hand moved in");
    runInAct(() =>
        addOrSetTrait(authority, hand, JobTrait, {
            blocked: null,
            isClosingTried: false,
        }),
    );
    stepSeconds(yard.farm, 0.1);
}

/** The loaves in the farm's crate, where it stands. */
export const readCrateLoaves = ({ farm }: Farmyard) => {
    const crate = farm.world.queryFirst(JobCrateTrait)?.get(JobCrateTrait);
    return crate && (crate.goods[FarmItem.Bread] ?? 0);
};

/** The game seconds of `hours` on the world's day clock. */
export const readHoursSeconds = (
    { farm }: Pick<Farmyard, "farm">,
    hours: number,
) => {
    const day = farm.world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    return (hours * day.dayLengthSeconds) / 24;
};

/** The inn's door on `village`: the one door there that charges a night. */
function findInnDoor({ farm }: Farmyard) {
    const door = farm.world
        .query(SleepDoorTrait)
        .find((entity) => (entity.get(SleepDoorTrait)?.price ?? 0) > 0);
    if (!door) throw new Error("no inn door on the village");
    return door;
}

//  Left half an hour before the inn sells a night, so the time away holds
//  the last hours of her day, a batch of hers with its walk back from her
//  post inside them, and the night after them.
export const leftBeforeBedtime = bedtimeHour - 0.5;

/** What `sleepAtTheInn` takes: whether the player dismisses the night's
 *  report as it opens, rather than letting it run its seconds, and whether
 *  the sleep stops while the report still stands. */
interface InnNightOptions {
    isReportDismissed?: boolean;
    isStoppedInReport?: boolean;
}

/** Starts Hazel's job, leaves the farm at `leftBeforeBedtime`, and sleeps
 *  the night at the village's inn. The half hour to bedtime passes as time
 *  spent on the village: the clock moves on and the farm's leaving moves
 *  back by the same seconds, so the time away and the clock move together
 *  as a half hour stepped there would move them. */
export async function sleepAtTheInn(
    scene: Scene,
    {
        isReportDismissed = false,
        isStoppedInReport = false,
    }: InnNightOptions = {},
) {
    const first = await openSavedFarm(scene, null);
    await startJob(first);
    setTimeOfDay(requireAuthority(first.farm.world), leftBeforeBedtime);
    const village = await travel(scene, first, farmRoadPosition);
    const { world } = village.farm;
    const bedtimeOnInn = bedtimeHour + 0.05;
    setTimeOfDay(requireAuthority(world), bedtimeOnInn);
    leaveEarlier(
        village,
        FarmMap.Farm,
        readHoursSeconds(village, bedtimeOnInn - leftBeforeBedtime),
    );
    const inn = findInnDoor(village);
    await commitWrites(village.farm, () =>
        addCoins(requireAuthority(world), village.player, innNightPrice),
    );
    const { x, y, z } = readPosition(inn);
    const facingRadians = inn.get(SleepDoorTrait)?.facingRadians ?? 0;
    await standAt(village, readDoorStand([x, y, z], { facingRadians }));
    press(village, inn);
    //  Past the fall and the dark, so the report stands.
    stepSeconds(village.farm, 1);
    if (isReportDismissed)
        writeCommand(requireAuthority(world), village.player, {
            command: sleeps.commands.dismissReport,
            payload: {},
        });
    stepSeconds(village.farm, isStoppedInReport ? 2 : 5);
    await act(async () => undefined);
    expect(findTimeOfDay(world)).toBeLessThan(wakeHour + 0.5);
    return { ...village, session: first.session };
}

/** The hour the farm's run would start at were the player back now: the
 *  hour read back from the farm's time away. */
export function readFarmStartHour({ farm }: Pick<Farmyard, "farm">) {
    const leftAtSeconds =
        farm.world.get(SavedLandTrait)?.maps[FarmMap.Farm]?.leftAtSeconds;
    if (leftAtSeconds == null) throw new Error("the farm was never left");
    return readSpanStartHour(farm.world, {
        seconds: readGameSeconds(farm.world) - leftAtSeconds,
    });
}
