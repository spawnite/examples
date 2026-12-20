import {
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    findEntity,
    oneOf,
    Phase,
    ReadOnly,
    readEach,
    readCommands,
    readEvents,
    readPlayerId,
    readPlayers,
    readGameSeconds,
    readTickIndex,
    readUnixSeconds,
    HealthTrait,
    InteractTrait,
    setTrait,
    dealDamage,
    destroy,
    TransformTrait,
    type AuthoritativeStep,
    type BotPoint,
    type Entity,
    MeasureKind,
    type SceneBot,
    type SceneTimeline,
    type TimelineValue,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait } from "../group/group";
import {
    LanternTrait,
    readLightRadius,
    type LanternLevel,
} from "../lantern/lantern";
import {
    churnBenchPieces,
    countPlacedPieces,
    placeBenchPieces,
    readBuiltLinks,
    readBuiltProgress,
    readChurnCounts,
    standBenchHomes,
} from "../home/benchBuilt";
import {
    endSweepStep,
    readSweepLantern,
    readSweepState,
    ringSweepHome,
    runSweepBench,
    startSweepStep,
} from "../home/benchSweep";
import { HomeGoneTrait } from "../home/traits";
import { countSleepingHomes, countSleepingPieces } from "../home/dormant";
import { PieceTrait } from "@spawnite/engine/building";
import {
    countDeepBodies,
    countDeepShades,
    DeepCellsTrait,
    readDeepCensus,
} from "../deep/population";
import { readDeepEncounters } from "../deep/encounters";
import { EmberCoalTrait } from "../deep/traits";
import { readNightClock } from "./clock";
import {
    armBenchGun,
    canFireBenchGun,
    countBenchShots,
    readBenchDryFire,
    readBenchGun,
    readBenchWeapons,
    readShotTally,
    reloadBenchGun,
} from "./benchGun";
import { pressBenchCoal, readCoalDestination } from "./benchCoal";
import { readEmberDestination } from "./benchEmberTake";
import { countEmberRunners, keepEmberRunners } from "./benchEmbers";
import { readPineAliveCap } from "./table";
import { readSceneSetting } from "../scenes/sceneTime";
import { findPineSiege, isPineRunning } from "../pine/event";
import { findPineBoss } from "../pine/boss";
import { PineBossTrait } from "../pine/eventTrait";
import {
    AbilityProjectileTrait,
    CastEnd,
    CastEndedEvent,
} from "@spawnite/engine/abilities";
import { pineBossSlam } from "./claw";
import { isPineSiege } from "../pine/eventTrait";
import {
    countPartyApart,
    findBotNumber,
    isHunter,
    readBotNumber,
    readFollowTarget,
    readHunterShare,
    readHuntDestination,
    readPartySize,
} from "./hunter";
import { readLanternLights, ringBell, type LanternLight } from "./lanterns";
import { BellWaitTrait, readHeldPlaces } from "./admission";
import {
    isBenchRingHeld,
    letBenchRingInPine,
    markBenchStamp,
} from "./pineHold";
import { readNightKnobs, setNightKnobs } from "./knobs";
import {
    DayPlacement,
    isDayBot,
    readBenchDay,
    readDayDestination,
    recordDayStart,
} from "./benchDay";
import { readLandingTally } from "./arena";
import { night, NightTrait } from "./night.plugin";
import { ShadeKind, ShadeTrait } from "./shades";
import {
    destroySiege,
    isRunning,
    offerClockBells,
    readSealedAccounts,
    readSiegedLanterns,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    type ClockBellOffer,
} from "./siege";
import { isNightRestorePending } from "./settlement";
import {
    isPineBot,
    isDeepBot,
    type BenchRoles,
    readHomeLeader,
    readBotLantern,
} from "./benchRoles";
import {
    readDeepBotBand,
    DeepWalk,
    readDeepWalk,
    readDeepHuntParty,
} from "./benchDeep";
import {
    pineRungOn,
    benchPines,
    loopPine,
    ringPine,
    armPineKnobs,
    isSlamAtLoad,
    slamTallies,
    readSlamTally,
    driveBossPeak,
    isPineFirstWaveNear,
    readPineBotSpot,
    readPineBench,
    readPineTally,
    tallyPine,
} from "./benchPine";
import {
    type NightBenchOptions,
    countHomePlaces,
    readSiegeBench,
    readBenchIdle,
    areBenchGaugesOn,
} from "./benchSettings";
import {
    isEveryPostManned,
    awayWaits,
    noteAwayBots,
    placeAtBound,
} from "./benchPosts";
import {
    plantMissingHomes,
    giveRise,
    standAtLevel,
    standOnJoinedFloor,
    readFirstLevel,
} from "./benchHomes";
import {
    shades,
    type ShadeBenchOptions,
    standingLineup,
    standShades,
} from "./benchLineup";
export type { BenchRoles } from "./benchRoles";
export {
    benchSpacing,
    placeBenchLanterns,
    homeSpacing,
    landRuleHomes,
    placeBenchHomes,
} from "./benchPlaces";
export {
    readDeepBotBand,
    DeepWalk,
    readDeepWalk,
    readDeepBudgetBench,
} from "./benchDeep";
export {
    loopGapShare,
    readLoopGapEnd,
    type PineBenchKnobs,
    isSlamAtLoad,
    readPineBench,
} from "./benchPine";
export {
    type NightBenchOptions,
    readBenchLevel,
    readNightBenchStart,
    readNightDefenders,
    readBenchWaveLimit,
    readSiegeBench,
    readBenchIdle,
    areBenchGaugesOn,
} from "./benchSettings";
export {
    type AwayBot,
    type PostManningResult,
    type AwayBotsResult,
    type AwayBotsLine,
    isEveryPostManned,
    readPostManning,
    readAwayBots,
    type AwayWait,
    type AwayWaitResult,
    type AwayWaitCheck,
    stepAwayWait,
    describeAwayBots,
    postWaitBoundSeconds,
    isPostWaitOver,
    type PlacedBot,
    type PlacedBots,
    type PlacedBotsLine,
    placedReachMetres,
    describePlacedBots,
} from "./benchPosts";
export { isPostInSweep, readFirstLevel } from "./benchHomes";
export {
    type ShadeBenchOptions,
    readShadeBench,
    RangeKind,
    rangeMetres,
    type RangePlace,
    placeRanges,
    LineupGroup,
    LineupRun,
    type LineupMoves,
    readLineupMoves,
    readCostRunners,
    type Looper,
    keepLooper,
    turnLoopers,
    isCrowdStood,
} from "./benchLineup";

//  The bench of sieges: every lantern of a world rings in the same six
//  minutes, so a world's worst night is about 20 sieges at their caps at
//  once, plus the watchers at every edge a player stands within 90 m of
//  (`watcherGateRadius`). The bench scene places that many
//  stand-in lanterns and rings each as the night falls; bots, where a room
//  has them, walk to a lantern each and defend it.

const nights = createQuery(NightTrait);
const fought = createQuery(SiegeTrait);

const siegeCreatures = createQuery(SiegeShadeTrait, HealthTrait);
const projectiles = createQuery(ReadOnly(AbilityProjectileTrait));
const configuredKnobWorlds = new WeakSet<World>();

/** Rings every lit lantern's bell as the
 *  night's window opens, as a whole world of keepers does, and keeps every
 *  flame full where the bench holds them. */
function runBench(step: AuthoritativeStep, options: NightBenchOptions) {
    const {
        holdFlames = true,
        defend = false,
        sieges = Infinity,
        fixtures = true,
        level,
        plantHomes = false,
        waitForPosts,
        pine,
        homeDefenders,
        loop = false,
        pineBoss = false,
        homesFirst = false,
        pineKnobs,
        nightKnobs,
        day,
        ringInPine = false,
    } = options;
    const world = step.world;
    if (ringInPine) letBenchRingInPine(world);
    noteHeldNights(world, 0);
    //  A bench room's idle bots stand in waves that never end, so its home
    //  waves run with no time limit unless its knobs ask for one, whichever
    //  entry point built the bench.
    if (!configuredKnobWorlds.has(world)) {
        setNightKnobs(
            step,
            nightKnobs
                ? { isWaveLimit: false, ...nightKnobs }
                : { ...readNightKnobs(world), isWaveLimit: false },
        );
        configuredKnobWorlds.add(world);
    }
    if (homesFirst && pine !== undefined && homeDefenders)
        printHomesFirstPlan(world, homeDefenders);
    for (const command of readCommands(step, nightBench.commands.dayStart)) {
        if (
            day &&
            recordDayStart({
                world,
                day,
                player: command.player,
                placement: command.payload.placement,
            })
        )
            command.accept();
        else command.refuse("not-day-worker");
    }
    if (defend)
        readEach(world, siegeCreatures, ([, health], creature) => {
            if (health.current > 0)
                dealDamage(step, creature, { amount: health.current });
        });
    if (holdFlames)
        readEach(world, fought, ([record], siege) => {
            if (record.flame < record.fullFlame)
                setTrait(step, siege, SiegeTrait, {
                    ...record,
                    flame: record.fullFlame,
                });
        });
    const clock = readNightClock(world);
    const number = findEntity(world, nights)?.get(NightTrait)?.number;
    //  The Pine's 8 minute gather outlasts the bell's window on a running
    //  clock, so a window that closes on bells held for it, or for posts
    //  beside it, rings none.
    if (heldForPine.has(world) && !clock?.isBellOpen)
        throw new Error(
            "BENCH_PINE beside BENCH_SIEGES held the bells for the Pine's gather, and the bell's window closed before they rang: hold the room's hour inside it, such as ROOM_HOLD_HOUR=17.5714.",
        );
    if (homesFirst && pine !== undefined) {
        noteHomesFirstOpening(world);
        if (reportedOpenings.has(world) && !waveOpenedSeconds.has(world))
            waveOpenedSeconds.set(world, readUnixSeconds(step));
    }
    if (
        homesFirst &&
        !clock?.isBellOpen &&
        number !== undefined &&
        pineWaitsOn.get(world) === number &&
        pineRungOn.get(world) !== number
    )
        throw new Error(
            "BENCH_HOMES_FIRST rings the Pine once every home's night runs, and the bell's window closed before they all ran: hold the room's hour inside it, such as ROOM_HOLD_HOUR=17.5714.",
        );
    if (options.sweep && readTickIndex(step.tick) % 200 === 0)
        console.log(
            `BENCH_SWEEP clock ${clock?.phase} ${clock?.phaseSeconds.toFixed(0)} s, bell ${clock?.isBellOpen ? "open" : "shut"}, night ${number}, restore pending ${isNightRestorePending(world)}.`,
        );
    //  A home whose night a restart left counts as rung, once it stands
    //  again: the load drops its bell's stamp.
    if (
        !clock?.isBellOpen ||
        number === undefined ||
        isNightRestorePending(world)
    ) {
        //  The next window's wait counts from its own start, so the line
        //  never counts the day between.
        awayWaits.delete(world);
        return;
    }
    //  The sweep bench plants and rings its own home: alone, in place of
    //  the sieges, or beside the homes-first sieges once the Pine's first
    //  wave is open, so its night falls inside the wave.
    const isSweepBeside = homesFirst && pine !== undefined;
    if (options.sweep && !isSweepBeside) {
        if (ringSweepHome(step, options.sweep, number))
            noteHeldNights(world, 1);
        return;
    }
    const waveOpened = waveOpenedSeconds.get(world);
    const sweepHeld =
        options.sweep !== undefined &&
        waveOpened !== undefined &&
        ringSweepHome(step, options.sweep, number, waveOpened)
            ? 1
            : 0;
    noteHeldNights(world, sweepHeld);
    readSiegedLanterns(world, number, sieged);
    const isRung = (lantern: LanternLight) =>
        lantern.bellNight === number || sieged.has(lantern.entity);
    const lanterns = dropSweepLantern(
        world,
        readLanternLights(world, benchLanterns),
    );
    const canRing = (lantern: LanternLight) =>
        lantern.isLit && (fixtures || lantern.planter !== "");
    const isRingable = (lantern: LanternLight) =>
        !isRung(lantern) && canRing(lantern);
    const roles = readBenchRoles(options);
    const assigned =
        roles && (homeDefenders || roles.nightLevels) ? roles : undefined;
    if (
        pine !== undefined &&
        (!homesFirst || countRunningHomes(world, number) >= sieges)
    )
        ringPine(step, pine, number, homesFirst);
    else if (pine !== undefined) pineWaitsOn.set(world, number);
    //  A loop rings the Pine again only on the night its homes rang it.
    if (
        pine !== undefined &&
        loop &&
        (!homesFirst || pineRungOn.get(world) === number)
    )
        loopPine(step, pine);
    if (pine !== undefined && pineKnobs) armPineKnobs(step, pineKnobs);
    if (pine !== undefined && pineBoss) driveBossPeak(step, pine);
    //  The Pine's fight holds the bench's own rings as it holds a player's:
    //  each is made again once the event ends.
    const isHeld = isBenchRingHeld(world);
    if (loop && !assigned && !isHeld) loopHomes(step, number);
    const postRead = { lanterns, roles: assigned, isRung, canRing };
    const counts = readBenchPosts(world, postRead);
    let { posts, rung } = counts;
    const short = sieges - rung - counts.ringable;
    if (
        plantHomes &&
        short > 0 &&
        //  A home on a built home's place waits for the built homes' layout,
        //  which the post's reach is measured from.
        (!options.built || readBuiltProgress(world) !== undefined) &&
        plantMissingHomes(step, {
            lanterns,
            count: short,
            roles,
            firstLevel: readFirstLevel(level, roles?.nightLevels, 1),
        })
    ) {
        dropSweepLantern(world, readLanternLights(world, lanterns));
        ({ posts, rung } = readBenchPosts(world, postRead));
    }
    //  Armed before the posts' hold, so a window that closes on bells held
    //  for either is loud.
    const isPineAhead =
        pine !== undefined && !homesFirst && !isPineFirstWaveNear(step);
    if (isPineAhead && rung < sieges) heldForPine.add(world);
    let mayRingNewHomes = true;
    if (waitForPosts !== undefined && (!homeDefenders || rung < sieges)) {
        //  Each post stands where its siege will before any bot is read
        //  at it, so no bell moves a lantern from under its bots.
        let placed = placedPosts.get(world);
        if (!placed) placedPosts.set(world, (placed = new Set()));
        for (let index = 0; index < posts.length; index++) {
            const lantern = posts[index];
            if (placed.has(lantern.entity) || !isRingable(lantern)) continue;
            const stood = standOnJoinedFloor(
                step,
                lantern,
                lanterns,
                readFirstLevel(level, assigned?.nightLevels, lantern.level),
            );
            if (stood === false) continue;
            placed.add(lantern.entity);
            //  A post no route reaches, such as one in the lake, would hold
            //  its bots and its creatures apart: its bots take others.
            if (stood === null) {
                destroy(step, lantern.entity);
                if (posts !== lanterns)
                    lanterns.splice(lanterns.indexOf(lantern), 1);
                posts.splice(index--, 1);
            }
        }
        if (
            (homeDefenders || clock.bellSecondsLeft > lastCallSeconds) &&
            !isEveryPostManned(world, waitForPosts, roles)
        )
            mayRingNewHomes = false;
    }
    //  Checked only while a wait holds or may begin, so an open bench
    //  makes nothing each tick.
    if (
        waitForPosts !== undefined &&
        (!mayRingNewHomes || awayWaits.has(world))
    )
        noteAwayBots(world, {
            night: number,
            nowSeconds: readUnixSeconds(step),
            isHeld: !mayRingNewHomes,
            isHomePending: rung < sieges,
            roles,
            posts: waitForPosts,
        });
    //  A bot that never arrives holds the bells no longer than the bound:
    //  the bench stands each away bot it can at its post, once a wait, and
    //  the hold reads them again on the next tick, as it reads any bot.
    if (waitForPosts !== undefined && !mayRingNewHomes)
        placeAtBound(step, { roles, posts: waitForPosts });
    if (isPineAhead) return;
    if (mayRingNewHomes) heldForPine.delete(world);
    if (isHeld) {
        const homes = countHeldHomeNights(step, {
            candidates: assigned ? posts : lanterns,
            owed: mayRingNewHomes ? sieges - rung : 0,
            isRingable,
            roles: assigned,
            repeats: loop ? number : undefined,
        });
        noteHeldNights(world, sweepHeld + homes);
        return;
    }
    if (assigned) {
        if (mayRingNewHomes && rung < sieges)
            offerAssignedHomes(step, {
                posts,
                lanterns,
                roles: assigned,
                first: { count: sieges - rung, level, isRingable },
                homesFirst,
            });
        if (loop) {
            const repeats = readEndedHomes(world, number);
            if (repeats.size > 0)
                offerAssignedHomes(step, {
                    posts,
                    lanterns,
                    roles: assigned,
                    repeats,
                    homesFirst,
                });
        }
        return;
    }
    if (!mayRingNewHomes) return;
    for (const lantern of lanterns)
        if (rung < sieges && isRingable(lantern)) {
            const rungAt = level ?? lantern.level;
            standOnJoinedFloor(step, lantern, lanterns, rungAt);
            if (level !== undefined) standAtLevel(step, lantern.entity, level);
            giveRise(step, lantern, rungAt);
            ringBell(step, lantern.entity, number);
            markBenchStamp(world, lantern.entity, number);
            readRungHomes(world).set(lantern.entity, {
                level: rungAt,
                night: number,
            });
            rung++;
        }
}

//  The home nights the Pine's fight held on each world's latest pass of the
//  bench, and the most it held on one pass, for the load line.
const heldNights = new WeakMap<World, { now: number; most: number }>();

/** Notes that the Pine's fight holds `count` of the bench's home nights on
 *  `world` this pass. */
function noteHeldNights(world: World, count: number) {
    const held = heldNights.get(world);
    if (!held) heldNights.set(world, { now: count, most: count });
    else {
        held.now = count;
        held.most = Math.max(held.most, count);
    }
}

/** The bench's own home nights the Pine's fight stops this pass: the bells
 *  that pass the bench's own checks and stop at the fight's. Those are the
 *  first rings still `owed` among the `candidates`, and with a loop the
 *  repeats of the homes whose nights of `repeats` ended. The clock would
 *  still weigh each against the room's bound and its defenders' turnout,
 *  so the count is of candidates, not of nights that would start. */
function countHeldHomeNights(
    step: AuthoritativeStep,
    {
        candidates,
        owed,
        isRingable,
        roles,
        repeats,
    }: {
        candidates: readonly LanternLight[];
        owed: number;
        isRingable: (lantern: LanternLight) => boolean;
        /** The bench's assigned homes, whose bells go to the clock as
         *  offers; undefined where it rings its homes itself. */
        roles: BenchRoles | undefined;
        repeats: number | undefined;
    },
) {
    let first = 0;
    for (const lantern of candidates)
        if (
            first < owed &&
            isRingable(lantern) &&
            (!roles || readAssignedOffer(step, lantern, { roles }))
        )
            first++;
    //  Assigned homes with defenders ring their first nights all at once
    //  or not at all.
    if (roles?.homeDefenders && first < owed) first = 0;
    if (repeats === undefined) return first;
    const ended = readEndedHomes(step.world, repeats);
    const recorded = rungHomes.get(step.world);
    let again = 0;
    for (const lantern of candidates)
        if (
            roles
                ? readAssignedOffer(step, lantern, { roles, repeats: ended })
                : ended.has(lantern.entity) &&
                  lantern.isLit &&
                  recorded?.get(lantern.entity)?.level !== undefined
        )
            again++;
    return first + again;
}

//  The lanterns with a siege of the night one pass of the bench rings.
const sieged = new Set<Entity>();
const benchLanterns: LanternLight[] = [];

//  The Unix seconds the homes-first Pine's first wave opened, by world.
const waveOpenedSeconds = new WeakMap<World, number>();

/** Takes the sweep home's lantern out of `lanterns`, since it rings on its
 *  own time, never as a siege's; answers `lanterns`. */
function dropSweepLantern(world: World, lanterns: LanternLight[]) {
    const sweepLantern = readSweepLantern(world);
    const at = lanterns.findIndex(({ entity }) => entity === sweepLantern);
    if (at >= 0) lanterns.splice(at, 1);
    return lanterns;
}

/** Whether the player bot `number` plays may hold the sweep's home beside
 *  the bench's `roles`: a day bot, which holds no home or post, so the
 *  sweep never takes a home's leader or defender. Any player where the
 *  bench assigns none. */
export function isSweepOwner(
    number: number | undefined,
    roles: BenchRoles | undefined,
) {
    if (!roles) return true;
    return (
        roles.day !== undefined &&
        number !== undefined &&
        number >= roles.day.first &&
        number < roles.day.first + roles.day.count
    );
}

//  The worlds whose bells wait on the Pine's gather now.
const heldForPine = new WeakSet<World>();

//  The night on which each world's Pine waited for its homes' nights.
const pineWaitsOn = new WeakMap<World, number>();

/** The homes the bench rang for `night` whose nights run in `world`. */
function countRunningHomes(world: World, night: number) {
    const homes = rungHomes.get(world);
    let running = 0;
    readEach(world, fought, ([record], siege) => {
        if (
            record.night === night &&
            record.lantern !== null &&
            homes?.get(record.lantern)?.night === night &&
            isRunning(siege)
        )
            running++;
    });
    return running;
}

//  The worlds whose bench printed its plan of homes rung first.
const plannedWorlds = new WeakSet<World>();

/** Prints once a world the places a bench of homes rung first plans, as
 *  its first step reads the room's knobs, so a row quotes its total. */
function printHomesFirstPlan(world: World, defenders: readonly number[]) {
    if (plannedWorlds.has(world)) return;
    plannedWorlds.add(world);
    const knobs = readNightKnobs(world);
    const homePlaces = countHomePlaces(defenders, {
        knobs,
        held: knobs.boundFill,
    });
    const pineShare = readPineAliveCap(knobs);
    console.info(
        `BENCH_HOMES_FIRST plans ${homePlaces} places for the homes and ${pineShare} for the Pine, a total of ${homePlaces + pineShare} against the bound of ${knobs.aliveBound}: the homes ring first, then the Pine, whose first wave opens as its gather ends and cuts the homes' caps where they leave its share no room.`,
    );
}

//  The most places each world held while the bench rang its homes first,
//  the most of them nights could field, the Pine's events whose first wave
//  it has reported, and the places held as the first of them opened.
const mostHeld = new WeakMap<World, number>();
const mostFielded = new WeakMap<World, number>();
const reportedOpenings = new WeakMap<World, Entity>();
const openingHeld = new WeakMap<World, number>();

/** The bench's own Pine's event, while it runs. */
function findBenchPine(world: World) {
    const pine = findPineSiege(world);
    return pine !== undefined &&
        pine === benchPines.get(world) &&
        isRunning(pine)
        ? pine
        : undefined;
}

/** The places held by nights that can field creatures now: the places
 *  held, less the share of a Pine whose first wave has not opened. */
function readFieldedPlaces(world: World) {
    const knobs = readNightKnobs(world);
    const pine = findPineSiege(world);
    const isPending =
        pine !== undefined &&
        isRunning(pine) &&
        pine.get(SiegeTrait)?.stage === SiegeStage.Ready;
    return (
        readHeldPlaces(world, knobs) - (isPending ? readPineAliveCap(knobs) : 0)
    );
}

/** The most places `world` fielded at any bench pass since it loaded. */
const readFieldedMost = (world: World) => mostFielded.get(world) ?? 0;

//  Each world's load line: whether its scene stood, and the wall
//  milliseconds it last printed.
const loadLines = new WeakMap<World, { isStood: boolean; printedAt: number }>();
const gonePieces = createQuery(PieceTrait, HomeGoneTrait);

/** The pieces gone with their home's night in `world`, walked with no
 *  array. */
function countGonePieces(world: World): number {
    let count = 0;
    readEach(world, gonePieces, () => {
        count++;
    });
    return count;
}

/** The wall clock, which the load line reads to print once a minute,
 *  never a rule of the game. */
function readLoadWallMilliseconds() {
    // eslint-disable-next-line engine/wall-clock -- the bench's timer, outside the game's rules
    return performance.now();
}

/** Prints the room's own load, so a row shows what it ran: once the
 *  built homes and the sweep home stand, then each minute of the wall.
 *  It gives the pieces in the world and those gone with their home's
 *  night, the homes asleep and their pieces, the creatures alive in the
 *  running nights, the creature places those nights hold now and the most,
 *  the home nights the Pine's fight holds now and the most, the churn's
 *  placements, removals and refusals, and where the sweep stands. */
function printBenchLoad(step: AuthoritativeStep, options: NightBenchOptions) {
    const world = step.world;
    let line = loadLines.get(world);
    if (!line) loadLines.set(world, (line = { isStood: false, printedAt: 0 }));
    const now = readLoadWallMilliseconds();
    let moment = "load";
    if (!line.isStood) {
        const isBuilt =
            !options.built || readBuiltProgress(world)?.isDone === true;
        const isSweepStood = !options.sweep || readSweepLantern(world) !== null;
        if (!isBuilt || !isSweepStood) return;
        line.isStood = true;
        moment = "stood";
    } else if (now - line.printedAt < 60_000) return;
    line.printedAt = now;
    const fielded = readFieldedPlaces(world);
    const churn = readChurnCounts(world);
    console.log(
        `BENCH_LOAD ${moment} at step ${readTickIndex(step.tick)}: ${countPlacedPieces(world)} pieces in the world, ${countGonePieces(world)} of them gone with their home's night, ${readLinkedLine(world)}; ${countSleepingHomes(world)} homes asleep with ${countSleepingPieces(world)} pieces; ${readSiegesAlive(world)} creatures alive in the running nights, against ${fielded} creature places held, the most ${Math.max(fielded, readFieldedMost(world))}; ${readHeldNightsLine(world)}; churn ${churn ? `${churn.placed} placed and ${churn.removed} taken down, refused ${JSON.stringify(churn.refused)}` : "none"}; sweep ${options.sweep ? readSweepState(world) : "none"}.`,
    );
}

/** The bench's own home nights the Pine's fight held on `world`'s latest
 *  pass of the bench, and the most it held on one pass. */
export function readHeldHomeNights(world: World) {
    const { now, most } = heldNights.get(world) ?? { now: 0, most: 0 };
    return { now, most };
}

/** The home nights the Pine's fight holds, for the load line. */
function readHeldNightsLine(world: World) {
    const { now, most } = readHeldHomeNights(world);
    return `${now} home nights held by the Pine's fight, the most ${most}`;
}

/** The sieged homes' built pieces their nights sweep, for the load line. */
function readLinkedLine(world: World) {
    const { homes, pieces } = readBuiltLinks(world);
    return `${pieces} pieces in ${homes} built homes swept by their own nights`;
}

/** The places `world` held as the bench's Pine first opened its first
 *  wave after homes rung first: 0 before. */
const readOpeningHeld = (world: World) => openingHeld.get(world) ?? 0;

/** Reads the places `world` holds against its bound, and prints them once
 *  as the bench's Pine opens its first wave, with the most it held so far,
 *  so a row of the homes rung first quotes the total it ran. The bench's
 *  pass runs before the night's step, which opens the first wave and cuts
 *  the homes before it takes the step's rings, so the opening's count is
 *  the next pass's, with the cut in it. */
function noteHomesFirstOpening(world: World) {
    const knobs = readNightKnobs(world);
    const held = readHeldPlaces(world, knobs);
    const most = Math.max(mostHeld.get(world) ?? 0, held);
    mostHeld.set(world, most);
    mostFielded.set(
        world,
        Math.max(readFieldedMost(world), readFieldedPlaces(world)),
    );
    const pine = findBenchPine(world);
    const stage = pine?.get(SiegeTrait)?.stage;
    if (!pine || reportedOpenings.get(world) === pine) return;
    if (stage !== SiegeStage.Wave) return;
    reportedOpenings.set(world, pine);
    const opened = held;
    if (!openingHeld.has(world)) openingHeld.set(world, opened);
    console.info(
        `BENCH_HOMES_FIRST: the Pine's first wave opened with ${opened} places held against the bound of ${knobs.aliveBound}, the most so far ${Math.max(most, opened)}.`,
    );
}

//  The lanterns a held bench stood on joined floor, by world.
const placedPosts = new WeakMap<World, Set<Entity>>();

/** Seconds before the bell's window closes at which a held bell rings
 *  whoever stands at its post, so a bot that never arrives holds no siege
 *  back for good. */
const lastCallSeconds = 10;

/** The cohorts named by the room's settings, as a bot reads them. */
function readBotRoles(): BenchRoles | undefined {
    const bench = readSiegeBench();
    return bench && readBenchRoles(bench);
}

function readDeepPartyForGauge() {
    if (!readSceneSetting("benchDeepParty", "BENCH_DEEP_PARTY"))
        return undefined;
    return readDeepHuntParty(readBotRoles());
}

function readBenchRoles({
    pine,
    deep = 0,
    deepParty,
    deepBands,
    sieges = Infinity,
    day,
    homeDefenders,
    nightLevels,
}: NightBenchOptions): BenchRoles | undefined {
    if (
        pine === undefined &&
        deep === 0 &&
        !day &&
        !homeDefenders &&
        !nightLevels
    )
        return undefined;
    return {
        pine: pine ?? 0,
        deep,
        deepParty,
        deepBands,
        sieges: Math.max(sieges, 1),
        day,
        homeDefenders,
        nightLevels,
    };
}

function readBotNumbers(world: World, numbers = new Map<string, number>()) {
    numbers.clear();
    for (const player of readPlayers(world)) {
        const number = findBotNumber(player);
        if (number !== undefined) numbers.set(readPlayerId(player), number);
    }
    return numbers;
}

function findHomeSlot(number: number | undefined, roles: BenchRoles) {
    if (number === undefined) return undefined;
    const slot = number - roles.pine - roles.deep - 1;
    return slot >= 0 && slot < roles.sieges ? slot : undefined;
}

interface BenchRosters {
    tick?: AuthoritativeStep["tick"];
    numbers: Map<string, number>;
    rosters: string[][];
}

const benchRosters = new WeakMap<World, BenchRosters>();

/** First and repeat offers share their world's rosters for the tick.
 *  The clock consumes both offers before the next tick reuses the arrays. */
function readBenchRosters(step: AuthoritativeStep, roles: BenchRoles) {
    let scratch = benchRosters.get(step.world);
    if (!scratch) {
        scratch = { numbers: new Map(), rosters: [] };
        benchRosters.set(step.world, scratch);
    }
    if (scratch.tick === step.tick) return scratch;
    scratch.tick = step.tick;
    const { numbers, rosters } = scratch;
    readBotNumbers(step.world, numbers);
    for (const roster of rosters) roster.length = 0;
    if (roles.homeDefenders)
        for (const [account, number] of numbers) {
            const slot = findHomeSlot(readHomeLeader(number, roles), roles);
            if (slot === undefined) continue;
            while (rosters.length <= slot) rosters.push([]);
            rosters[slot].push(account);
        }
    return scratch;
}

interface BenchPostRead {
    lanterns: LanternLight[];
    roles: BenchRoles | undefined;
    isRung: (lantern: LanternLight) => boolean;
    canRing: (lantern: LanternLight) => boolean;
}

const postsBySlot = new Map<number, LanternLight>();
const assignedPosts: LanternLight[] = [];
const postReadResult = { posts: assignedPosts, rung: 0, ringable: 0 };

/** Counts one post per assigned leader. Known bench homes keep their slot
 *  so a settled benchmark need not scan the players on every step. */
function readBenchPosts(
    world: World,
    { lanterns, roles, isRung, canRing }: BenchPostRead,
) {
    if (roles) {
        postsBySlot.clear();
        const recorded = rungHomes.get(world);
        let numbers: ReturnType<typeof readBotNumbers> | undefined;
        for (const lantern of lanterns) {
            if (lantern.planter === "") continue;
            const slot =
                recorded?.get(lantern.entity)?.slot ??
                findHomeSlot(
                    (numbers ??= readBotNumbers(world)).get(lantern.planter),
                    roles,
                );
            if (slot === undefined) continue;
            const existing = postsBySlot.get(slot);
            if (
                !existing ||
                (!isRung(existing) && (isRung(lantern) || !existing.isLit))
            )
                postsBySlot.set(slot, lantern);
        }
    }
    assignedPosts.length = 0;
    let rung = 0;
    let ringable = 0;
    for (const lantern of roles ? postsBySlot.values() : lanterns) {
        if (roles) assignedPosts.push(lantern);
        if (isRung(lantern)) rung++;
        else if (canRing(lantern)) ringable++;
    }
    postReadResult.posts = roles ? assignedPosts : lanterns;
    postReadResult.rung = rung;
    postReadResult.ringable = ringable;
    return postReadResult;
}

interface FirstHomeBells {
    count: number;
    level?: LanternLevel;
    isRingable: (lantern: LanternLight) => boolean;
}

interface AssignedHomeBells {
    posts: readonly LanternLight[];
    lanterns: readonly LanternLight[];
    roles: BenchRoles;
    first?: FirstHomeBells;
    repeats?: ReadonlyMap<Entity, Entity>;
    homesFirst?: boolean;
}

/** What the bench offers the clock for `lantern`'s bell among its assigned
 *  homes: its leader's slot, its roster where the bench assigns defenders,
 *  and for a repeat the ended night and the level it rang at. Undefined
 *  where it offers none: an unlit light, a leader with no slot, a short
 *  roster, or a repeat whose night did not end. */
function readAssignedOffer(
    step: AuthoritativeStep,
    lantern: LanternLight,
    {
        roles,
        repeats,
    }: { roles: BenchRoles; repeats?: ReadonlyMap<Entity, Entity> },
) {
    const { numbers, rosters } = readBenchRosters(step, roles);
    const { homeDefenders } = roles;
    const leader = numbers.get(lantern.planter);
    const slot = findHomeSlot(leader, roles);
    if (leader === undefined || slot === undefined || !lantern.isLit) return;
    const roster = homeDefenders ? rosters[slot] : undefined;
    if (homeDefenders && roster?.length !== homeDefenders[slot]) return;
    const ended = repeats?.get(lantern.entity);
    const oldLevel = repeats
        ? rungHomes.get(step.world)?.get(lantern.entity)?.level
        : undefined;
    if (repeats && (ended === undefined || oldLevel === undefined)) return;
    return { slot, roster, ended, oldLevel };
}

/** Offers prepared bench posts to the clock, which has the final bell
 *  batch and the reservations after this step's orders. */
function offerAssignedHomes(
    step: AuthoritativeStep,
    { posts, lanterns, roles, first, repeats, homesFirst }: AssignedHomeBells,
) {
    const world = step.world;
    const { homeDefenders, nightLevels } = roles;
    const offers = new Map<Entity, ClockBellOffer>();
    for (const lantern of posts) {
        if (first?.isRingable(lantern) === false) continue;
        if (offers.size === first?.count) break;
        const offer = readAssignedOffer(step, lantern, { roles, repeats });
        if (!offer) continue;
        const { slot, roster, ended, oldLevel } = offer;
        const target = nightLevels?.[slot];
        //  The list parser accepts night levels 2 through the top level.
        const rungAt =
            oldLevel ??
            (target === undefined
                ? (first?.level ?? lantern.level)
                : ((target - 1) as LanternLevel));
        if (first) standOnJoinedFloor(step, lantern, lanterns, rungAt);
        const radius = readLightRadius(rungAt);
        offers.set(lantern.entity, {
            radius,
            replaces: ended,
            roster,
            ring: (step, { lantern: light, night }) => {
                if (ended !== undefined) {
                    destroySiege(step, ended);
                    homeLoops.set(world, (homeLoops.get(world) ?? 0) + 1);
                }
                standAtLevel(step, light.entity, rungAt);
                giveRise(step, light, rungAt);
                ringBell(step, light.entity, night);
                light.level = rungAt;
                light.radius = radius;
                light.bellNight = night;
                light.sparks =
                    light.entity.get(LanternTrait)?.group?.get(GroupTrait)
                        ?.sparks ?? [];
                readRungHomes(world).set(light.entity, {
                    level: rungAt,
                    night,
                    slot,
                });
            },
        });
    }
    if (
        offers.size === 0 ||
        (first && homeDefenders && offers.size < first.count)
    )
        return;
    //  A repeat is a home's bell rung again, so each goes to the clock on
    //  its own, in the order the homes' nights ended: the clock weighs a
    //  batch whole, and every ended home in one batch past the Pine's share
    //  would never fit, though one would. The clock starts the first whose
    //  list is whole and fits, one a pass.
    const batches = repeats
        ? orderRepeats(world, repeats, offers).map(
              ([lantern, offer]) => new Map([[lantern, offer]]),
          )
        : [offers];
    for (const offered of batches)
        offerClockBells(world, {
            offers: offered,
            allowPartial: !first || !homeDefenders,
            fits: (lists) => {
                const knobs = readNightKnobs(world);
                //  Homes rung first plan the bound without the Pine's share, so
                //  a loop's call of a home's night again stands in for a night
                //  that still runs as the bench's Pine gathers, up to the tick
                //  its gather ends. From its first wave to its end the fight
                //  holds the bells, unless the bench rings inside it.
                const pine = findBenchPine(world);
                const record = pine?.get(SiegeTrait);
                const isGathering =
                    record?.stage === SiegeStage.Ready &&
                    readGameSeconds(world) < record.stageEndAtSeconds;
                const pineShare =
                    homesFirst && repeats && pine && isGathering
                        ? readPineAliveCap(knobs)
                        : 0;
                return (
                    countHomePlaces(
                        lists.map((list) => list.length),
                        { knobs, held: readHeldPlaces(world) - pineShare },
                    ) <= knobs.aliveBound
                );
            },
        });
}

//  Each world's ended homes, in the order the bench first read each
//  ended: the order their repeats start.
const endOrder = new WeakMap<World, Entity[]>();

/** The repeats `offers` holds, the home whose night ended first first. */
function orderRepeats(
    world: World,
    repeats: ReadonlyMap<Entity, Entity>,
    offers: ReadonlyMap<Entity, ClockBellOffer>,
): [Entity, ClockBellOffer][] {
    let order = endOrder.get(world);
    if (!order) endOrder.set(world, (order = []));
    const kept = order.filter((lantern) => repeats.has(lantern));
    for (const lantern of repeats.keys())
        if (!kept.includes(lantern)) kept.push(lantern);
    endOrder.set(world, kept);
    const ordered: [Entity, ClockBellOffer][] = [];
    for (const lantern of kept) {
        const offer = offers.get(lantern);
        if (offer) ordered.push([lantern, offer]);
    }
    return ordered;
}

//  The homes each world's bench rang, by lantern, each with the night and
//  the level it stood at when rung, so a loop rings the same home at the
//  same level and rise however the night it called left it.
interface RungHome {
    level: LanternLevel;
    night: number;
    slot?: number;
}

const rungHomes = new WeakMap<World, Map<Entity, RungHome>>();

/** The homes `world`'s bench rang, by lantern, each with its night and
 *  its level then. */
function readRungHomes(world: World) {
    let homes = rungHomes.get(world);
    if (!homes) rungHomes.set(world, (homes = new Map()));
    return homes;
}

//  The home sieges each world's loop has called again.
const homeLoops = new WeakMap<World, number>();
//  The ended sieges of the bench's homes one pass of `loopHomes` found.
const endedHomes = new Map<Entity, Entity>();

/** Takes away the ended siege of `night` of each home the bench rang, so
 *  the night calls the home's siege again, and rings its bell again at the
 *  level it stood at when first rung, with the same rise. A siege the
 *  bench did not ring, and a home whose lantern no longer burns, it leaves
 *  alone. */
function readEndedHomes(world: World, night: number) {
    endedHomes.clear();
    const homes = rungHomes.get(world);
    if (!homes || homes.size === 0) return endedHomes;
    readEach(world, fought, ([record], siege) => {
        if (
            record.night === night &&
            record.lantern !== null &&
            homes.get(record.lantern)?.night === night &&
            !isRunning(siege)
        )
            endedHomes.set(record.lantern, siege);
    });
    return endedHomes;
}

function loopHomes(step: AuthoritativeStep, night: number) {
    const world = step.world;
    const endedHomes = readEndedHomes(world, night);
    if (endedHomes.size === 0) return;
    const homes = readRungHomes(world);
    for (const lantern of readLanternLights(world)) {
        const siege = endedHomes.get(lantern.entity);
        const level = homes.get(lantern.entity)?.level;
        if (siege === undefined || level === undefined || !lantern.isLit)
            continue;
        destroySiege(step, siege);
        standAtLevel(step, lantern.entity, level);
        giveRise(step, lantern, level);
        ringBell(step, lantern.entity, night);
        markBenchStamp(world, lantern.entity, night);
        homeLoops.set(world, (homeLoops.get(world) ?? 0) + 1);
    }
}

/** The bench's own rule: every bell rung at once, and the flames held. List it after the night's plugin in the
 *  bench scene's game. */
export const nightBench = definePlugin((options: NightBenchOptions = {}) => ({
    name: "night-bench",
    //  A setting left out stays out, since a plugin's options are JSON.
    options: Object.fromEntries(
        Object.entries(options).filter(([, value]) => value !== undefined),
    ),
    description:
        "Rings every bell as the night's window opens, holds the flames, and where it defends kills every siege creature as it comes out.",
    commands: {
        /** A worker's first destination search result for the startup count. */
        dayStart: defineCommand(
            { placement: oneOf(DayPlacement) },
            { refusals: ["not-day-worker"] },
        ),
    },
    systems: [
        defineSystem({
            name: "runBench",
            phase: Phase.Rules,
            before: [night.systems.advanceNight],
            answers: ["dayStart"],
            description:
                "Holds every flame, kills every siege creature where the bench defends, and rings every lit lantern's bell as the night's window opens.",
            run: (step) => runBench(step, options),
        }),
        defineSystem({
            name: "startSweepStep",
            phase: Phase.Input,
            description:
                "Notes when a step's systems start, for the sweep bench's step times.",
            run: (step) => {
                if (options.sweep) startSweepStep(step);
            },
        }),
        defineSystem({
            name: "endSweepStep",
            phase: Phase.Physics,
            description:
                "Notes when a step's systems end, for the sweep bench's step times.",
            run: (step) => {
                if (options.sweep) endSweepStep(step);
            },
        }),
        defineSystem({
            name: "standBenchHomes",
            phase: Phase.Rules,
            description:
                "Stands the built homes the bench names, a measuring option for a built-up world's cost.",
            run: (step) => {
                if (options.built) standBenchHomes(step, options.built);
                if (options.placing !== undefined)
                    placeBenchPieces(step, options.placing);
                if (options.churn)
                    churnBenchPieces(
                        step,
                        options.churn,
                        options.built?.homes.length ?? 0,
                    );
                if (options.sweep)
                    runSweepBench(step, options.sweep, (player) =>
                        isSweepOwner(
                            findBotNumber(player),
                            readBenchRoles(options),
                        ),
                    );
                if (options.built || options.churn || options.sweep)
                    printBenchLoad(step, options);
            },
        }),
        defineSystem({
            name: "keepBenchEmbers",
            phase: Phase.Rules,
            before: [night.systems.advanceNight],
            description:
                "Keeps a landed drop of the Pine's at the feet of each Pine bot the bench names, a measuring option for the runners' step.",
            run: (step) => {
                if (options.emberRunners !== undefined)
                    keepEmberRunners(step, options.emberRunners);
            },
        }),
        defineSystem({
            name: "armBench",
            phase: Phase.Rules,
            description:
                "Puts the bench's gun in each player's character's hand, where the bench names one.",
            run: (step) => {
                if (options.gun !== undefined) armBenchGun(step, options.gun);
            },
        }),
        defineSystem({
            name: "countBenchShots",
            phase: Phase.Rules,
            description:
                "Counts the shots the room judged and their hits, which a bench row reads.",
            run: (step) => {
                if (options.gauges !== false) countBenchShots(step);
            },
        }),
        defineSystem({
            name: "takeBenchCensus",
            phase: Phase.Rules,
            description:
                "Counts the Pine's creatures and every night's casters and breakers, in one walk a step, which a bench row reads.",
            run: (step) => {
                if (options.gauges !== false) takeSiegeCensus(step);
            },
        }),
        defineSystem({
            name: "countBossSlams",
            phase: Phase.Rules,
            description:
                "Counts the slams the Pine's Warden releases where the bench takes it to its last round, with the gauges off too.",
            run: (step) => {
                if (!options.pineBoss) return;
                const pine = findPineSiege(step.world);
                if (pine) tallySlams(step, pine);
            },
        }),
    ],
}));

/** Whether `player`'s bot takes the Deep's coals: a bot of the Deep's or a
 *  hunter, whose walks cross where shades die, by the precedence its
 *  destination reads: one of the Pine's holds its post first. */
function isCoalTaker(player: Entity) {
    if (isPineBot(player, readPineBench())) return false;
    const roles = readBotRoles();
    if (roles && isDeepBot(player, roles)) return true;
    return isHunter(readBotNumber(player), readHunterShare());
}

/** A bench bot: it walks to its lantern and stands beside the post, where
 *  the bell lists it. One of the first `BENCH_PINE` stands at the
 *  Pine's plaza instead and fights there, and each of the next
 *  `BENCH_DEEP` crosses the Deep in a band of its own. It fires the gun
 *  `BENCH_GUN` names, the revolver where it names none, at the nearest
 *  creature in range, holds its fire while the room counts the gun empty,
 *  and reloads it as a page's
 *  quick hand does. A bot the room's `BENCH_HUNTERS` takes hunts
 *  the Deep from camp to camp instead, or walks beside the player
 *  `BENCH_FOLLOW` names, as `hunter.ts` says. A bot of the Deep's or a
 *  hunter takes the Deep's coals near it that `BENCH_COAL_TAKE` picks, as
 *  `benchCoal.ts` says, and a bot at a post or at the Pine takes the
 *  ember drops near it that `BENCH_EMBER_TAKE` picks, as
 *  `benchEmberTake.ts` says. */
export const bot: SceneBot = {
    get weapons() {
        const gun = readBenchGun();
        return gun === undefined ? undefined : readBenchWeapons(gun);
    },
    get canFire(): SceneBot["canFire"] {
        //  Read on its own, so `BENCH_DRY_FIRE` is checked in any room.
        const isDry = readBenchDryFire();
        if (readBenchGun() === undefined) return undefined;
        const day = readBenchDay();
        if (day)
            return (turn, weapon) =>
                !isDayBot(turn.player, day) &&
                (isDry || canFireBenchGun(turn, weapon));
        return isDry ? undefined : canFireBenchGun;
    },
    destination(turn): BotPoint | undefined {
        const { world, player } = turn;
        const pine = readPineBench();
        if (player && isPineBot(player, pine) && pine !== undefined)
            return (
                readEmberDestination(turn) ??
                readPineBotSpot(world, readBotNumber(player), pine)
            );
        const roles = readBotRoles();
        const day = roles?.day;
        if (player && day && isDayBot(player, day))
            return readDayDestination(turn, {
                day,
                number: readBotNumber(player),
                startCommand: nightBench.commands.dayStart.name,
            });
        //  Every party shares one band, including a final short party.
        if (player && roles && isDeepBot(player, roles)) {
            const number = readBotNumber(player);
            const size = roles.deepParty ?? 1;
            const partyIndex = Math.ceil((number - roles.pine) / size);
            //  A coal the share picks near it first, as a player takes one.
            return (
                readCoalDestination(turn) ??
                readHuntDestination(turn, number, {
                    band: readDeepBotBand(partyIndex, {
                        count: Math.ceil(roles.deep / size),
                        bands: roles.deepBands,
                    }),
                    party: readDeepHuntParty(roles),
                    travel: readDeepWalk() === DeepWalk.Travel,
                })
            );
        }
        if (player) {
            const number = readBotNumber(player);
            if (isHunter(number, readHunterShare()))
                return (
                    readCoalDestination(turn) ??
                    readHuntDestination(turn, number)
                );
        }
        const lantern = readBotLantern(world, player, { roles });
        return (
            readEmberDestination(turn) ??
            (lantern && [lantern.x + 1.5, lantern.y, lantern.z])
        );
    },
    play(turn) {
        const { player, character } = turn;
        //  A room's spread replaces the destination and keeps the play, so
        //  a spread room's hunters are refused here, on their first move,
        //  as is a party or a player to follow in a room with no hunters.
        readHunterShare();
        readPartySize();
        readFollowTarget();
        const feet = character?.get(TransformTrait)?.position;
        if (!feet || !player || isDayBot(player, readBenchDay())) return;
        //  An idle bot stands where it walked and kills nothing.
        if (readBenchIdle()) return;
        //  A bot of the Deep's or a hunter takes coals; one at a post holds
        //  it.
        if (isCoalTaker(player)) pressBenchCoal(turn);
        //  The engine's bot sends the gun's shots.
        const gun = readBenchGun();
        if (gun !== undefined) reloadBenchGun(turn, gun);
    },
};

const creatures = createQuery(SiegeShadeTrait);
const interactables = createQuery(InteractTrait);
const lyingCoals = createQuery(EmberCoalTrait);

/** In each of bands 1 to 4, the Deep's standing camps, its shades and its
 *  emptied camps, as gauges `deepCamps1`, `deepShades1` and `deepEmptied1`
 *  to the fourth's; and as counters, which the bench reads by their rise
 *  over its window, the camps a player met, found and cleared of their
 *  last shade, `deepMet1`, `deepFound1` and `deepCleared1` to the fourth's,
 *  and the camps that stood, `deepStood1` to `deepStood4`, the ceilings'
 *  turnover. */
function readBandMeasures() {
    const measures: SceneTimeline["measures"] = {};
    for (const band of [1, 2, 3, 4]) {
        measures[`deepCamps${band}`] = {
            kind: MeasureKind.Gauge,
            read: (world) => readDeepCensus(world).camps[band - 1],
        };
        measures[`deepShades${band}`] = {
            kind: MeasureKind.Gauge,
            read: (world) => readDeepCensus(world).shades[band - 1],
        };
        measures[`deepEmptied${band}`] = {
            kind: MeasureKind.Gauge,
            read: (world) => readDeepCensus(world).emptied[band - 1],
        };
        measures[`deepMet${band}`] = {
            kind: MeasureKind.Counter,
            read: (world) => readDeepEncounters(world).met[band - 1],
        };
        measures[`deepFound${band}`] = {
            kind: MeasureKind.Counter,
            read: (world) => readDeepEncounters(world).found[band - 1],
        };
        measures[`deepCleared${band}`] = {
            kind: MeasureKind.Counter,
            read: (world) => readDeepEncounters(world).cleared[band - 1],
        };
        measures[`deepStood${band}`] = {
            kind: MeasureKind.Counter,
            read: (world) => readDeepEncounters(world).stood[band - 1],
        };
    }
    return measures;
}

/** The mean of the players within the refill's clearance of each emptied
 *  camp at its last kill, 0 where none stands emptied. */
function readEmptiedCrowd(world: World) {
    const cells = world.get(DeepCellsTrait)?.cells;
    if (!cells) return 0;
    let camps = 0;
    let players = 0;
    for (const { isEmptied, crowd } of cells.values()) {
        if (!isEmptied) continue;
        camps++;
        players += crowd;
    }
    return camps === 0 ? 0 : players / camps;
}

const siegeKinds = createQuery(SiegeShadeTrait, ShadeTrait);

/** The Pine's creatures standing, and every night's casters and breakers,
 *  the Pine's among them. */
interface SiegeCensus {
    pine: number;
    casters: number;
    breakers: number;
}

//  Each world's census, which the night bench takes once a step: a
//  timeline gauge reads the world between steps, where no clock tells one
//  step from the next.
const censuses = new WeakMap<World, SiegeCensus>();

/** The census of `world`'s siege creatures the night bench took last
 *  step: none where it runs none. */
function readSiegeCensus(world: World): SiegeCensus {
    return censuses.get(world) ?? { pine: 0, casters: 0, breakers: 0 };
}

//  The sieges the bench rang that stood quiet at each world's last census,
//  each by its lantern, or by the Pine's event for the Pine's, and how many
//  stood quiet at two censuses running.
const quietCensuses = new WeakMap<
    World,
    { quiet: Set<Entity>; long: number }
>();

//  The lanterns with a siege running, read by one census.
const runningHomes = new Set<Entity>();

/** Counts the sieges the bench rang that stand quiet, ended, never called
 *  or with their lantern gone: each home the bench rang with no siege
 *  running, and the Pine once rung with no event running. A loop calls a siege
 *  again the step after its end, so only one quiet at two censuses
 *  running counts. */
function takeQuietCensus(world: World, pine: Entity | undefined) {
    const night = findEntity(world, nights)?.get(NightTrait)?.number;
    const quiet = new Set<Entity>();
    const homes = rungHomes.get(world);
    if (night !== undefined && homes && homes.size > 0) {
        runningHomes.clear();
        readEach(world, fought, ([record], siege) => {
            if (
                record.night === night &&
                record.lantern !== null &&
                isRunning(siege)
            )
                runningHomes.add(record.lantern);
        });
        for (const [home, rung] of homes)
            if (rung.night === night && !runningHomes.has(home))
                quiet.add(home);
    }
    if (pineRungOn.has(world) && pine && !isPineRunning(world)) quiet.add(pine);
    const last = quietCensuses.get(world)?.quiet;
    let long = 0;
    for (const each of quiet) if (last?.has(each)) long++;
    quietCensuses.set(world, { quiet, long });
}

/** Takes the census of the step's siege creatures, in one walk. */
function takeSiegeCensus(step: AuthoritativeStep) {
    const world = step.world;
    const pine = findPineSiege(world);
    tallyPine(world, pine, true);
    takeQuietCensus(world, pine);
    const census = { pine: 0, casters: 0, breakers: 0 };
    readEach(world, siegeKinds, ([creature, shade]) => {
        if (pine !== undefined && creature.siege === pine) census.pine++;
        if (shade.kind === ShadeKind.Caster) census.casters++;
        if (shade.kind === ShadeKind.Breaker) census.breakers++;
    });
    censuses.set(world, census);
}

//  The projectiles in flight, counted in place.
const inFlight = { brands: 0 };

/** Counts the projectiles in flight, the throwers' brands. */
function countBrands(world: World) {
    inFlight.brands = 0;
    readEach(world, projectiles, () => {
        inFlight.brands++;
    });
    return inFlight.brands;
}

//  The living creatures of one siege, counted in place.
const livePine = { creatures: 0 };

/** Counts the creatures of `siege` with health left: one killed on this
 *  step stands in the census until the engine takes it away. */
export function countLivePine(world: World, siege: Entity) {
    livePine.creatures = 0;
    readEach(world, siegeCreatures, ([creature, health]) => {
        if (creature.siege === siege && health.current > 0)
            livePine.creatures++;
    });
    return livePine.creatures;
}

/** Counts the slams the boss of `siege` released since it last ran,
 *  with its living creatures and the brands in flight at the latest. */
function tallySlams(step: AuthoritativeStep, siege: Entity) {
    const night = siege.get(SiegeTrait);
    if (!night) return;
    for (const { record } of readEvents(step, CastEndedEvent))
        if (
            record.ability === pineBossSlam.name &&
            record.end === CastEnd.Released
        ) {
            const world = step.world;
            const tally = readSlamTally(world);
            const creatures = countLivePine(world, siege);
            const brands = countBrands(world);
            const cap = night.aliveCap;
            slamTallies.set(world, {
                slams: tally.slams + 1,
                atLoad:
                    tally.atLoad +
                    (isSlamAtLoad({ creatures, brands, cap }) ? 1 : 0),
                creatures,
                brands,
            });
        }
}

/** The measures a full room's row reads, which both timelines read alike:
 *  the sieges being fought, the night creatures standing and those the
 *  running nights hold against the alive bound, the Deep's shades and its
 *  living bodies, the bells waiting on the bound, the defenders sealed, and
 *  the holds that fell back to a home's own night or found no clear
 *  point. */
const rowMeasures: SceneTimeline["measures"] = {
    sieges: { kind: MeasureKind.Gauge, read: readRunningSieges },
    creatures: {
        kind: MeasureKind.Gauge,
        read: (world) => world.query(creatures).length,
    },
    alive: { kind: MeasureKind.Gauge, read: readSiegesAlive },
    deepShades: { kind: MeasureKind.Gauge, read: countDeepShades },
    deepBodies: { kind: MeasureKind.Gauge, read: countDeepBodies },
    bellWaits: { kind: MeasureKind.Gauge, read: readBellWaits },
    enrolled: { kind: MeasureKind.Gauge, read: readEnrolled },
    landingFallbacks: {
        kind: MeasureKind.Counter,
        read: readLandingFallbacks,
    },
    landingMisses: { kind: MeasureKind.Counter, read: readLandingMisses },
};

/** What a run of the bench records: the sieges being fought, the siege
 *  creatures, the watchers and the Deep's shades standing, the Deep's
 *  camps by band, the crowd at its emptied camps' last kills, the hunters
 *  apart from their party, the Interacts and the coals lying, and the
 *  deepest wave. */
const gaugeTimeline: SceneTimeline = {
    measures: {
        ...rowMeasures,
        watchers: {
            kind: MeasureKind.Gauge,
            read: (world) =>
                world
                    .query(shades)
                    .filter(
                        (shade) =>
                            shade.get(ShadeTrait)?.kind === ShadeKind.Watcher,
                    ).length,
        },
        //  Every Interact costs the room a sphere query a step, and the
        //  Deep's lying coals are most of them, so a row reads how many
        //  coals the bots left beside the step's cost.
        interacts: {
            kind: MeasureKind.Gauge,
            read: (world) => world.query(interactables).length,
        },
        coals: {
            kind: MeasureKind.Gauge,
            read: (world) => world.query(lyingCoals).length,
        },
        //  The Pine's bots standing at a drop the bench keeps, which
        //  `BENCH_EMBER_RUNNERS` names, so a row shows the option ran.
        emberRunners: {
            kind: MeasureKind.Gauge,
            read: countEmberRunners,
        },
        ...readBandMeasures(),
        //  The faster refill's wait reads this crowd, so a row shows
        //  whether its camps were cleared alone or by a group.
        deepCrowd: {
            kind: MeasureKind.Gauge,
            read: readEmptiedCrowd,
        },
        //  What a player meets of the Deep, the guard of a change to the
        //  ceilings: the mean of each player's standing camps within notice,
        //  and the Deep's shades chasing a player.
        deepCoverage: {
            kind: MeasureKind.Gauge,
            read: (world) => {
                const { nearby, players } = readDeepEncounters(world);
                return players === 0 ? 0 : nearby / players;
            },
        },
        deepChasing: {
            kind: MeasureKind.Gauge,
            read: (world) => readDeepEncounters(world).chasing,
        },
        //  Per player, since a mean can hide one player left with none:
        //  the share of players with no camp in notice, and the share a
        //  Deep shade chases.
        deepBare: {
            kind: MeasureKind.Gauge,
            read: (world) => {
                const { bare, players } = readDeepEncounters(world);
                return players === 0 ? 0 : bare / players;
            },
        },
        deepHunted: {
            kind: MeasureKind.Gauge,
            read: (world) => {
                const { hunted, players } = readDeepEncounters(world);
                return players === 0 ? 0 : hunted / players;
            },
        },
        //  So a party row shows its parties held together.
        partyApart: {
            kind: MeasureKind.Gauge,
            read: (world) => countPartyApart(world, readDeepPartyForGauge),
        },
        //  The shots the room judged and their hits, so a row with the
        //  bench's gun reads the rate it fired at.
        shotsJudged: {
            kind: MeasureKind.Counter,
            read: (world) => readShotTally(world).shots,
        },
        shotHits: {
            kind: MeasureKind.Counter,
            read: (world) => readShotTally(world).hits,
        },
        //  Of those, the hits on a creature's head, so a row reads how many
        //  shots a kill took to the head and how many to the body.
        weakSpotHits: {
            kind: MeasureKind.Counter,
            read: (world) => readShotTally(world).weakSpotHits,
        },
        //  The world's total: the Deep's, the sieges' and the watchers'.
        shades: {
            kind: MeasureKind.Gauge,
            read: (world) => world.query(shades).length,
        },
        wave: {
            kind: MeasureKind.Gauge,
            read: (world) =>
                Math.max(
                    0,
                    ...world
                        .query(fought)
                        .map((siege) => siege.get(SiegeTrait)?.wave ?? 0),
                ),
        },
        //  The Pine's event, which `sieges`, `creatures` and `wave` count
        //  among the rest: its wave while it runs, 0 in its gather or with
        //  none, and its creatures standing.
        pineWave: {
            kind: MeasureKind.Gauge,
            read: (world) => {
                const siege = findPineSiege(world);
                return siege && isRunning(siege)
                    ? (siege.get(SiegeTrait)?.wave ?? 0)
                    : 0;
            },
        },
        pineCreatures: {
            kind: MeasureKind.Gauge,
            read: (world) => readSiegeCensus(world).pine,
        },
        //  The steps the Pine's event stood in a wave, whose rise over a
        //  window against its ticks is the window's share in a wave; and
        //  the waves opened and the events ended held, which a looped Pine
        //  raises.
        //  The sieges the bench rang that stand quiet for more than a step,
        //  ended or never called: above 0 at any point of a window, the
        //  window did not hold every siege it rang fighting.
        siegesQuiet: {
            kind: MeasureKind.Gauge,
            read: (world) => quietCensuses.get(world)?.long ?? 0,
        },
        //  The home sieges a loop called again once their own ended.
        homeLoops: {
            kind: MeasureKind.Counter,
            read: (world) => homeLoops.get(world) ?? 0,
        },
        pineWaveSteps: {
            kind: MeasureKind.Counter,
            read: (world) => readPineTally(world).waveSteps,
        },
        pineWaves: {
            kind: MeasureKind.Counter,
            read: (world) => readPineTally(world).waves,
        },
        pineHeld: {
            kind: MeasureKind.Counter,
            read: (world) => readPineTally(world).held,
        },
        //  The throwers and the heavies among every night's creatures, so
        //  a row reads its creatures by kind beside `creatures`.
        casters: {
            kind: MeasureKind.Gauge,
            read: (world) => readSiegeCensus(world).casters,
        },
        breakers: {
            kind: MeasureKind.Gauge,
            read: (world) => readSiegeCensus(world).breakers,
        },
        //  The Pine's boss, 1 while it stands, its kneels begun while it
        //  stands, and the projectiles in flight, the throwers' brands, so
        //  a row reads the boss's phase and the shots in the air.
        pineBoss: {
            kind: MeasureKind.Gauge,
            read: (world) =>
                (findPineBoss(world)?.get(HealthTrait)?.current ?? 0) > 0
                    ? 1
                    : 0,
        },
        pineBossKneels: {
            kind: MeasureKind.Gauge,
            read: (world) => {
                const boss = findPineBoss(world);
                return (boss?.get(HealthTrait)?.current ?? 0) > 0
                    ? (boss?.get(PineBossTrait)?.kneels ?? 0)
                    : 0;
            },
        },
        projectiles: {
            kind: MeasureKind.Gauge,
            read: countBrands,
        },
        //  The slams the boss released, those at the Pine's heaviest, whose
        //  rises over a window are its own releases, and the Pine's living
        //  creatures and the brands on the last release's step, which a
        //  window opens on from the release before it.
        pineSlams: {
            kind: MeasureKind.Counter,
            read: (world) => readSlamTally(world).slams,
        },
        pineSlamsAtLoad: {
            kind: MeasureKind.Counter,
            read: (world) => readSlamTally(world).atLoad,
        },
        pineSlamCreatures: {
            kind: MeasureKind.Gauge,
            read: (world) => readSlamTally(world).creatures,
        },
        pineSlamBrands: {
            kind: MeasureKind.Gauge,
            read: (world) => readSlamTally(world).brands,
        },
    },
    parts: ["wave"],
};

/** The seconds of the world's clock between two reads of a lean gauge. */
export const leanSampleSeconds = 5;

//  Each world's lean reads, by gauge: the second it was read and what it
//  read, which stands until `leanSampleSeconds` pass.
const leanReads = new WeakMap<World, Map<string, [number, TimelineValue]>>();

/** `read`, as gauge `name`, read again only once `leanSampleSeconds` of
 *  the world's clock have passed: the room reads its timeline each step. */
function readEvery(name: string, read: (world: World) => TimelineValue) {
    return (world: World) => {
        const now = readUnixSeconds(world);
        let reads = leanReads.get(world);
        if (!reads) leanReads.set(world, (reads = new Map()));
        const last = reads.get(name);
        if (last && now - last[0] < leanSampleSeconds) return last[1];
        const value = read(world);
        reads.set(name, [now, value]);
        return value;
    };
}

const bellWaits = createQuery(BellWaitTrait);

/** The sieges being fought. */
function readRunningSieges(world: World) {
    let running = 0;
    readEach(world, fought, (_, siege) => {
        if (isRunning(siege)) running++;
    });
    return running;
}

/** The defenders the bells listed on the sieges being fought, so a row
 *  shows whether every bot stood at its post in time. */
function readEnrolled(world: World) {
    let sealed = 0;
    readEach(world, fought, (_, siege) => {
        if (isRunning(siege)) sealed += readSealedAccounts(siege).length;
    });
    return sealed;
}

/** The creatures the running nights hold against the room's bound: each
 *  home night's own count of its standing creatures, and the Pine's
 *  living creatures, which its event counts as it brings them out and
 *  keeps on no record. */
function readSiegesAlive(world: World) {
    let alive = 0;
    let pineEvent: Entity | undefined;
    readEach(world, fought, ([record], siege) => {
        if (!isRunning(siege)) return;
        if (isPineSiege(siege)) pineEvent = siege;
        else alive += record.alive;
    });
    if (pineEvent) alive += countLivePine(world, pineEvent);
    return alive;
}

/** The bells waiting on the night's alive bound. */
function readBellWaits(world: World) {
    return world.query(bellWaits).length;
}

/** The holds that fell back to a home's own night. */
function readLandingFallbacks(world: World) {
    return readLandingTally(world).fallbacks;
}

/** The holds that found no clear point. */
function readLandingMisses(world: World) {
    return readLandingTally(world).misses;
}

/** What a lean row records, `BENCH_GAUGES=0`'s: the full room's row
 *  measures, each gauge read once every `leanSampleSeconds` and each
 *  counter every step, so a rise lands in the window of its own step. */
export const leanTimeline: SceneTimeline = {
    measures: Object.fromEntries(
        Object.entries(rowMeasures).map(([name, measure]) => [
            name,
            measure.kind === MeasureKind.Gauge
                ? { ...measure, read: readEvery(name, measure.read) }
                : measure,
        ]),
    ),
};

/** The bench's timeline: every gauge, or the lean few where
 *  `BENCH_GAUGES=0` asks. A room refuses any other value, as
 *  `areBenchGaugesOn` does, so a mistyped switch never publishes a row.
 *  A player's page loads it with the game, so there any other value reads
 *  every gauge, and only a bench refuses it. */
export function pickTimeline(): SceneTimeline {
    const setting = readSceneSetting("benchGauges", "BENCH_GAUGES");
    const isLean = setting?.isAddress
        ? setting.value === "0"
        : !areBenchGaugesOn();
    const picked = isLean ? leanTimeline : gaugeTimeline;
    if (readSceneSetting("benchHomesFirst", "BENCH_HOMES_FIRST")?.value !== "1")
        return picked;
    //  A row of the homes rung first quotes the places it held, which a
    //  passing run's printed lines never reach.
    return {
        ...picked,
        measures: {
            ...picked.measures,
            heldPlaces: {
                kind: MeasureKind.Gauge,
                read: isLean
                    ? readEvery("heldPlaces", readHeldPlaces)
                    : readHeldPlaces,
            },
            fieldedPlaces: {
                kind: MeasureKind.Gauge,
                read: isLean
                    ? readEvery("fieldedPlaces", readFieldedPlaces)
                    : readFieldedPlaces,
            },
            //  The opening is usually in the settling, which a window's
            //  peaks leave out, so these two read the opening's count and
            //  the run's most fielded on.
            pineOpenHeld: { kind: MeasureKind.Gauge, read: readOpeningHeld },
            fieldedMost: { kind: MeasureKind.Gauge, read: readFieldedMost },
        },
    };
}

/** The bench's timeline, picked as the room loads its scene. */
export const timeline = pickTimeline();

/** The siege view's crowd, for a look shot and a timing pair: list it
 *  after the night's plugin, as a scene's bench setting asks. */
export const shadeBench = definePlugin(
    (
        options: ShadeBenchOptions = {
            count: 0,
            elites: 0,
            lineup: 0,
            lineupMoves: standingLineup,
            ranges: null,
            afterSeconds: 0,
            from: { x: 0, z: 0 },
            facing: 0,
        },
    ) => ({
        name: "shade-bench",
        options: { ...options },
        description:
            "Stands a siege's crowd of shades and elites down the spawn's view, walking in on its lantern.",
        systems: [
            defineSystem({
                name: "standShades",
                phase: Phase.Rules,
                description:
                    "Spawns the crowd once the spawn's lantern stands, and never again.",
                run: (step) => standShades(step, options),
            }),
        ],
    }),
);
