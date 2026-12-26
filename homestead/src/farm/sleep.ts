import {
    cosine,
    createQuery,
    defineTrait,
    findTimeOfDay,
    findWalletHolder,
    InteractedEvent,
    readEach,
    readCoins,
    readEvents,
    readGameSeconds,
    readSecondsSince,
    setTrait,
    sine,
    spendCoins,
    teleport,
    TransformTrait,
    turnTo,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type World,
} from "@spawnite/engine/core";
import {
    carryGatherable,
    findWorkshopGood,
    GatherableMachine,
    GatherableTrait,
    NightSleptEvent,
    SleepPhase,
    SleepTrait,
    startSleep,
    WorkshopMachine,
    WorkshopTrait,
} from "../kits/diorama-village";
import { isFarmItem, listItemCounts } from "./items";
import { JobHeldTrait, VillagerJob } from "./jobs";
import { readStandingReady } from "./jobLand";
import { advanceJobs, readSpanStartHour } from "./villagerJobs";
import { orchardRules, OrchardTrait } from "./orchard";
import { FarmCalendarTrait } from "./weather";
import { advancePlot, isTimerHeld } from "./plotTimer";
import { PlotTrait, refusePress } from "./plot";
import {
    countUp,
    createEmptyNightRun,
    fileNightReport,
    readBarnDawns,
    type NightRun,
} from "./tally";
import { farmWorkshops } from "./workshops";
import { farmhouseDoorPosition } from "../maps/farmPlaces";

//  Stardew Valley's bed sleeps from any hour, since its days end at 2 am
//  and its energy runs out; this farm has neither, so a sleep by day would
//  only skip the crops' seconds. The door offers it from the evening, as
//  the lantern beside it lights.
/** The hour from which the farmhouse door offers a sleep, until the
 *  morning. */
export const bedtimeHour = 18;

//  The diorama look's sun rises at 6; half an hour on, its light has
//  reached the yard.
/** The hour a sleep wakes the farm at. */
export const wakeHour = 6.5;

/** On a door the player sleeps at: whether it offers a sleep now, which
 *  the step writes as the hour crosses bedtime and the morning, the coins
 *  a night there costs, none at the farmhouse, and the way its front
 *  faces, 0 for south toward the camera. */
export const SleepDoorTrait = defineTrait("sleepDoor", {
    isBedtime: false,
    price: 0,
    facingRadians: 0,
});

/** On the world: the door the sleep under way began at, which the wake
 *  stands the sleeper before, or null while awake, the price its press
 *  agreed, which the wake charges, and the game second the sleep held the
 *  day clock, which stays until the clock runs again, or null. */
export const SleptAtTrait = defineTrait(
    "sleptAt",
    {
        door: null as Entity | null,
        price: 0,
        clockHeldAtSeconds: null as number | null,
    },
    { entities: ["door"] },
);

/** The game seconds the sleep under way has held the day clock: to now
 *  while it holds it, to the fade up once the clock runs again; none with
 *  no sleep. A save or a return takes them out of the time away, which
 *  then holds only what the clock ran. */
export function readClockHeldSeconds(world: World) {
    const heldAt = world.get(SleptAtTrait)?.clockHeldAtSeconds;
    const sleep = world.get(SleepTrait);
    if (heldAt == null || !sleep) return 0;
    //  The fade up starts as the clock runs again, and an awake world
    //  keeps that start.
    const isRunning =
        sleep.phase === SleepPhase.Waking || sleep.phase === SleepPhase.Awake;
    return (
        (isRunning ? sleep.phaseStartAtSeconds : readGameSeconds(world)) -
        heldAt
    );
}

//  Graveyard Keeper's tavern and the inns of most role-playing games sell
//  a night for coins; Stardew Valley's one bed is at home. The farmhouse
//  stays free, and the village's inn charges a loaf's price: a few
//  minutes of selling once the bakery stands, and far under a day's
//  takings.
/** The coins a night at the village's inn costs. */
export const innNightPrice = 20;

/** Metres before a door's foot its step stands, where the farmer wakes. */
const doorStep = 0.8;

/** What `readDoorStand` takes: the way the door's front faces, 0 for
 *  south, and the metres before its foot, its step by default. */
export interface DoorStandOptions {
    facingRadians?: number;
    metres?: number;
}

/** Where the farmer stands before the door whose foot is at `door`: on
 *  its step by default, where the farmer sleeps and wakes. */
export const readDoorStand = (
    [x, y, z]: Position,
    { facingRadians = 0, metres = doorStep }: DoorStandOptions = {},
): Position => [
    x + sine(facingRadians) * metres,
    y + 0.5,
    z + cosine(facingRadians) * metres,
];

/** Where the farmer wakes at the farmhouse. */
export const farmhouseDoorStand = readDoorStand(farmhouseDoorPosition);

/** Whether `hour` is the evening or the night, when a door offers a
 *  sleep. */
export const isBedtime = (hour: number) =>
    hour >= bedtimeHour || hour < wakeHour;

const doors = createQuery(SleepDoorTrait);

/** Marks each door's bedtime as the hour crosses it. */
export function markBedtime(step: AuthoritativeStep) {
    const hour = findTimeOfDay(step.world);
    if (hour === undefined) return;
    const isNow = isBedtime(hour);
    readEach(step.world, doors, ([door], entity) => {
        if (door.isBedtime !== isNow)
            setTrait(step, entity, SleepDoorTrait, { isBedtime: isNow });
    });
}

//  Stardew's shipping report waits for a press; here the morning comes
//  on its own after a few seconds, so a player who looks away still wakes.
/** Seconds the night's report stands over the dark, unless a press or a
 *  tap ends it sooner. */
export const reportSeconds = 4;

//  The coins go at the wake, in the step the hour jumps and the timers
//  run, so a save read during the fade keeps neither the night nor its
//  price.
/** Starts a sleep at each pressed door that offers one, where the
 *  presser's wallet covers its price, and notes the door for the wake; a
 *  press short of the price sleeps nothing and is refused. */
export function takeDoorPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const door = entity?.get(SleepDoorTrait);
        const sleeper = record.by;
        if (!entity || !door?.isBedtime || !sleeper) continue;
        const holder = findWalletHolder(step.world, sleeper);
        if (readCoins(holder) < door.price) {
            refusePress(step, entity, sleeper, door.price);
            continue;
        }
        if (startSleep(step, { by: sleeper, wakeHour, reportSeconds }))
            setTrait(step, step.world, SleptAtTrait, {
                door: entity,
                price: door.price,
                clockHeldAtSeconds: readGameSeconds(step),
            });
    }
}

const plots = createQuery(PlotTrait);
const workshops = createQuery(WorkshopTrait);
const gatherables = createQuery(GatherableTrait);
const orchards = createQuery(OrchardTrait);

/** Runs a bare orchard `tree`'s regrowth on by `seconds`, and counts into
 *  `run` the fruit of one that bears again by then. */
export function advanceOrchardTree(
    writer: Authority,
    world: World,
    tree: Entity,
    { seconds, run }: RunOptions,
) {
    const record = tree.get(OrchardTrait);
    if (!record || record.bareAtSeconds === null) return;
    const bareAtSeconds = record.bareAtSeconds - seconds;
    setTrait(writer, tree, OrchardTrait, { bareAtSeconds });
    if (readSecondsSince(world, bareAtSeconds) >= orchardRules.regrowSeconds)
        countUp(run.fruit, record.item, orchardRules.fruit);
}

/** What a run of the farm's timers takes: the seconds it runs, and the
 *  run it counts what ripened, was made or grew back into. */
export interface RunOptions {
    seconds: number;
    run: NightRun;
}

/** Runs the farm's own timers on by `seconds`, as the hours a sleep
 *  skipped: each plot, the job's with the player's, each bare orchard tree,
 *  and the villagers' standing jobs with the bakery's customers. The
 *  kit's workshops, gatherables and request boards run their own waits
 *  through the night. The catch-up on a load counts from the
 *  moment the player was last here, so it adds nothing on top. Returns the crops
 *  ripened, the fruit grown, what the kit's waits finish and the loaves
 *  the job stacked. */
export function advanceFarmTimers(
    step: AuthoritativeStep,
    seconds: number,
): NightRun {
    const fromHour = readSpanStartHour(step.world, { seconds });
    const run = createEmptyNightRun();
    //  Her ripe plots and ready grinds as the night falls, before their
    //  timers run on: a crop ripe by dawn stood growing as she worked.
    const readyAtStart = readStandingReady(step.world);
    //  What the kit's waits finish, read before her run takes a batch out,
    //  with each batch of hers among them.
    const hers = readHerNightBatches(step.world, seconds);
    countKitNight(step, seconds, run);
    readEach(step.world, plots, (_, plot) =>
        advancePlot(step, step.world, plot, { seconds, run }),
    );
    readEach(step.world, orchards, (_, tree) =>
        advanceOrchardTree(step, step.world, tree, { seconds, run }),
    );
    advanceJobs(step, {
        seconds,
        fromHour,
        fromDay: step.world.get(FarmCalendarTrait)?.day ?? 0,
        isMapStood: true,
        run,
        readyAtStart,
        //  The kit runs its workshops through the night after this.
        waitsAfterSeconds: seconds,
    });
    //  A batch of hers her run took out shows once, as the loaves she
    //  stacked. One left in its workshop stays made.
    for (const { workshop, made } of hers) {
        if (workshop.has(JobHeldTrait)) continue;
        for (const { item, count } of listItemCounts(made)) {
            const left = (run.made[item] ?? 0) - count;
            if (left > 0) run.made[item] = left;
            else delete run.made[item];
        }
    }
    return run;
}

/** Each batch of Hazel's that the kit finishes within `seconds`, with
 *  what it counts made, read before the kit runs its waits on. */
function readHerNightBatches(world: World, seconds: number) {
    const hers: { workshop: Entity; made: NightRun["made"] }[] = [];
    readEach(world, workshops, (_, workshop) => {
        if (workshop.get(JobHeldTrait)?.job !== VillagerJob.Farm) return;
        const own = createEmptyNightRun();
        countWorkshopRun(workshop, { seconds, run: own });
        if (Object.keys(own.made).length > 0)
            hers.push({ workshop, made: own.made });
    });
    return hers;
}

/** Counts into `run` the batch `workshop` finishes within `seconds`,
 *  read before the kit runs its wait on. Writes nothing. */
export function countWorkshopRun(
    workshop: Entity,
    { seconds, run }: RunOptions,
) {
    const record = workshop.get(WorkshopTrait);
    if (
        !record ||
        record.waitStartAtSeconds === null ||
        isTimerHeld(workshop, record.waitHeldAtSeconds)
    )
        return;
    const { value, context, waitedSeconds } = WorkshopMachine.read(workshop);
    const recipe = farmWorkshops.find(({ name }) => name === context.recipe);
    if (
        value !== "working" ||
        !recipe ||
        (waitedSeconds ?? 0) + seconds < context.seconds
    )
        return;
    const { output } = findWorkshopGood(recipe, context.good);
    if (isFarmItem(output.item))
        countUp(run.made, output.item, context.units * output.count);
}

/** Counts into `run` a tree, boulder or woodlot spot that grows back
 *  whole within `seconds`, read before the kit runs its wait on. Writes
 *  nothing. */
export function countGatherableRun(
    gatherable: Entity,
    { seconds, run }: RunOptions,
) {
    const rules = gatherable.get(GatherableTrait);
    if (
        !rules ||
        rules.waitStartAtSeconds === null ||
        isTimerHeld(gatherable, rules.waitHeldAtSeconds)
    )
        return;
    const { value, waitedSeconds = 0 } = GatherableMachine.read(gatherable);
    const { state } = carryGatherable(rules, {
        state: value,
        hits: rules.hits,
        waitedSeconds: waitedSeconds + seconds,
    });
    if (state === "whole" && value !== "whole")
        countUp(run.regrown, rules.kind);
}

/** Counts into `run` what the kit's waits finish through a night of
 *  `seconds`, read before the kit runs them on: each workshop's batch
 *  made, and each tree, boulder and woodlot spot grown back whole. Writes
 *  nothing, so `wakeFarm` runs before the kit's night systems. */
export function countKitNight(
    step: AuthoritativeStep,
    seconds: number,
    run: NightRun,
) {
    readEach(step.world, workshops, (_, workshop) =>
        countWorkshopRun(workshop, { seconds, run }),
    );
    readEach(step.world, gatherables, (_, gatherable) =>
        countGatherableRun(gatherable, { seconds, run }),
    );
}

/** On each night slept through: the farm's timers take its seconds, the
 *  day, what the night ran and the coins the bed took, with the barn's
 *  eggs and milk laid at this dawn, go in the night's report, and the
 *  sleeper wakes on the step before the door they slept at, facing the
 *  path. */
export function wakeFarm(step: AuthoritativeStep) {
    const laid = readBarnDawns(step);
    for (const { record } of readEvents(step, NightSleptEvent)) {
        const run = advanceFarmTimers(step, record.skippedSeconds);
        const sleeper = record.by;
        const { door = null, price = 0 } = step.world.get(SleptAtTrait) ?? {};
        setTrait(step, step.world, SleptAtTrait, { door: null, price: 0 });
        const rules = door?.get(SleepDoorTrait);
        //  A clock a tool holds skips no hours, and a door gone with its
        //  scene gives no bed, so neither night costs anything. The press
        //  checked the wallet, and the sleeper spends nothing in the dark,
        //  so the price is there to take.
        const bedCoins =
            sleeper &&
            rules &&
            record.skippedSeconds > 0 &&
            spendCoins(step, findWalletHolder(step.world, sleeper), price)
                ? price
                : 0;
        fileNightReport(step, { night: { ...run, laid }, bedCoins });
        const position = door?.get(TransformTrait)?.position;
        if (!sleeper || !rules || !position) continue;
        const { facingRadians } = rules;
        const [x, y, z] = readDoorStand([position.x, position.y, position.z], {
            facingRadians,
        });
        teleport(step, sleeper, {
            position: { x, y, z },
            keepVelocity: false,
        });
        turnTo(
            step,
            sleeper,
            {
                x: x + sine(facingRadians) * 5,
                y,
                z: z + cosine(facingRadians) * 5,
            },
            { seconds: 0 },
        );
    }
}
