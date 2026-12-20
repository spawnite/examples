import {
    addOrSetTrait,
    createQuery,
    DamagedEvent,
    DamageRefusedEvent,
    emitEvent,
    findCharacter,
    findCharacterPlayer,
    HealthTrait,
    NavMeshInvokerTrait,
    readEach,
    readEvents,
    readField,
    readGameSeconds,
    readGameSecondsAfter,
    readPlayerId,
    readPlayers,
    readSecondsUntil,
    readUnixSeconds,
    ReadOnly,
    Relevance,
    removeTrait,
    setTrait,
    spawn,
    type AuthoritativeStep,
    type DeepReadonly,
    type EmittedEvent,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { InventoryTrait } from "@spawnite/engine/inventory";
import { cutHomeNights } from "../night/admission";
import { dawnSeconds } from "../night/clock";
import type { LightField } from "../night/dark";
import { SpawnCheck, readGroundHeight, spawnFloorReach } from "../night/ground";
import { readActivityWindow } from "../night/activity";
import { ShadeKind } from "../night/shades";
import {
    countThreatsLeft,
    isGapAfter,
    markPlaceFreed,
    noteStreamRelease,
    readStreamRelease,
} from "../night/stream";
import {
    destroySiege,
    endSiege,
    isRunning,
    noteActive,
    notePineClosingDamage,
    SiegeAccess,
    SiegeRosterTrait,
    SiegeShadeTrait,
    SiegeStage,
    isSameSiegeRecord,
    SiegeTrait,
    spawnSiegeCreature,
    type Activity,
    type SiegeAnchor,
} from "../night/siege";
import { RosterRefusal } from "../night/roster";
import { gameValley } from "../lantern/valley";
import {
    findPinePost,
    isPlayerInPlaza,
    keepEventRecord,
    keepPostPrompt,
    PineBellTrait,
    restBell,
    ringBell,
    standPinePost,
    takeRings,
    type PineActivity,
    type PineEventRecord,
} from "./bell";
import {
    PineEndedEvent,
    PineEventTrait,
    PineJoinHintEvent,
    PineOpeningTrait,
    PinePlazaTrait,
    PineBossTrait,
    PineReapPendingTrait,
    WardenMeter,
} from "./eventTrait";
import { isInPineFight, keepPineFighters } from "./reach";
import { keepLatePineFalls } from "./fight";
import {
    bringOutBoss,
    callPineBoss,
    fellPineBoss,
    findPineBoss,
    isBossDue,
    PineKnobsTrait,
    raiseKneelingBoss,
    stepPineBoss,
} from "./boss";
import { pineBossKnobs, readKneelNeed, readStaggerNeed } from "./bossRules";
import {
    composePineWave,
    countAtRestart,
    countPine,
    gatherSeconds,
    PineEnd,
    pineDeadlineSeconds,
    pineHealth,
    pineRoadOrder,
    pineSpawnBand,
    pineWard,
    pineWaves,
    readBestFire,
    readHeavyHealth,
    readPineFlame,
    readPineOpening,
    readPineRoads,
    readStreamHealth,
    readPineStreamPace,
    rescaleFlame,
    timedWaves,
} from "./rules";

//  The Pine's event on the room, as the home night's ward fights it: the
//  bell at its post calls a siege whose anchor is the Pine, the world
//  gathers 8 min, and three timed waves come down the valley's roads. The
//  Warden then rises at the tree for the last round, two more waves, and
//  holding the last wins the event. The
//  siege's own code tends its creatures, their channels and blows, the
//  embers and the flame; this file runs the event's clock, its counting,
//  its waves and its ends, and the bell's record (K-3, K-4, R3-2, N3-01,
//  N3-02, N3-04, M-7, M-41).

const pineSieges = createQuery(PineEventTrait, SiegeTrait);
const plazas = createQuery(PinePlazaTrait);

// The spawn check reads a square without requesting tiles. Cover its
// farthest corner on every road, even when all defenders hold one gate.
const pineNavigationRadius = pineSpawnBand.to + Math.SQRT2 * spawnFloorReach;

/** The Pine's event now, running or drawing its dark back after its end;
 *  undefined for none. On the room or a page. */
export const findPineSiege = (world: World): Entity | undefined =>
    world.queryFirst(pineSieges);

/** Whether the Pine's event runs now: from the ring to its end. */
export function isPineRunning(world: World) {
    const siege = findPineSiege(world);
    return siege ? isRunning(siege) : false;
}

/** What the siege fights round at the Pine: a ward centred on the trunk,
 *  the post its anchor's entity. It has no tank, group, level or rise. */
export function readPineAnchor(world: World, post: Entity): SiegeAnchor {
    const { x, z } = gameValley.pine;
    return {
        entity: post,
        x,
        y: readGroundHeight(world, x, z),
        z,
        radius: pineWard.radius.start,
        level: 1,
    };
}

/** Radians from +x toward +z of lane `lane`'s road, `pineRoadOrder`'s. */
export function readRoadBearing(lane: number) {
    const bearings = gameValley.roadBearings;
    const road = pineRoadOrder[lane % pineRoadOrder.length] % bearings.length;
    return bearings[road];
}

/** Calls the Pine's event, rung by `ringer`: the world gathers
 *  `gatherSeconds`, and the bell's record keeps the ringer's wait and an
 *  empty event. */
export function callPine(
    step: AuthoritativeStep,
    post: Entity,
    ringer: PlayerEntity | null,
) {
    const anchor = readPineAnchor(step.world, post);
    const flame = readPineFlame(1);
    const siege = spawn(step, {
        position: [anchor.x, anchor.y, anchor.z],
        //  Every page holds it, as a home's siege, for the status block.
        relevance: Relevance.Always,
        traits: [
            SiegeTrait({
                lantern: post,
                night: 0,
                level: 1,
                stage: SiegeStage.Ready,
                access: SiegeAccess.Open,
                stageEndAtSeconds: readGameSecondsAfter(step, gatherSeconds),
                waves: timedWaves,
                sealedRoster: null,
                flame,
                fullFlame: flame,
                rungAtSeconds: readUnixSeconds(step),
            }),
            SiegeRosterTrait({
                activity: {},
                staker: ringer ? readPlayerId(ringer) : "",
            }),
            PineEventTrait({}),
            NavMeshInvokerTrait({
                generationRadius: pineNavigationRadius,
                removalRadius: pineNavigationRadius,
            }),
        ],
    });
    ringBell(step, post, ringer ? readPlayerId(ringer) : "");
    console.info(
        `The Pine's bell rang${ringer ? ` by ${readPlayerId(ringer)}` : ""}. Gathering for ${gatherSeconds} s.`,
    );
    return siege;
}

/** Each player's windows of activity in `siege`, as its roster marks
 *  them, written into `into`. */
function readWindows(siege: Entity, into: Record<string, number>) {
    for (const account in into) delete into[account];
    const activity = siege.get(SiegeRosterTrait)?.activity ?? {};
    for (const account in activity) into[account] = activity[account].waves;
    return into;
}
const windows: Record<string, number> = {};

/** The window, from 0 at the first wave, `siege` stands in now. */
function readWindowNow(step: AuthoritativeStep, siege: Entity) {
    const firstWave = siege.get(PineEventTrait)?.firstWaveAtSeconds ?? -1;
    return readActivityWindow(firstWave, readGameSeconds(step));
}

/** The players counted now (K-4): those active in this 30 s window or the
 *  one before. */
export function readPineCounted(step: AuthoritativeStep, siege: Entity) {
    return countPine(readWindows(siege, windows), readWindowNow(step, siege));
}

/** Each counted player's best sustained fire, from the guns in their
 *  bag (K-1). */
export function readCountedFires(world: World, counted: readonly string[]) {
    const fires: number[] = [];
    for (const player of readPlayers(world)) {
        if (!counted.includes(readPlayerId(player))) continue;
        const stacks = findCharacter(world, player)?.get(
            InventoryTrait,
        )?.stacks;
        fires.push(
            readBestFire((stacks ?? []).map((stack) => stack?.item ?? "")),
        );
    }
    return fires;
}

/** Opens the next timed stage for `counted`, with its own pace and
 *  roster count. Scaling keeps the flame's fraction. */
function openPineWave(
    step: AuthoritativeStep,
    siege: Entity,
    counted: readonly string[],
) {
    const record = siege.get(SiegeTrait);
    const pine = siege.get(PineEventTrait);
    if (!record || !pine) return;
    const players = counted.length;
    const wave = record.wave + 1;
    const plan = composePineWave(
        wave,
        players,
        siege.get(PineKnobsTrait)?.commonsMost,
    );
    const roads = readPineRoads(players);
    const fullFlame = readPineFlame(players);
    const threatsPlanned =
        plan.biters + plan.runners + plan.throwers + plan.heavies;
    const pace = readPineStreamPace(
        wave,
        plan.commons + threatsPlanned,
        readOpening(siege),
        plan.commons,
    );
    setTrait(step, siege, SiegeTrait, {
        ...record,
        stage: SiegeStage.Wave,
        wave,
        waves: pineWaves,
        defenders: players,
        lanes: roads,
        fullFlame,
        flame: rescaleFlame(record.flame, record.fullFlame, fullFlame),
        huntersPlanned: plan.commons,
        shadesLeft: plan.commons,
        bitersLeft: plan.biters,
        runnersPlanned: plan.runners,
        runnersLeft: plan.runners,
        castersLeft: plan.throwers,
        breakersLeft: plan.heavies,
        threatsPlanned,
        nextShadeLane: 0,
        nextRunnerLane: 0,
        nextCasterLane: 0,
        nextBreakerLane: 0,
        spawnAtSeconds: 0,
        releaseAtSeconds: readGameSecondsAfter(step, pace.cadenceSeconds),
        isCapHeld: false,
        threatAtSeconds: -1,
    });
    setTrait(step, siege, PineEventTrait, {
        ...pine,
        spawnEndsAtSeconds: pine.deadlineAtSeconds,
        heavyHealth: readHeavyHealth(
            readCountedFires(step.world, counted),
            roads,
        ),
        firstRoad: 0,
    });
    console.info(
        `The Pine's wave ${wave} of ${pineWaves} opens for ${players} counted on ${countOf(roads, "road")}: ${countOf(plan.commons, "hunter")}, ${countOf(plan.biters, "flame-biter")}, ${countOf(plan.runners, "runner")}, ${countOf(plan.throwers, "thrower")}, ${countOf(plan.heavies, "heavy", "heavies")}.`,
    );
}

/** `count` and its noun, plural where it is not 1, for the room's log. */
const countOf = (count: number, noun: string, plural = `${noun}s`) =>
    `${count} ${count === 1 ? noun : plural}`;

/** Recounts `siege` for `counted` as the Warden is called, and keeps the
 *  existing roads and flame, including the flame's fraction. A new road
 *  takes the rest of the wave's spawns, and a heavy already standing keeps
 *  its health (K-4). */
export function recountPine(
    step: AuthoritativeStep,
    siege: Entity,
    counted: readonly string[],
) {
    const record = siege.get(SiegeTrait);
    const pine = siege.get(PineEventTrait);
    if (!record || !pine) return;
    const players = counted.length;
    const roads = readPineRoads(players);
    const fullFlame = readPineFlame(players);
    setTrait(step, siege, SiegeTrait, {
        ...record,
        defenders: players,
        lanes: roads,
        fullFlame,
        flame: rescaleFlame(record.flame, record.fullFlame, fullFlame),
    });
    setTrait(step, siege, PineEventTrait, {
        ...pine,
        heavyHealth: readHeavyHealth(
            readCountedFires(step.world, counted),
            roads,
        ),
        firstRoad: roads > record.lanes ? record.lanes : pine.firstRoad,
    });
}

/** Everyone in the fight's dark now, by account. */
export function readPineFighters(world: World, siege: Entity) {
    const accounts: string[] = [];
    for (const player of readPlayers(world)) {
        const character = findCharacter(world, player);
        if (character && isInPineFight(siege, character))
            accounts.push(readPlayerId(player));
    }
    return accounts;
}

/** The accounts that size a stage at its opening: everyone in the
 *  fight's dark, and everyone the activity count holds. The activity
 *  count alone would shrink a crowd that a scarce stream left nothing to
 *  hit, and the dark alone would open a stage for nobody when its
 *  fighters step out as the gap ends. */
export function readPineStageCrowd(step: AuthoritativeStep, siege: Entity) {
    const crowd = readPineFighters(step.world, siege);
    for (const account of readPineCounted(step, siege))
        if (!crowd.includes(account)) crowd.push(account);
    return crowd;
}

/** The players in the plaza now, by account. */
function readPlazaAccounts(world: World) {
    const accounts: string[] = [];
    for (const player of readPlayers(world))
        if (isPlayerInPlaza(world, player)) accounts.push(readPlayerId(player));
    return accounts;
}

/** Opens the first wave for everyone in the plaza, whatever the room
 *  holds, or calls the event off where nobody stands there (M-7). Running
 *  home nights that leave its share no room under the bound take the cut,
 *  `cutHomeNights`, and from here to its end the fight holds the bells. */
export function openFirstPineWave(
    step: AuthoritativeStep,
    siege: Entity,
    post: Entity,
) {
    const crowd = readPlazaAccounts(step.world);
    if (crowd.length === 0) {
        endPine(step, siege, post, PineEnd.CalledOff, []);
        return;
    }
    const pine = siege.get(PineEventTrait);
    if (!pine) return;
    cutHomeNights(step);
    setTrait(step, siege, PineEventTrait, {
        ...pine,
        firstWaveAtSeconds: readGameSeconds(step),
        deadlineAtSeconds: readGameSecondsAfter(step, pineDeadlineSeconds),
    });
    const knobs = siege.get(PineKnobsTrait);
    const fireSeconds = knobs?.streamFireSeconds ?? 0;
    addOrSetTrait(step, siege, PineOpeningTrait, {
        opening: readPineOpening(
            crowd.length,
            knobs?.openingPerPlayers,
            knobs?.openingMost,
        ),
        streamHealth:
            fireSeconds > 0
                ? readStreamHealth(
                      readCountedFires(step.world, crowd),
                      readPineRoads(crowd.length),
                      fireSeconds,
                  )
                : 0,
    });
    openPineWave(step, siege, crowd);
}

/** A stream common's health, fixed at the first wave: the tier's by
 *  default. */
const readCommonHealth = (siege: Entity) =>
    siege.get(PineOpeningTrait)?.streamHealth || pineHealth.common;

/** Each stage's opening, fixed at the first wave. */
const readOpening = (siege: Entity) =>
    siege.get(PineOpeningTrait)?.opening ?? readPineOpening(1);

/** Ends `siege` at `end`: its creatures come apart, the Warden dying on a
 *  win as the killed do, its dark draws back over a dawn, the bell rests,
 *  and the end is emitted with the timed waves cleared and the players
 *  counted, for the pay. */
export function endPine(
    step: AuthoritativeStep,
    siege: Entity,
    post: Entity,
    end: PineEnd,
    counted: readonly string[],
) {
    const pine = siege.get(PineEventTrait);
    if (!pine) return;
    // The siege stays through dawn to draw the retreating dark.
    removeTrait(step, siege, NavMeshInvokerTrait);
    if (end === PineEnd.Held) fellPineBoss(step);
    const isReapPending = endSiege(
        step,
        siege,
        end === PineEnd.Held
            ? SiegeStage.Held
            : end === PineEnd.CalledOff
              ? SiegeStage.Retreat
              : SiegeStage.Lost,
        { preserveFallen: true },
    );
    if (isReapPending) addOrSetTrait(step, siege, PineReapPendingTrait);
    setTrait(step, siege, PineEventTrait, {
        ...pine,
        end,
        endedAtSeconds: readGameSeconds(step),
        spawnEndsAtSeconds: -1,
        bossArrivesAtSeconds: -1,
    });
    emitEvent(
        step,
        PineEndedEvent,
        {
            end,
            wavesDone: pine.wavesDone,
            counted: [...counted],
            windows: { ...readWindows(siege, windows) },
        },
        { entity: siege },
    );
    restBell(step, post, end);
    console.info(
        `The Pine's event ended ${end} after ${countOf(pine.wavesDone, "cleared wave")}, ${counted.length} counted.`,
    );
}

//  Each step's living creatures of the event, and the elites among them.
const pineCreatures = createQuery(ReadOnly(SiegeShadeTrait));
const living = { all: 0 };

/** Counts the creatures `siege` brought out that still stand. */
function countLiving(world: World, siege: Entity) {
    living.all = 0;
    readEach(world, pineCreatures, ([creature]) => {
        if (creature.siege === siege) living.all++;
    });
    return living.all;
}

/** Counts the creatures `siege` brought out with health left, but its
 *  Warden, so a wave falls on the step its last creature does, a late
 *  shot's hit step included, not as the body goes. */
function countStanding(world: World, siege: Entity) {
    let standing = 0;
    readEach(world, pineCreatures, ([creature], entity) => {
        if (
            creature.siege === siege &&
            !entity.has(PineBossTrait) &&
            (entity.get(HealthTrait)?.current ?? 0) > 0
        )
            standing++;
    });
    return standing;
}

/** Releases the Pine's due creatures down its roads using the shared
 *  stream clock and the room's birth budget. */
function bringOutPine(
    step: AuthoritativeStep,
    siege: Entity,
    anchor: SiegeAnchor,
    field: LightField,
    cap: number,
) {
    const record = siege.get(SiegeTrait);
    const pine = siege.get(PineEventTrait);
    if (!record || !pine || readSecondsUntil(step, record.spawnAtSeconds) > 0)
        return;
    let alive = countLiving(step.world, siege);
    //  The channel finishes at the tree before any reinforcements arrive.
    if (isBossDue(siege) && alive < cap) {
        const spawned = bringOutRisingBoss(step, siege, anchor);
        if (spawned !== SpawnCheck.Clear) {
            if (spawned === SpawnCheck.Blocked)
                setTrait(step, siege, SiegeTrait, {
                    ...record,
                    spawnAtSeconds: readGameSecondsAfter(step, 0.5),
                });
            return;
        }
        alive++;
    }
    const next = { ...(siege.get(SiegeTrait) ?? record) };
    const firstRoad = Math.min(pine.firstRoad, next.lanes - 1);
    const newRoads = Math.max(next.lanes - firstRoad, 1);
    const pace = readPineStreamPace(
        next.wave,
        next.huntersPlanned + next.threatsPlanned,
        readOpening(siege),
        next.huntersPlanned,
    );
    next.aliveCap = cap;
    next.eliteCap = cap;
    const now = readGameSeconds(step);
    while (true) {
        const release = readStreamRelease(next, pace, now, alive, 0);
        if (!release || alive >= cap) break;
        markPlaceFreed(next, now);
        const kind =
            release === "breaker"
                ? ShadeKind.Breaker
                : release === "caster"
                  ? ShadeKind.Caster
                  : ShadeKind.Shade;
        const isRunner = release === "runner";
        const isFlameBiter = release === "biter";
        const laneField =
            kind === ShadeKind.Breaker
                ? "nextBreakerLane"
                : kind === ShadeKind.Caster
                  ? "nextCasterLane"
                  : isRunner || isFlameBiter
                    ? "nextRunnerLane"
                    : "nextShadeLane";
        const lane = firstRoad + (next[laneField] % newRoads);
        const spawned = spawnSiegeCreature(step, siege, anchor, field, {
            kind,
            lane,
            angle: readRoadBearing(lane),
            isRunner,
            isFlameBiter,
            health:
                kind === ShadeKind.Breaker
                    ? pine.heavyHealth
                    : kind === ShadeKind.Caster
                      ? pineHealth.thrower
                      : isRunner
                        ? undefined
                        : readCommonHealth(siege),
            from: pineSpawnBand.from,
            to: pineSpawnBand.to,
        });
        if (spawned !== SpawnCheck.Clear) {
            if (spawned === SpawnCheck.Blocked)
                next.spawnAtSeconds = readGameSecondsAfter(step, 0.5);
            break;
        }
        if (release !== "opening") next.releaseAtSeconds = now;
        noteStreamRelease(next, pace, release);
        if (
            release !== "opening" &&
            release !== "hunter" &&
            isGapAfter(release)
        )
            next.threatAtSeconds = readGameSecondsAfter(
                step,
                pace.threatGapSeconds,
            );
        next[laneField]++;
        alive++;
    }
    next.alive = alive;
    if (!isSameSiegeRecord(record, next))
        setTrait(step, siege, SiegeTrait, next);
}

/** What `advancePine` reads beside the step. */
export interface AdvancePineOptions {
    field: LightField;
    /** The creatures the room's load leaves the event alive at once
     *  (K-3). */
    aliveCap: number;
}

interface KeptActivity {
    siege: Entity;
    roster: Readonly<Record<string, DeepReadonly<Activity>>> | undefined;
    event: DeepReadonly<PineEventRecord> | null | undefined;
}

const keptActivity = new WeakMap<World, KeptActivity>();

interface JoinHints {
    siege: Entity;
    told: Set<string>;
}

const joinHints = new WeakMap<World, JoinHints>();

/** Sends the offer's instruction to the shooter alone, once per event. */
function noteJoinHints(step: AuthoritativeStep, siege: Entity) {
    for (const { entity, record } of readEvents(step, DamageRefusedEvent)) {
        const player = record.instigatorPlayer;
        if (
            record.reason !== RosterRefusal.OutsidePineFight ||
            !player ||
            entity?.get(SiegeShadeTrait)?.siege !== siege
        )
            continue;
        let hints = joinHints.get(step.world);
        if (hints?.siege !== siege) {
            hints = { siege, told: new Set() };
            joinHints.set(step.world, hints);
        }
        const account = readPlayerId(player);
        if (hints.told.has(account)) continue;
        hints.told.add(account);
        emitEvent(step, PineJoinHintEvent, { entity: player, to: player });
    }
}

/** Opens the Pine's first wave on the step its gather ends, before the
 *  step takes the homes' rings, so no ring or offer of that step starts a
 *  night beside the opening. The night's step calls it first. */
export function openDuePineWave(step: AuthoritativeStep) {
    const siege = findPineSiege(step.world);
    const record = siege?.get(SiegeTrait);
    const pine = siege?.get(PineEventTrait);
    const post = findPinePost(step.world);
    if (
        !siege ||
        !record ||
        !post ||
        pine?.end !== "" ||
        record.stage !== SiegeStage.Ready ||
        readSecondsUntil(step, record.stageEndAtSeconds) > 0
    )
        return;
    openFirstPineWave(step, siege, post);
}

/** The Pine's event's step: stands the post, settles an event a restart
 *  met, takes a ring, and runs the gather, the waves and the ends. */
export function advancePine(
    step: AuthoritativeStep,
    { field, aliveCap }: AdvancePineOptions,
) {
    if (!step.world.queryFirst(plazas)) return;
    const post = standPinePost(step);
    let siege = findPineSiege(step.world);
    if (!siege) settleRestart(step, post);
    const isLive = siege ? isRunning(siege) : false;
    keepPostPrompt(step, post, isLive);
    const ringer = takeRings(step, post, isLive);
    if (ringer && !siege) siege = callPine(step, post, ringer);
    if (!siege) return;
    const record = siege.get(SiegeTrait);
    const pine = siege.get(PineEventTrait);
    if (!record || !pine) return;
    if (pine.end !== "") {
        //  Its dark draws back over a dawn, then it goes.
        if (readGameSeconds(step) - pine.endedAtSeconds >= dawnSeconds)
            destroySiege(step, siege);
        return;
    }
    const counted = () => readPineCounted(step, siege);
    if (record.stage === SiegeStage.Ready) {
        //  A siege called on this step's ring gathers; the night's step
        //  opens a gathered first wave before the rings, `openDuePineWave`.
        if (readSecondsUntil(step, record.stageEndAtSeconds) === 0)
            openFirstPineWave(step, siege, post);
        return;
    }
    //  The step that opened the first wave read the light before its dark
    //  stood, so its creatures come out from the next.
    if (pine.firstWaveAtSeconds === readGameSeconds(step)) return;
    keepPineFighters(step, siege);
    noteJoinHints(step, siege);
    if (
        record.flame <= 0 ||
        readSecondsUntil(step, pine.deadlineAtSeconds) === 0
    ) {
        endPine(step, siege, post, PineEnd.Lost, counted());
        return;
    }
    keepActivity(step, siege, post, pine.wavesDone);
    const anchor = readPineAnchor(step.world, post);
    const boss = findPineBoss(step.world);
    if (record.stage === SiegeStage.Gap) {
        //  The Warden rises in the gap after the third wave, and stands
        //  through the gap before the last.
        if (isBossDue(siege)) bringOutRisingBoss(step, siege, anchor);
        if (boss) stepBoss(step, siege, anchor, boss);
        if (readSecondsUntil(step, record.stageEndAtSeconds) === 0)
            openPineWave(step, siege, readPineStageCrowd(step, siege));
        return;
    }
    if (record.stage !== SiegeStage.Wave) return;
    if (boss) stepBoss(step, siege, anchor, boss);
    //  The Warden's strike bites the flame, so both records are read again
    //  after it.
    const fight = siege.get(SiegeTrait);
    const event = siege.get(PineEventTrait);
    if (!fight || !event) return;
    //  A strike that empties the flame ends the event now, before an ember
    //  banked later in the step can fill it again.
    if (fight.flame <= 0) {
        endPine(step, siege, post, PineEnd.Lost, counted());
        return;
    }
    if (readSecondsUntil(step, event.spawnEndsAtSeconds) > 0)
        bringOutPine(step, siege, anchor, field, aliveCap);
    else if (fight.shadesLeft + countThreatsLeft(fight) > 0)
        //  The window closed: what is still to come never comes.
        setTrait(step, siege, SiegeTrait, {
            ...fight,
            shadesLeft: 0,
            bitersLeft: 0,
            runnersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
        });
    const now = siege.get(SiegeTrait);
    if (!now || !isWaveFallen(step.world, siege)) return;
    //  The last wave held wins the event.
    if (now.wave >= pineWaves) {
        finishHeldPine(step, siege, readEvents(step, DamagedEvent));
        return;
    }
    //  Held: every creature it admitted fell. The last round's waves
    //  count no timed wave of their own.
    const wavesDone = Math.min(event.wavesDone + 1, timedWaves);
    setTrait(step, siege, PineEventTrait, { ...event, wavesDone });
    keepActivity(step, siege, post, wavesDone);
    console.info(`The Pine's wave ${now.wave} of ${pineWaves} is held.`);
    //  A Warden that knelt through this wave rises in the gap.
    if (boss) raiseKneelingBoss(step, siege, boss);
    setTrait(step, siege, SiegeTrait, {
        ...now,
        stage: SiegeStage.Gap,
        wavesCleared: now.wave,
        stageEndAtSeconds: readGameSecondsAfter(
            step,
            pineWard.gapSeconds.start,
        ),
    });
    if (now.wave === timedWaves) {
        recountPine(step, siege, counted());
        callPineBoss(step, siege);
    }
}

/** Brings the Warden out at the tree once its channel ends, facing the
 *  nearest counted defender it sees, else out down the first road in
 *  use. */
function bringOutRisingBoss(
    step: AuthoritativeStep,
    siege: Entity,
    anchor: SiegeAnchor,
) {
    const accounts = readPineCounted(step, siege);
    const defenders: Entity[] = [];
    for (const player of readPlayers(step.world)) {
        if (!accounts.includes(readPlayerId(player))) continue;
        const character = findCharacter(step.world, player);
        if (character) defenders.push(character);
    }
    return bringOutBoss(step, siege, anchor, {
        defenders,
        roadBearing: readRoadBearing(0),
    });
}

/** Whether `siege`'s running wave has fallen: nothing left to come and
 *  none of its creatures standing but the Warden, who never falls to it. */
function isWaveFallen(world: World, siege: Entity) {
    const record = siege.get(SiegeTrait);
    if (!record || record.stage !== SiegeStage.Wave) return false;
    if (record.shadesLeft + countThreatsLeft(record) > 0) return false;
    return countStanding(world, siege) === 0;
}

/** Ends `siege` held where its last wave has fallen, on the step the last
 *  creature fell, a late shot's hit step included: lost instead where the
 *  flame is out or the deadline has come. The Warden falls with the rest.
 *  The closing step's hits in `lateStrikes` count first, since the field
 *  clears with the end. */
export function finishHeldPine(
    step: AuthoritativeStep,
    siege = findPineSiege(step.world),
    lateStrikes?: readonly EmittedEvent<typeof DamagedEvent>[],
) {
    const event = siege?.get(PineEventTrait);
    const record = siege?.get(SiegeTrait);
    if (
        !siege ||
        !record?.lantern ||
        !event ||
        event.end !== "" ||
        record.wave < pineWaves ||
        !isWaveFallen(step.world, siege)
    )
        return;
    if (lateStrikes) {
        const strikes = lateStrikes.filter(({ tick }) => tick === step.tick);
        notePineClosingActivity(step, siege, strikes);
        notePineClosingDamage(step, siege, strikes);
    }
    const end =
        record.flame <= 0 ||
        readSecondsUntil(step, event.deadlineAtSeconds) === 0
            ? PineEnd.Lost
            : PineEnd.Held;
    endPine(step, siege, record.lantern, end, readPineCounted(step, siege));
}

/** Finishes a projectile's hold and records falls on the final step. */
export function finishPineAfterProjectiles(step: AuthoritativeStep) {
    const siege = findPineSiege(step.world);
    if (!siege) return;
    finishHeldPine(step, siege, readEvents(step, DamagedEvent));
    keepLatePineFalls(step, siege);
}

/** Steps the Warden through the last round: its strikes and its meters,
 *  sized from the players counted as each meter stands. */
function stepBoss(
    step: AuthoritativeStep,
    siege: Entity,
    tree: SiegeAnchor,
    boss: Entity,
) {
    const knobs = siege.get(PineKnobsTrait);
    stepPineBoss(step, siege, boss, tree, {
        biteShare: knobs?.biteShare ?? pineBossKnobs.biteShare.start,
        readNeed: (meter) => {
            const fires = readCountedFires(
                step.world,
                readPineCounted(step, siege),
            );
            return meter === WardenMeter.Strike
                ? readStaggerNeed(fires, knobs?.staggerFireSeconds)
                : readKneelNeed(fires, knobs?.kneelFireSeconds);
        },
    });
}

/** Counts players on both sides of the closing step's hits before the end. */
function notePineClosingActivity(
    step: AuthoritativeStep,
    siege: Entity,
    strikes: readonly EmittedEvent<typeof DamagedEvent>[],
) {
    for (const { entity, record } of strikes) {
        if (!entity || record.healthTaken <= 0) continue;
        const struck = entity.get(SiegeShadeTrait)?.siege === siege;
        const player = struck
            ? record.instigatorPlayer
            : record.source?.get(SiegeShadeTrait)?.siege === siege
              ? findCharacterPlayer(step.world, entity)
              : null;
        const account = player && readPlayerId(player);
        if (account) noteActive(step, siege, account);
    }
}

/** Keeps the event's cleared waves and windows in the bell's record. */
function keepActivity(
    step: AuthoritativeStep,
    siege: Entity,
    post: Entity,
    wavesDone: number,
) {
    const event = readField(post, PineBellTrait, "event");
    if (!event) return;
    const roster = readField(siege, SiegeRosterTrait, "activity");
    const window = readWindowNow(step, siege);
    const kept = keptActivity.get(step.world);
    //  Roster writes replace the activity field. Check the bell too, so
    //  a restored or replaced record is brought up to date.
    if (
        kept?.siege === siege &&
        kept.roster === roster &&
        kept.event === event &&
        event.wavesDone === wavesDone &&
        event.window === window
    )
        return;

    const activity: Record<string, PineActivity> = {};
    if (roster)
        for (const account in roster)
            activity[account] = { windows: roster[account].waves };
    keepEventRecord(step, post, { wavesDone, window, activity });
    keptActivity.set(step.world, {
        siege,
        roster,
        event: readField(post, PineBellTrait, "event"),
    });
}

/** Settles an event the bell's record holds but no siege runs, as a
 *  restart leaves one: a loss by its cleared waves, counted by the window
 *  the record last kept and the one before, and the bell rests (M-41). */
function settleRestart(step: AuthoritativeStep, post: Entity) {
    const event = post.get(PineBellTrait)?.event;
    if (!event) return;
    const masks: Record<string, number> = {};
    for (const [account, { windows: mask }] of Object.entries(event.activity))
        masks[account] = mask;
    const counted = countAtRestart(masks, event.window);
    emitEvent(
        step,
        PineEndedEvent,
        {
            end: PineEnd.Restart,
            wavesDone: event.wavesDone,
            counted,
            windows: masks,
        },
        { entity: post },
    );
    restBell(step, post, PineEnd.Restart);
    console.info(
        `A restart met the Pine's event running: it settles as a loss after ${event.wavesDone} cleared waves, ${counted.length} counted.`,
    );
}

/** The post, where the room stood it. */
export { findPinePost };

/** The Pine's anchor while its event runs or draws back, for the siege's
 *  steps that find an anchor by its entity; none otherwise. */
export function readPineAnchors(world: World, into: SiegeAnchor[]) {
    into.length = 0;
    const siege = findPineSiege(world);
    const post = siege?.get(SiegeTrait)?.lantern;
    if (post) into.push(readPineAnchor(world, post));
    return into;
}
