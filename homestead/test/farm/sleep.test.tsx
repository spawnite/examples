// @vitest-environment node
import { expect } from "vitest";
import {
    addTrait,
    CommandStatus,
    core,
    findTimeOfDay,
    MachinePausedTrait,
    InteractTrait,
    requireAuthority,
    sendCommand,
    setTimeOfDay,
    stepSeconds,
    TransformTrait,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    GatherableKind,
    GatherableMachine,
    SleepPhase,
    SleepTrait,
    sleepBeats,
    sleeps,
    WorkshopMachine,
} from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { mill } from "../../src/farm/workshops";
import { millSidePosition } from "../../src/scenes/Farm";
import { PlotMachine, PlotTrait, PressRefusedEvent } from "../../src/farm/plot";
import {
    bedtimeHour,
    innNightPrice,
    reportSeconds,
    wakeHour,
} from "../../src/farm/sleep";
import { NightReportTrait } from "../../src/farm/tally";
import { readHeldEvents, setCreatorClaim } from "@spawnite/engine/testing";
import {
    build,
    farmRoadPosition,
    findDoor,
    findWorkshop,
    give,
    it,
    openSavedFarm,
    openVillage,
    press,
    readCoins,
    readDoorStandOf,
    readPosition,
    readRecord,
    requireGatherable,
    standAt,
    sow,
    standAtDoorAt,
    travel,
    villageRoadPosition,
    type Farmyard,
} from "./farmyard";
import { runInAct } from "../runInAct";

const readHour = ({ farm }: Farmyard) =>
    findTimeOfDay(farm.world) ?? expect.unreachable("the farm has no clock");

const readPhase = ({ farm }: Farmyard) => farm.world.get(SleepTrait)?.phase;

/** A press at the door, stepped to the dark's end, where the morning
 *  stands under the night's report. */
function sleepToReport(yard: Farmyard) {
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
}

/** A press at the door, stepped through the fade down, the report and
 *  the fade up. */
function sleep(yard: Farmyard) {
    sleepToReport(yard);
    stepSeconds(yard.farm, reportSeconds + sleepBeats.riseSeconds + 0.2);
}

it("says nothing at the door by day", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    await standAtDoorAt(yard, 12);

    expect(findDoor(yard).get(InteractTrait)).toBeUndefined();
    press(yard, findDoor(yard));
    expect(readPhase(yard)).toBe(SleepPhase.Awake);
}, 60_000);

it("sleeps a press at the door at night through to the morning", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await standAtDoorAt(yard, 21);
    expect(findDoor(yard).get(InteractTrait)?.prompt).toBe("Sleep");

    sleep(yard);

    expect(readHour(yard)).toBeGreaterThanOrEqual(wakeHour);
    expect(readHour(yard)).toBeLessThan(wakeHour + 0.1);
    expect(readPhase(yard)).toBe(SleepPhase.Awake);
}, 60_000);

it("grows a crop sown at dusk through the night", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    await sow(yard);
    await standAtDoorAt(yard, bedtimeHour);

    sleep(yard);

    expect(PlotMachine.read(yard.plot).value).toBe("ripe");
}, 60_000);

it("leaves a held plot's growth where it stands through the night", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await sow(yard);
    addTrait(requireAuthority(yard.farm.world), yard.plot, MachinePausedTrait);
    await standAtDoorAt(yard, bedtimeHour);

    sleep(yard);

    expect(PlotMachine.read(yard.plot).value).toBe("seeded");
}, 60_000);

it("keeps the morning through a reload", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    await standAtDoorAt(first, 21);
    sleep(first);

    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(readHour(next)).toBeGreaterThanOrEqual(wakeHour);
    expect(readHour(next)).toBeLessThan(wakeHour + 0.1);
}, 60_000);

it("holds the dark on the morning under the report for its seconds", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await standAtDoorAt(yard, 21);

    sleepToReport(yard);
    const hour = readHour(yard);
    stepSeconds(yard.farm, reportSeconds - 0.2);

    expect(readPhase(yard)).toBe(SleepPhase.Report);
    expect(hour).toBeGreaterThanOrEqual(wakeHour);
    expect(readHour(yard)).toBe(hour);
    stepSeconds(yard.farm, 0.3);
    expect(readPhase(yard)).toBe(SleepPhase.Waking);
}, 60_000);

it("wakes at once on the report's dismissal, and refuses one while awake", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const dismiss = () =>
        sendCommand(yard.farm.world, sleeps.commands.dismissReport, {});
    await standAtDoorAt(yard, 21);
    const early = dismiss();
    stepSeconds(yard.farm, 0.05);
    await expect(early).resolves.toMatchObject({
        status: CommandStatus.Refused,
        reason: "no-report",
    });

    sleepToReport(yard);
    const answer = dismiss();
    stepSeconds(yard.farm, 0.05);

    await expect(answer).resolves.toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readPhase(yard)).toBe(SleepPhase.Waking);
}, 60_000);

it("grinds a batch put in at dusk to one ready batch by the morning", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await build(yard, mill, millSidePosition);
    setTimeOfDay(requireAuthority(yard.farm.world), bedtimeHour);
    give(yard, { [FarmItem.Wheat]: 4 });
    press(yard, findWorkshop(yard, mill.name));
    await standAtDoorAt(yard, bedtimeHour);
    const workshop = findWorkshop(yard, mill.name);
    expect(WorkshopMachine.read(workshop).value).toBe("working");

    sleep(yard);

    expect(WorkshopMachine.read(workshop).value).toBe("ready");
    expect(WorkshopMachine.read(workshop).context.units).toBe(2);
}, 60_000);

it("regrows a felled oak through the night, and keeps it whole through a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const oak = requireGatherable(first, GatherableKind.Tree);
    runInAct(() =>
        GatherableMachine.send(
            requireAuthority(first.farm.world),
            oak,
            "deplete",
        ),
    );
    await standAtDoorAt(first, bedtimeHour);
    expect(GatherableMachine.read(oak).value).not.toBe("whole");

    sleep(first);
    expect(GatherableMachine.read(oak).value).toBe("whole");
    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(
        GatherableMachine.read(requireGatherable(next, GatherableKind.Tree))
            .value,
    ).toBe("whole");
}, 60_000);

it("sells a night at the inn for its price at the dark, runs the farm on through it, and wakes the farmer on the inn's step", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await sow(first);
    const village = await travel(scene, first, farmRoadPosition);
    give(village, {}, innNightPrice + 5);
    const stand = readDoorStandOf(village);
    //  Within the press's reach, but off the step.
    setTimeOfDay(requireAuthority(village.farm.world), 21);
    await standAt(village, [stand[0] + 0.7, stand[1], stand[2] + 0.4]);
    expect(findDoor(village).get(InteractTrait)?.prompt).toBe(
        `Sleep for ${innNightPrice}`,
    );

    press(village, findDoor(village));
    stepSeconds(village.farm, sleepBeats.fallSeconds - 0.1);
    //  A second press under way starts nothing and takes nothing.
    press(village, findDoor(village));
    //  Nothing is taken before the dark, so a save read in the fade
    //  keeps neither the night nor its price.
    expect(readCoins(village)).toBe(innNightPrice + 5);
    expect(readHour(village)).toBeGreaterThanOrEqual(21);
    stepSeconds(village.farm, 0.1 + sleepBeats.darkSeconds);

    expect(readCoins(village)).toBe(5);
    expect(readHour(village)).toBeLessThan(wakeHour + 0.1);
    expect(village.farm.world.get(NightReportTrait)?.bedCoins).toBe(
        innNightPrice,
    );
    stepSeconds(village.farm, reportSeconds + sleepBeats.riseSeconds + 0.2);
    //  On the ground's plane, since the body settles below the stand.
    const woke = readPosition(village.character);
    expect(Math.hypot(woke.x - stand[0], woke.z - stand[2])).toBeLessThan(0.1);
    //  A character looks down its own -z, as three's objects do.
    const facing = new Vector3(0, 0, -1).applyQuaternion(
        village.character.get(TransformTrait)?.rotation ??
            expect.unreachable("no rotation"),
    );
    expect(facing.z).toBeGreaterThan(0.9);
    expect(readCoins(village)).toBe(5);
    const home = await travel(scene, village, villageRoadPosition);
    //  A night of the day clock outruns a crop's seconds.
    expect(home.plot.get(PlotTrait)?.state).toBe("ripe");
}, 120_000);

it("refuses a night at the inn short of its price, and answers the press", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(yard, {}, innNightPrice - 1);
    await standAtDoorAt(yard, 21);
    expect(findDoor(yard).get(InteractTrait)?.prompt).toBe(
        `Sleep for ${innNightPrice}, ${innNightPrice - 1} held`,
    );

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 0.1);

    expect(readPhase(yard)).toBe(SleepPhase.Awake);
    expect(readCoins(yard)).toBe(innNightPrice - 1);
    expect(readHeldEvents(yard.farm.world, PressRefusedEvent)).toContainEqual(
        expect.objectContaining({ by: yard.character, coins: innNightPrice }),
    );
}, 60_000);

it("offers no night at the inn by day, and takes no coins for a press", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(yard, {}, innNightPrice);
    await standAtDoorAt(yard, 12);

    expect(findDoor(yard).get(InteractTrait)).toBeUndefined();
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 0.1);
    expect(readPhase(yard)).toBe(SleepPhase.Awake);
    expect(readCoins(yard)).toBe(innNightPrice);
}, 60_000);

it("keeps a night at the farmhouse free", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    give(yard, {}, 50);
    await standAtDoorAt(yard, 21);

    sleepToReport(yard);

    expect(readCoins(yard)).toBe(50);
    expect(yard.farm.world.get(NightReportTrait)?.bedCoins).toBe(0);
}, 60_000);

it("charges nothing for a night a tool's held clock never moved", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(yard, {}, innNightPrice);
    setCreatorClaim(yard.farm.world, yard.player, true);
    void sendCommand(yard.farm.world, core.commands.holdTimeOfDay, {
        hour: 21,
        running: false,
    });
    stepSeconds(yard.farm, 0.1);
    await standAt(yard, readDoorStandOf(yard));

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 0.1);
    expect(readPhase(yard)).toBe(SleepPhase.FallingAsleep);
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);

    expect(readHour(yard)).toBeCloseTo(21, 1);
    expect(readCoins(yard)).toBe(innNightPrice);
    expect(yard.farm.world.get(NightReportTrait)?.bedCoins).toBe(0);
}, 60_000);
