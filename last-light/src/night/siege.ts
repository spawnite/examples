import { BoostStep, readBoostScale } from "./boost";
import {
    readGameSecondsAfter,
    readSecondsUntil,
    readGameSeconds,
    addOrSetTrait,
    addTrait,
    CharacterCapsuleTrait,
    defaultCharacterCapsule,
    ChaseMode,
    ChaseRouteTrait,
    ChaseTrait,
    cosine,
    createQuery,
    ReadOnly,
    DamagedEvent,
    DiedEvent,
    findCharacterPlayer,
    defineTrait,
    defineEvent,
    emitEvent,
    destroy,
    DownedTrait,
    editTrait,
    findCharacter,
    findEntity,
    HealthTrait,
    measureLength,
    readPlayerId,
    randomRange,
    Reach,
    Relevance,
    readEach,
    readEvents,
    readPlayers,
    readField,
    Refusal,
    readUnixSeconds,
    removeTrait,
    setTrait,
    sine,
    spawn,
    TargetableTrait,
    TransformTrait,
    updateEach,
    type AuthoritativeStep,
    type Authority,
    type DeepReadonly,
    type EmittedEvent,
    type Entity,
    type PlayerEntity,
    type Tick,
    type TickSource,
    type TraitRecord,
    type World,
    EventReplication,
    NavMeshReachability,
    readNavMeshReachability,
} from "@spawnite/engine/core";
import { NightPhase, type NightClock } from "./clock";
import {
    readLightDistance,
    readSettledLightDistance,
    type LightField,
} from "./dark";
import { huntOnBeat, readCommonQuarry, readPlaceGap } from "./beat";
import {
    checkSiegeSpawn,
    readGroundHeight,
    SpawnCheck,
    type SpawnRouteProgress,
} from "./ground";
import { readLanternGroup, type LanternLight } from "./lanterns";
import {
    countInCircle,
    isNightOpen,
    readClockLists,
    readStartList,
} from "./list";
import type { ClaimLight } from "../landmarks/sites";
import type { LanternPut } from "./deposit";
import { readNightKnobs } from "./knobs";
import { readMaterials, takeMaterials } from "./materials";
import {
    ashenKinds,
    HomeWallTrait,
    CommonArrivalEvent,
    createShadeTraits,
    readShadeScale,
    measureStandOff,
    measureStrikeReach,
    isGuardianKind,
    isHeavyBodied,
    readKindSpeed,
    readSightedThrowReach,
    readThrowReach,
    ShadeKind,
    holdsTurnOn,
    ShadeTrait,
    SiegeShadeTrait,
    strikeAt,
    TellClockTrait,
} from "./shades";
import {
    isThrowerBrand,
    pineThrowerBrand,
    homeThrowerBrand,
    strikeSlack,
    throwerBrand,
    type ShadeBlow,
} from "./claw";
import { wardenScale } from "../creatures/kindScales";
import {
    pineBossBlow,
    pineBossHold,
    pineBossScale,
    pineBossTree,
} from "../pine/bossRules";
import { isFlinching, ShadeFlinchTrait } from "../creatures/flinch";
import {
    cancelCast,
    CastingTrait,
    checkTarget,
    measureAbilityReach,
} from "@spawnite/engine/abilities";
import {
    pauseFuelClock,
    LanternTrait,
    readLanternLight,
} from "../lantern/lantern";
import { GroupTrait, setGroupRecord } from "../group/group";
import { markNightCardSeen, readBellLead } from "./nightCard";
import { readCalledNight } from "../lantern/rise";
import {
    arenaPastRim,
    blowSeconds,
    composeNight,
    heldSettleSeconds,
    homeGapSeconds,
    nightBackstopSeconds,
    flameBiterSpeed,
    nightCommonSpeed,
    hunterLanternBlow,
    flameBiter,
    hunterUnreachableSeconds,
    readRunnerHealth,
    runner,
    heavyWardBlow,
    heavyWardReach,
    readAshenHealth,
    readAshenTier,
    readFullFlame,
    readHomeLanes,
    readNightPot,
    type Materials,
    runnerSpawnDepth,
    waveLimit,
} from "./table";
import { NightDifficulty } from "./difficulty";
import {
    NightOutcome,
    NightRecordTrait,
    readListAccounts,
    readNightId,
    copyNightRecord,
    NightRole,
    type NightListed,
    splitPuts,
} from "./record";
import { markPlaced } from "./placed";
import { HomeGoneTrait } from "../home/traits";
import {
    countThreatsLeft,
    markPlaceFreed,
    noteStreamRelease,
    readStreamRelease,
    readStreamPace,
    readWaveLimitSeconds,
    readStreamTurn,
    readLaneBearing,
    readLaneMouth,
    readReleaseSide,
    readSideOpening,
    isGapAfter,
} from "./stream";
import { markWave, readActivityWindow } from "./activity";
import { readCutCap } from "./cutTrait";
import {
    canBenchRingInPine,
    isBenchStamp,
    isPineHoldingBells,
} from "./pineHold";
import {
    noteKills,
    noteHit,
    noteRevive,
    startTally,
    writeHits,
} from "../board/tally";
import {
    isPineSiege,
    PineBossAtTreeTrait,
    PineBossHuntTrait,
    PineBossPlanTrait,
    PineBossRestTrait,
    PineBossTrait,
    PineEventTrait,
} from "../pine/eventTrait";
import { markWindow, readHeavyBite } from "../pine/rules";
import { pineTrunk } from "../forest/pineShape";
import {
    isWardenTurning,
    tendWardenBetween,
    turnWardenToward,
} from "../pine/between";
import {
    holdWardenToTree,
    isWardenThrowing,
    tendWardenBrand,
} from "../pine/brand";
import { isInPineFight } from "../pine/reach";
import { listPiecesNear } from "@spawnite/engine/building";
import {
    isSiegeEndStage,
    readStageOutcome,
    SiegeAccess,
    SiegeLoss,
    SiegeStage,
    type SiegeEndStage,
} from "./siegeStage";
import {
    BiteKind,
    flaresPerNight,
    fullFlame,
    isBurstLoss,
    measureBaseFlame,
    readBaseFlame,
    spentFlame,
    type KindBites,
    type NightBites,
} from "./siegeFlame";
import {
    isDayBack,
    isFirstDusk,
    ownNight,
    ownNightHeldSeconds,
    readBellAtSeconds,
    readOwnDuskSeconds,
    readSiegeClock,
    readWaveOpensAt,
} from "./siegeClock";
import {
    readShadeClipSeconds,
    readShadeTellSeconds,
    readWardBlowSeconds,
} from "./siegeBlowClips";
import {
    findOverlappingRunnerPlace,
    runnerPlacesOverlap,
    type RunnerPlace,
} from "./siegeRunnerPlace";

//  The siege: the night a lantern's bell calls to that lantern alone. The
//  roster gathers from the bell to the second wave, the composer plans
//  each wave from the defenders the wave before kept, the waves come down
//  their lanes under the alive cap, and the
//  night is held when the last wave falls or the dawn comes with its flame
//  burning, and lost when the shades drain the flame. What each end pays and
//  restores is `settlement.ts`'s. A first bell rung outside the bell's
//  window brings its own dusk: its siege runs on a clock of its own from
//  the bell, which its dawn ends, whatever the world's hour. Holdfast's
//  siege is the shipped shape this follows where it fits: one state on one
//  entity a step advances, waves from a plan, a cap on the living.

/** What a siege is fought round: a home lantern, or the Pine's anchor
 *  once its event lands. A lantern's light is one, and the entity's own
 *  traits say which settlement a held night reports to: only a lantern
 *  rises a level. */
export type SiegeAnchor = Pick<
    LanternLight,
    "entity" | "x" | "y" | "z" | "radius" | "level"
>;

/** The longest a held night pauses its lantern's tank clock, from the
 *  bell: to the backstop, and on through a last wave's falling bodies and
 *  settle that began before it. Time a slowed room runs past it runs on
 *  the tank (M-5). */
export const fuelPauseSeconds = nightBackstopSeconds + 30;

export {
    isSiegeEndStage,
    readStageOutcome,
    SiegeAccess,
    SiegeLoss,
    SiegeStage,
    type SiegeEndStage,
};

export {
    BiteKind,
    flaresPerNight,
    fullFlame,
    isBurstLoss,
    readBaseFlame,
    spentFlame,
    type KindBites,
    type NightBites,
};

/** Metres from the lantern's post a player stands at it. */
export const postReach = 3;
/** The kinds a siege fields: every striking kind, the warden only as the
 *  Pine's boss, and never a fort's guardian. */
type SiegeKind = Exclude<ShadeKind, ShadeKind.Watcher>;

const creatures: Record<SiegeKind, { postReach: number | "rim" }> = {
    [ShadeKind.Shade]: { postReach: 1.4 },
    [ShadeKind.Caster]: { postReach: "rim" },
    [ShadeKind.Breaker]: { postReach: 1.8 },
    //  No siege fields a fort's guardian; its row keeps the heavy's.
    [ShadeKind.Guardian]: { postReach: 1.8 },
    //  The Pine's boss alone: the heavy's reach for its wider body.
    [ShadeKind.Warden]: { postReach: 1.8 * wardenScale },
};

/** Metres past the rim a siege creature comes out of the dark. */
export const spawnOut = 10;
/** Points in the dark down each ray a spawn tries, each with a route
 *  search to the lantern, and the seconds a siege waits after a step that
 *  found none, so a lantern no route reaches searches little. */
const spawnTries = 2;
const spawnRetrySeconds = 0.5;

/** One siege, on its own entity. */
export const SiegeTrait = defineTrait(
    "nightSiege",
    {
        lantern: null as Entity | null,
        /** The night number its bell was rung on. */
        night: 0,
        /** The level a held night raises the lantern to. */
        level: 2,
        stage: SiegeStage.Ready,
        /** Who may enrol, as the bell chose; pages read it to show it. */
        access: SiegeAccess.Open,
        /** How hard the bell rang it, which grows its hunters and runners
         *  and picks its authored pot. */
        difficulty: NightDifficulty.Standard,
        /** The boost its list bought, which raises its full flame and its
         *  defenders' hits on its creatures. */
        boost: BoostStep.None,
        /** Game seconds the stage ends at: the first wave's or the gap's. */
        stageEndAtSeconds: 0,
        /** The wave now, from 1; 0 before the first. */
        wave: 0,
        waves: 0,
        defenders: 0,
        lanes: 0,
        /** Radians round the lantern of the first lane. */
        laneAngle: 0,
        aliveCap: 0,
        /** The elites alive at once, inside `aliveCap`. */
        eliteCap: 0,
        flame: fullFlame,
        flares: flaresPerNight,
        /** This wave's creatures still to come out of the dark. */
        shadesLeft: 0,
        castersLeft: 0,
        breakersLeft: 0,
        /** This wave's runners still to come out, and the runners and
         *  hunters it planned, which space the runners among the hunters. */
        runnersLeft: 0,
        runnersPlanned: 0,
        huntersPlanned: 0,
        /** This wave's flame-biters still to come out. */
        bitersLeft: 0,
        /** The wave's flame threats as its plan holds them: its runners,
         *  flame-biters, casters and heavies. */
        threatsPlanned: 0,
        /** What ended the night where it was lost. */
        lostTo: SiegeLoss.None,
        /** The flame's bites by the kind that bit, a channel's run counting
         *  once, which a lost night's card names the most of; none before
         *  the first. */
        bites: (): NightBites => ({}),
        /** Whether a solo defender has spent the night's one get-up. */
        isGetUpSpent: false,
        /** The next lane each kind comes down: each takes the lanes in a
         *  turn of its own, so a night's elites land one a lane before any
         *  lane gets a second, whatever shades come between them. */
        nextShadeLane: 0,
        nextCasterLane: 0,
        nextBreakerLane: 0,
        /** The runners' and the flame-biters' turn of lanes together, the
         *  common-bodied threats. */
        nextRunnerLane: 0,
        /** Game seconds its creatures may next come out of the dark at: one that
         *  found no clear point down its lane waits `spawnRetrySeconds`. */
        spawnAtSeconds: 0,
        /** Game seconds the wave now is lost at unless it is cleared, its
         *  time limit, which a page counts down for its last
         *  `waveLimit.shownSeconds`; -1 outside a wave or with no limit. */
        waveEndsAtSeconds: -1,
        /** Game seconds the wave's stream releases its next creature at,
         *  past its opening, while a place is free; -1 before a wave. */
        releaseAtSeconds: -1,
        /** Whether the alive cap, or the gap after a flame-biter, holds a
         *  release that came due, so the next counts from it going. */
        isCapHeld: false,
        /** Game seconds the wave's next flame threat may come at, the
         *  stream's gap after a flame-biter; -1 while none holds it. */
        threatAtSeconds: -1,
        /** Game seconds the wave's last creature became the one body alive
         *  with none still to come, which every page marks
         *  `lastCreatureMarkSeconds` on; -1 while it is not. */
        lastAtSeconds: -1,
        /** The wave's last creature while `lastAtSeconds` holds, which a
         *  page that holds it marks; null while there is none. */
        last: null as Entity | null,
        /** Where the wave's last creature stands while `lastAtSeconds`
         *  holds, to a quarter metre, so a page too far to hold it still
         *  marks it. */
        lastX: 0,
        lastY: 0,
        lastZ: 0,
        /** A home wave's creatures standing now, the bodies still falling
         *  left out: what every page counts as left. 0 outside a wave. */
        alive: 0,
        /** The creatures the night downed, whoever downed them, which its
         *  result counts. */
        kills: 0,
        /** The lowest the flame fell tonight, as a share of its full
         *  measure, which its result shows. */
        lowestFlame: 1,
        /** The waves the night cleared, which its result counts as held
         *  where it is lost, in a wave or in the gap after one. */
        wavesCleared: 0,
        /** Whether its end was paid. */
        isSettled: false,
        /** The entity its sealed roster stands on, which every page holds;
         *  null for a siege settled before a restart. */
        sealedRoster: null as Entity | null,
        /** Unix seconds at which a first bell's own dusk fell, whose clock
         *  the siege runs on; -1 for a night on the world's clock. */
        duskAtSeconds: -1,
        /** The flame's full measure: 100 x S(n) for the wave's count,
         *  so `flame` over it is the share the HUD shows (K-2). */
        fullFlame,
        /** Unix seconds its bell rang at, which a ward night's settlement
         *  measures the night's length from. */
        rungAtSeconds: -1,
        /** Unix seconds its night ended at, held, lost or retreated, which
         *  a first bell's column draws back from; -1 while it runs. */
        endedAtSeconds: -1,
    },
    { entities: ["lantern", "sealedRoster", "last"] },
);

export {
    isFirstDusk,
    ownNight,
    ownNightHeldSeconds,
    readBellAtSeconds,
    readOwnDuskSeconds,
    readSiegeClock,
    readWaveOpensAt,
};

/** A siege's record, as `SiegeTrait` holds it. */
export type SiegeRecord = DeepReadonly<TraitRecord<typeof SiegeTrait>>;

/** One defender's part in a night: the last wave, from 1, the defender
 *  was active in, and every wave active. A hit, a banked ember or a revive
 *  is activity (N2-23). */
export interface Activity {
    wave: number;
    /** Each wave the defender was active in, one bit a wave from wave 1,
     *  as `src/night/activity.ts` marks it; 0 in a record from before
     *  the mask, which reads as the last wave alone. At the Pine, one bit
     *  a 30 s window from its first wave instead (K-4). */
    waves: number;
}

/** No defender active yet, as a fresh siege holds it. */
const noActivity: Record<string, Activity> = {};

/** The room's own record of a siege: each defender's part by wave, and
 *  who rang it. The list itself stands on its own entity,
 *  `SealedRosterTrait`, which every page holds, and a home night's money
 *  on its `NightRecordTrait`. */
export const SiegeRosterTrait = defineTrait(
    "nightSiegeRoster",
    {
        activity: () => ({ ...noActivity }),
        /** The player who rang it, empty for none. */
        staker: "",
    },
    { reach: Reach.Authority },
);

/** A night's list by account, fixed as its bell rings, so a disconnect
 *  keeps its place. It stands on an entity of its own that every page
 *  holds, whatever its distance from the siege, so the game's hit rule
 *  answers on a page, for aim assist, as the room answers, and a page
 *  shows who fights. Written once a night, it costs no stream per step,
 *  where the siege's own record changes each step its flame drains. */
export const SealedRosterTrait = defineTrait("nightSealedRoster", {
    accounts: () => [] as string[],
    /** The id of the night's record, by which a page finds its own part of
     *  a settled night; empty for the Pine's, which has none. */
    night: "",
    /** Whether the room wrote the night's result, which reaches only the
     *  listed players' pages and may land after the night's pay: a page
     *  holds its plate until it does. */
    isResultKept: false,
});

export { SiegeShadeTrait };

/** On a home siege, the room's own: the newest side of the wave's stream a
 *  creature came out on, -1 before its first, so each side opens once. */
export const SiegeOpenedTrait = defineTrait(
    "nightSiegeOpened",
    { side: -1 },
    { reach: Reach.Authority },
);

/** A home wave's stream opened `side`, from 0: its first creature came out
 *  down the lane whose mouth at the arena's wall stands at `x`, `y`, `z`,
 *  the post's height. Emitted on the siege, one for each side, so two
 *  sides opened on one tick call twice. Every page plays the wave's call
 *  for side 0 and a side's call for each after it, and a page hears only
 *  the openings after it joined. */
export const SideOpenedEvent = defineEvent(
    "nightSideOpened",
    () => ({ side: 0, x: 0, y: 0, z: 0 }),
    { replication: EventReplication.Reliable },
);

/** A runner burst at its night's lantern, where it stood; emitted on the
 *  siege. A page plays the burst before its ring's clear time. A runner
 *  the room takes with no event only goes. The flame's drop is the state. */
export const RunnerBurstEvent = defineEvent(
    "nightRunnerBurst",
    () => ({ x: 0, y: 0, z: 0, clearAtSeconds: 0 }),
    { replication: EventReplication.Cosmetic },
);

const sieges = createQuery(SiegeTrait, SiegeRosterTrait);

/** A writable copy of a roster as a read holds it. */
const copyRoster = (roster: {
    activity: Readonly<Record<string, Activity>>;
    staker: string;
}) => ({
    activity: { ...roster.activity },
    staker: roster.staker,
});
//  Every creature, chasing or walking round an obstacle.
const allCreatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);
const siegeShades = createQuery(
    ReadOnly(SiegeShadeTrait, ShadeTrait),
    ChaseTrait,
    ReadOnly(TransformTrait),
);
/** Every siege, as a page holds it too: with no roster. */
const siegeRecords = createQuery(SiegeTrait);
//  The same, read without a copy of each record, for a walk of them all.
const siegeReads = createQuery(ReadOnly(SiegeTrait));

/** Whether `lantern`'s home night still pauses its tank's clock: one
 *  running, or ended and not yet settled. */
export function isFuelPausedByNight(world: World, lantern: Entity) {
    let isHeld = false;
    readEach(world, siegeReads, ([record], siege) => {
        if (record.lantern !== lantern || isPineSiege(siege)) return;
        if (isRunning(siege) || !record.isSettled) isHeld = true;
    });
    return isHeld;
}

/** The siege of `lantern` on night `night`, or its first bell's own dusk
 *  whatever the night's number, since a world's night may fall during one;
 *  undefined for none, on the room or a page. */
export function findSiege(world: World, lantern: Entity, night: number) {
    return world.query(siegeRecords).find((siege) => {
        const record = siege.get(SiegeTrait);
        return (
            record?.lantern === lantern &&
            (record.night === night || isFirstDusk(record))
        );
    });
}

/** The accounts on `siege`'s roster, in their own sorted order. */
export function readSealedAccounts(siege: Entity): readonly string[] {
    //  Read field by field: a whole record's copy for each player on each
    //  step was 6% of a full room's allocation.
    const roster = readField(siege, SiegeTrait, "sealedRoster");
    return (roster && readField(roster, SealedRosterTrait, "accounts")) ?? [];
}

/** Whether `account` is on the sealed roster `sealedRoster`, on the room
 *  or a page. */
export function isSealedOn(sealedRoster: Entity, account: string) {
    return (
        readField(sealedRoster, SealedRosterTrait, "accounts")?.includes(
            account,
        ) ?? false
    );
}

/** Whether `account` is sealed on `siege`'s roster. Reads the two fields
 *  alone: the arena asks it per walker per night, and a whole record of
 *  `SiegeTrait` copies every field. */
export function isDefender(siege: Entity, account: string) {
    const sealedRoster = readField(siege, SiegeTrait, "sealedRoster");
    return sealedRoster ? isSealedOn(sealedRoster, account) : false;
}

/** Spawns a siege's sealed roster, `accounts` on it, of the record
 *  `night`, on an entity every page holds, as Unreal's always-relevant
 *  actor does. Sorted, since a list's first account is who rang. */
export function spawnSealedRoster(
    authority: Authority,
    accounts: readonly string[] = [],
    night = "",
) {
    return spawn(authority, {
        relevance: Relevance.Always,
        traits: [SealedRosterTrait({ accounts: [...accounts].sort(), night })],
    });
}

/** The trait that makes a creature `siege`'s: the siege, its sealed
 *  roster, which the game's hit rule reads, and the lane it came down.
 *  Every spawn of a siege's creature takes it, so the two never part. */
export function createSiegeShadeTrait(
    siege: Entity,
    lane: number,
    isRunner = false,
    isFlameBiter = false,
) {
    return SiegeShadeTrait({
        isRunner,
        isFlameBiter,
        siege,
        sealedRoster: siege.has(SiegeTrait)
            ? (siege.get(SiegeTrait)?.sealedRoster ?? null)
            : siege.has(SealedRosterTrait)
              ? siege
              : null,
        lane,
    });
}

/** Removes `siege` and its sealed roster. */
export function destroySiege(step: AuthoritativeStep, siege: Entity) {
    const sealedRoster = siege.get(SiegeTrait)?.sealedRoster;
    if (sealedRoster?.isAlive()) destroy(step, sealedRoster);
    destroy(step, siege);
}

/** Who stakes a night's offering: a player, or nobody for a fixture
 *  lantern a scene placed, whose nights stake nothing. */
export type Staker = PlayerEntity | "fixture";

/** What `callSiege` takes beside the lantern. */
export interface CallSiegeOptions {
    /** The night number its bell was rung on. */
    night: number;
    /** The night table's row it fights: the level above the lantern's for
     *  a rising night, its own for a repeat, as the bell called it. */
    level: number;
    /** What the staker stakes: a rise's materials, or none. */
    stake: Materials;
    staker: Staker;
    /** What its list put into the lantern, which paid the stake already:
     *  the staker pays it now, from their purse and bag, where left out. */
    puts?: readonly LanternPut[];
    /** Who fights it, fixed now: the list `readStartList` forms from the
     *  card and the circle where left out. A player staker who is on no
     *  list is put first on it. */
    list?: readonly NightListed[];
    /** Whether the home opened the night to helpers: as its card says
     *  where left out. */
    isOpen?: boolean;
    /** How hard the bell rang it: standard where left out. */
    difficulty?: NightDifficulty;
    /** The boost its list bought, and the embers of `puts` it took: none
     *  where left out. */
    boost?: { step: BoostStep; embers: number };
    /** A first bell's own dusk, falling now: its siege runs on a clock of
     *  its own, and every page holds it to draw its column. */
    firstDusk?: boolean;
}

/** Calls the night to `lantern` at `level`, the bell's rising or repeat
 *  night: the list is fixed and its size sets the night's, and the
 *  defenders have the bell's lead, `readBellLead`, before the first wave.
 *  A stake nobody put in is taken from the staker first; undefined,
 *  calling nothing, where the staker holds too little. The night's record is written now, so its
 *  settlement reads what the bell fixed. */
export function callSiege(
    step: AuthoritativeStep,
    lantern: SiegeAnchor,
    {
        night,
        level,
        stake,
        staker,
        puts,
        list: given,
        isOpen = isNightOpen(step.world, lantern.entity),
        difficulty = NightDifficulty.Standard,
        boost = { step: BoostStep.None, embers: 0 },
        firstDusk = false,
    }: CallSiegeOptions,
) {
    const payer = staker === "fixture" ? undefined : staker;
    const list =
        given ??
        readStartList(step.world, lantern, payer ? readPlayerId(payer) : "");
    if (payer && !puts && !takeMaterials(step, payer, stake)) return undefined;
    //  The group's first ring, which opens its bell for good.
    const callers = lantern.entity.get(LanternTrait)?.group;
    if (callers?.get(GroupTrait)?.hasRung === false)
        setGroupRecord(step, callers, { hasRung: true });
    const ringer = payer ? readPlayerId(payer) : "";
    const listed: NightListed[] =
        ringer && !list.some(({ account }) => account === ringer)
            ? [{ account: ringer, role: NightRole.Member }, ...list]
            : list.map((each) => ({ ...each }));
    const rungAtSeconds = readUnixSeconds(step);
    const id = readNightId(night, lantern.x, lantern.z, rungAtSeconds);
    const sealedRoster = spawnSealedRoster(step, readListAccounts(listed), id);
    markPlaced(step, id, readListAccounts(listed));
    //  The tank's clock stands still for the night, until its settlement,
    //  or a restart's first step, lets it run again.
    pauseFuelClock(step, lantern.entity, readUnixSeconds(step));
    //  A first night waits for its card while a defender has not seen it.
    const lead = readBellLead(step.world, level, readListAccounts(listed));
    const defenders = Math.max(listed.length, 1);
    const flame = readFullFlame(defenders) * readBoostScale(boost.step).flame;
    return spawn(step, {
        position: [lantern.x, lantern.y, lantern.z],
        //  Every page holds every siege, whatever its distance: its map
        //  shows a fought siege's glow neighbours walk to, and it draws a
        //  first dusk's column of dark from afar. One small entity a group.
        relevance: Relevance.Always,
        traits: [
            SiegeTrait({
                lantern: lantern.entity,
                night: firstDusk ? ownNight : night,
                level,
                stage: SiegeStage.Ready,
                access: isOpen ? SiegeAccess.Open : SiegeAccess.GroupOnly,
                difficulty,
                boost: boost.step,
                stageEndAtSeconds: readGameSecondsAfter(step, lead),
                defenders,
                //  The sides the first wave opens on, which the rim and
                //  the map show from the bell.
                lanes: readHomeLanes(level, defenders),
                laneAngle: randomRange(step, 0, Math.PI * 2),
                sealedRoster,
                duskAtSeconds: firstDusk ? rungAtSeconds : -1,
                flame,
                fullFlame: flame,
                rungAtSeconds,
            }),
            SiegeRosterTrait({ activity: {}, staker: ringer }),
            startTally(step.world, readListAccounts(listed)),
            NightRecordTrait({
                id,
                isRise: level > lantern.level,
                isOpen,
                pot: readNightPot(level, difficulty),
                list: listed,
                staker: ringer,
                stake: payer ? { ...stake } : {},
                ...splitPuts(puts ?? []),
                boostEmbers: boost.embers,
                outcome: NightOutcome.Running,
            }),
        ],
    });
}

/** Whether `record`, a running home night, is held: its last wave has
 *  nothing left to release and `standing` creatures standing, none, with
 *  its flame still burning. */
export const isLastWaveFallen = (
    record: Pick<
        SiegeRecord,
        | "wave"
        | "waves"
        | "stage"
        | "shadesLeft"
        | "castersLeft"
        | "breakersLeft"
        | "runnersLeft"
        | "bitersLeft"
        | "flame"
        | "fullFlame"
    >,
    standing: number,
) =>
    record.waves > 0 &&
    record.wave >= record.waves &&
    (record.stage === SiegeStage.Wave || record.stage === SiegeStage.Gap) &&
    record.shadesLeft + countThreatsLeft(record) === 0 &&
    standing === 0 &&
    record.flame > spentFlame * record.fullFlame;

//  Each home night's creatures standing, counted afresh by the hold's mark.
//  This and the step's other tables are new maps each pass, never emptied
//  in place: an old map emptied takes its new table in the old generation,
//  which only a full collection frees.
let stillStanding = new Map<Entity, number>();

/** Marks each running home night's record held once its last wave fell,
 *  after every kill, burst and removal of the step, so a checkpoint after
 *  the step saves the hold however the last creature went. */
export function markHeldNights(step: AuthoritativeStep) {
    stillStanding = new Map();
    readEach(step.world, allCreatures, ([creature], entity) => {
        const siege = creature.siege;
        if (siege && (entity.get(HealthTrait)?.current ?? 0) > 0)
            stillStanding.set(siege, (stillStanding.get(siege) ?? 0) + 1);
    });
    readEach(step.world, sieges, ([record], siege) => {
        if (isPineSiege(siege) || !isRunning(siege)) return;
        if (isLastWaveFallen(record, stillStanding.get(siege) ?? 0))
            markOutcome(step, siege, NightOutcome.Held);
    });
}

/** Writes `outcome` on `siege`'s night record, a home night's. */
export function markOutcome(
    step: AuthoritativeStep,
    siege: Entity,
    outcome: NightOutcome,
) {
    const record = siege.get(NightRecordTrait);
    if (!record || record.outcome === outcome) return;
    setTrait(step, siege, NightRecordTrait, {
        ...copyNightRecord(record),
        outcome,
    });
}

//  Each living creature counted per siege, each step, and its elites.
let living = new Map<Entity, number>();
let livingElites = new Map<Entity, number>();
//  Each siege's creatures not yet killed, without the bodies still falling,
//  and one of them, the only one where the count is 1.
let standing = new Map<Entity, number>();
let oneStanding = new Map<Entity, Entity>();
/** A ward night's creature killed this step: its siege, its kind and where
 *  it fell, which the ember drop reads. */
export interface FallenCreature {
    siege: Entity;
    kind: Exclude<ShadeKind, ShadeKind.Watcher>;
    x: number;
    y: number;
    z: number;
}

//  This step's ward kills, their records pooled.
const fallen: FallenCreature[] = [];
let fallenCount = 0;

/** The ward nights' creatures killed this step, as `advanceSieges` counted
 *  them, until the next step's count. */
export function readFallenCreatures(): readonly FallenCreature[] {
    return fallenCount === 0 ? noneFallen : fallen.slice(0, fallenCount);
}
const noneFallen: readonly FallenCreature[] = [];
const countedCreatures = createQuery(
    SiegeShadeTrait,
    ReadOnly(ShadeTrait, HealthTrait, TransformTrait),
);

/** Advances each siege a step and counts
 *  its kills, seals the roster and plans the night as
 *  the first wave starts, brings each wave's creatures out under the cap,
 *  opens the next wave after a gap, and ends the night as held or lost. A settled siege goes at the dawn, and a lost
 *  lantern's light comes back with it. Each reads the dawn on its own
 *  clock: the world's `clock`, or a first bell's own dusk's. */
export function advanceSieges(
    step: AuthoritativeStep,
    clock: NightClock,
    lanterns: readonly SiegeAnchor[],
    field: LightField,
) {
    const world = step.world;
    countKills(step);
    creditKills(step);
    living = new Map();
    livingElites = new Map();
    standing = new Map();
    oneStanding = new Map();
    readEach(world, allCreatures, ([creature, { kind }], entity) => {
        const siege = creature.siege;
        if (!siege) return;
        living.set(siege, (living.get(siege) ?? 0) + 1);
        if ((entity.get(HealthTrait)?.current ?? 0) > 0) {
            standing.set(siege, (standing.get(siege) ?? 0) + 1);
            oneStanding.set(siege, entity);
        }
        if (kind !== ShadeKind.Shade)
            livingElites.set(siege, (livingElites.get(siege) ?? 0) + 1);
    });
    readEach(world, sieges, ([record], siege) => {
        //  The Pine's event runs on its own clock, `src/pine/event.ts`.
        if (isPineSiege(siege)) return;
        const siegeClock = readSiegeClock(step, record, clock);
        const isDay = isDayBack(siegeClock);
        const lantern = lanterns.find(
            ({ entity }) => entity === record.lantern,
        );
        if (!isRunning(siege)) {
            //  A night on the world's clock goes at the dawn. A bell's own
            //  dusk goes once its column has drawn back and its bell's
            //  rest after a loss is over, so the bell rings again.
            const isOver = isFirstDusk(record)
                ? isOwnDuskOver(record, readUnixSeconds(step))
                : isDay;
            if (isOver && record.isSettled) destroySiege(step, siege);
            return;
        }
        const isSpent = record.flame <= spentFlame * record.fullFlame;
        if (!lantern || isSpent) {
            //  A lantern gone with flame left names no flame as its cause.
            if (isSpent && record.lostTo === SiegeLoss.None)
                setTrait(step, siege, SiegeTrait, {
                    ...record,
                    lostTo: SiegeLoss.Flame,
                });
            endSiege(step, siege, SiegeStage.Lost);
            return;
        }
        const alive = living.get(siege) ?? 0;
        //  No dawn ends a home night: it is held when its last wave falls,
        //  or lost when a wave runs out of time. The hidden backstop settles
        //  one stalled past any night's length as a retreat, so a fault
        //  never strands a home; no player plays against it. A night whose last wave
        //  fell is held after its settle, whatever the backstop says, and
        //  at once where a slow room stretches that settle to the reserve.
        const isSettlingHeld =
            record.waves > 0 &&
            record.wave >= record.waves &&
            (record.stage === SiegeStage.Gap ||
                (record.stage === SiegeStage.Wave &&
                    record.shadesLeft + countThreatsLeft(record) === 0 &&
                    (standing.get(siege) ?? 0) === 0));
        const sinceBell =
            record.rungAtSeconds >= 0
                ? readUnixSeconds(step) - record.rungAtSeconds
                : -1;
        if (!isSettlingHeld && sinceBell >= nightBackstopSeconds) {
            //  Interrupted: the stake back, with no rise and no pot.
            endSiege(step, siege, SiegeStage.Retreat);
            return;
        }
        switch (record.stage) {
            case SiegeStage.Ready:
                //  A ward night rung in the dusk waits for the nightfall
                //  too, whichever is later (N2-16), as `readWaveOpensAt`
                //  tells a page.
                if (
                    readSecondsUntil(step, record.stageEndAtSeconds) === 0 &&
                    siegeClock.phase !== NightPhase.Dusk
                )
                    openFirstWave(step, siege);
                break;
            case SiegeStage.Gap:
                if (readSecondsUntil(step, record.stageEndAtSeconds) > 0) break;
                //  The last wave's settle: the night is held.
                if (record.waves > 0 && record.wave >= record.waves) {
                    endSiege(step, siege, SiegeStage.Held);
                    break;
                }
                //  Every wave is planned for the list the bell fixed.
                openWave(step, siege, record.defenders);
                break;
            case SiegeStage.Wave: {
                const left = record.shadesLeft + countThreatsLeft(record);
                const isLast = record.wave >= record.waves;
                //  A wave past its time limit is lost, unless its last
                //  creature is already down, its body still falling.
                if (
                    isWaveOutOfTime(step, record) &&
                    (left > 0 || (standing.get(siege) ?? 0) > 0)
                ) {
                    setTrait(step, siege, SiegeTrait, {
                        ...record,
                        lostTo: SiegeLoss.Time,
                    });
                    endSiege(step, siege, SiegeStage.Lost);
                    break;
                }
                if (left === 0 && alive === 0) {
                    //  The last wave's fall holds the night after its
                    //  settle; any other opens the gap to the next.
                    setTrait(step, siege, SiegeTrait, {
                        ...record,
                        stage: SiegeStage.Gap,
                        wavesCleared: record.wave,
                        stageEndAtSeconds: readGameSecondsAfter(
                            step,
                            isLast ? heldSettleSeconds : homeGapSeconds,
                        ),
                        lastAtSeconds: -1,
                        last: null,
                        alive: 0,
                        waveEndsAtSeconds: -1,
                        //  Each wave comes from a side of its own,
                        //  which its call names before it.
                        laneAngle: isLast
                            ? record.laneAngle
                            : randomRange(step, 0, Math.PI * 2),
                    });
                } else
                    releaseStream(
                        step,
                        siege,
                        lantern,
                        field,
                        alive,
                        livingElites.get(siege) ?? 0,
                        standing.get(siege) ?? 0,
                        oneStanding.get(siege),
                    );
                break;
            }
            //  A night that ended was passed over above.
            case SiegeStage.Held:
            case SiegeStage.Retreat:
            case SiegeStage.Lost:
                break;
        }
    });
}

/** Whether `record`'s wave has run past its time limit and its grace. */
const isWaveOutOfTime = (
    step: AuthoritativeStep,
    { waveEndsAtSeconds }: Pick<SiegeRecord, "waveEndsAtSeconds">,
) =>
    waveEndsAtSeconds >= 0 &&
    readSecondsUntil(step, waveEndsAtSeconds + waveLimit.graceSeconds) === 0;

/** Seconds a bell's own column takes to draw back to its lantern's light
 *  and go once its night ends, held, lost or retreated from: a few, as it
 *  arrives, so the home returns at once. */
export const columnLeaveSeconds = 5;

/** Whether an ended bell's own dusk is over at Unix second `nowSeconds`:
 *  its column drawn back. One a room's restart rebuilt, with no end's
 *  second, is over at once. A lost night's rest stands on its group. */
function isOwnDuskOver(
    record: Pick<SiegeRecord, "endedAtSeconds">,
    nowSeconds: number,
) {
    if (record.endedAtSeconds < 0) return true;
    return nowSeconds - record.endedAtSeconds >= columnLeaveSeconds;
}

/** Whether an ended night still holds its lantern's bell at Unix second
 *  `nowSeconds`: until it is settled and its column has drawn back, so
 *  the next night's arrival plays whole on clean ground. */
export function isBellHeld(
    record: Pick<SiegeRecord, "stage" | "isSettled" | "endedAtSeconds">,
    nowSeconds: number,
) {
    return (
        isSiegeEndStage(record.stage) &&
        (!record.isSettled || !isOwnDuskOver(record, nowSeconds))
    );
}

// Both passes read the tick's damage in order. The final Pine pass needs
// the number the shared pass already recorded before weapons finished.
const earlyStrikes = new WeakMap<World, { tick: Tick; count: number }>();

/** Notes each sealed defender whose hit landed on a siege's creature since
 *  the last step active in its wave, whatever dealt it. A hit that takes
 *  no health, as on a creature already fallen, is no hit, as for the
 *  Deep's creatures and the guardians. */
export function noteSiegeStrikes(step: AuthoritativeStep) {
    const strikes = readEvents(step, DamagedEvent);
    let currentCount = 0;
    for (const { entity, record, tick } of strikes) {
        if (tick === step.tick) currentCount++;
        const siege = entity?.get(SiegeShadeTrait)?.siege;
        const player = record.instigatorPlayer;
        if (!siege || !player || record.healthTaken <= 0) continue;
        const account = readPlayerId(player);
        const pine = siege.get(PineEventTrait);
        //  Anyone's hit counts at the Pine, which seals no roster (K-4).
        if (!account || (!pine && !isDefender(siege, account))) continue;
        const atSeconds = pine
            ? readGameSeconds({ world: step.world, tick })
            : undefined;
        // The Pine tallied the ending step before it cleared the field.
        if (pine && pine.end !== "" && pine.endedAtSeconds === atSeconds)
            continue;
        if (atSeconds === undefined) noteActive(step, siege, account);
        else if (isRunning(siege))
            noteActive(step, siege, account, { atSeconds });
        noteHit(siege, account, record.healthTaken, atSeconds);
    }
    earlyStrikes.set(step.world, { tick: step.tick, count: currentCount });
    writeHits(step);
    //  A hit a Pine creature lands on a player counts them too, so one
    //  back from a death counts again on the next damage taken (M-8).
    for (const { entity, record, tick } of strikes) {
        const siege = record.source?.get(SiegeShadeTrait)?.siege;
        if (!entity || !siege || !isPineSiege(siege) || !isRunning(siege))
            continue;
        if (record.healthTaken <= 0) continue;
        const player = findCharacterPlayer(step.world, entity);
        const account = player && readPlayerId(player);
        if (account)
            noteActive(step, siege, account, {
                atSeconds: readGameSeconds({ world: step.world, tick }),
            });
    }
}

/** Records the rest of the ending step's damage before the field clears. */
export function notePineClosingDamage(
    step: AuthoritativeStep,
    siege: Entity,
    strikes: readonly EmittedEvent<typeof DamagedEvent>[],
) {
    const earlier = earlyStrikes.get(step.world);
    const first = earlier?.tick === step.tick ? earlier.count : 0;
    const atSeconds = readGameSeconds(step);
    for (let index = first; index < strikes.length; index++) {
        const { entity, record } = strikes[index];
        if (entity?.get(SiegeShadeTrait)?.siege !== siege) continue;
        const account =
            record.instigatorPlayer && readPlayerId(record.instigatorPlayer);
        if (account) noteHit(siege, account, record.healthTaken, atSeconds);
    }
    writeHits(step);
}

/** Counts each siege creature that died since the last step in its
 *  siege's kills, once a creature, and notes where it fell for its ember. */
function countKills(step: AuthoritativeStep) {
    fallenCount = 0;
    //  This step's creatures each siege downed.
    const killCount = new Map<Entity, number>();
    updateEach(step, countedCreatures, ([creature, shade, health, place]) => {
        if (creature.isCounted || health.current > 0 || !creature.siege) return;
        if (shade.kind === ShadeKind.Watcher) return;
        creature.isCounted = true;
        if (isEncounterRunning(creature.siege)) {
            const record = (fallen[fallenCount] ??= {
                siege: creature.siege,
                kind: shade.kind,
                x: 0,
                y: 0,
                z: 0,
            });
            fallenCount++;
            record.siege = creature.siege;
            record.kind = shade.kind;
            record.x = place.position.x;
            record.y = place.position.y;
            record.z = place.position.z;
        }
        killCount.set(creature.siege, (killCount.get(creature.siege) ?? 0) + 1);
    });
    for (const [siege, count] of killCount) {
        const record = siege.get(SiegeTrait);
        if (record && isRunning(siege))
            setTrait(step, siege, SiegeTrait, {
                ...record,
                kills: record.kills + count,
            });
    }
}

/** Credits each siege creature that died this step to the player whose
 *  hit downed it, where that player is the night's: the room's own
 *  died event names the killing hit, so a wound by another player
 *  earlier takes nothing. A death no player dealt credits nobody. */
function creditKills(step: AuthoritativeStep) {
    //  This step's killing hits by siege: each account once a creature.
    const killers = new Map<Entity, string[]>();
    for (const { entity, record } of readEvents(step, DiedEvent)) {
        const siege = entity?.get(SiegeShadeTrait)?.siege;
        const player = record.instigatorPlayer;
        if (!entity || !siege || !player) continue;
        if (entity.get(ShadeTrait)?.kind === ShadeKind.Watcher) continue;
        const account = readPlayerId(player);
        if (!account || !(isDefender(siege, account) || isPineSiege(siege)))
            continue;
        const accounts = killers.get(siege) ?? [];
        accounts.push(account);
        killers.set(siege, accounts);
    }
    for (const [siege, accounts] of killers) noteKills(step, siege, accounts);
}

/** Whether `siege` is its group's first night: a rise, which on the
 *  first night's level only a group at level 1 rings. */
const isFirstNightSiege = (siege: Entity) =>
    siege.get(NightRecordTrait)?.isRise === true;

/** Opens the first wave for the list the bell fixed. */
function openFirstWave(step: AuthoritativeStep, siege: Entity) {
    const record = siege.get(SiegeTrait);
    if (!record) return;
    markNightCardSeen(
        step,
        step.world,
        record.level,
        readSealedAccounts(siege),
    );
    openWave(step, siege, record.defenders);
}

/** Opens the next wave, planned for `defenders`: its creatures queue to
 *  come out, and its lanes and caps follow the count. A pure function of the level and each wave's count, so a
 *  continue from a checkpoint plans the same night again. */
function openWave(step: AuthoritativeStep, siege: Entity, defenders: number) {
    const record = siege.get(SiegeTrait);
    if (!record) return;
    const isFirstNight = isFirstNightSiege(siege);
    const plan = composeNight(
        record.level,
        defenders,
        record.difficulty,
        readNightKnobs(step.world),
        isFirstNight,
    );
    const wave = record.wave + 1;
    const planned = plan.waves[wave - 1];
    //  A night the Pine's first wave cut keeps its cut cap to its end.
    const aliveCap = readCutCap(siege, plan.aliveCap);
    const knobs = readNightKnobs(step.world);
    //  A home night's full flame follows the count, keeping its share.
    const full =
        readFullFlame(plan.defenders) * readBoostScale(record.boost).flame;
    addOrSetTrait(step, siege, SiegeOpenedTrait, { side: -1 });
    setTrait(step, siege, SiegeTrait, {
        ...record,
        fullFlame: full,
        flame:
            full === record.fullFlame
                ? record.flame
                : (record.flame * full) / record.fullFlame,
        stage: SiegeStage.Wave,
        wave,
        waves: plan.waves.length,
        defenders: plan.defenders,
        lanes: plan.lanes,
        aliveCap,
        eliteCap: Math.min(plan.eliteCap, aliveCap),
        shadesLeft: planned.shades,
        castersLeft: planned.casters,
        breakersLeft: planned.breakers,
        runnersLeft: planned.runners,
        runnersPlanned: planned.runners,
        bitersLeft: planned.flameBiters,
        huntersPlanned: planned.shades,
        threatsPlanned:
            planned.runners +
            planned.flameBiters +
            planned.casters +
            planned.breakers,
        //  Its opening comes at once, and the stream one cadence on.
        releaseAtSeconds: readGameSecondsAfter(
            step,
            readStreamPace(plan.defenders, knobs, record.level, {
                isFirstNight,
                wave,
            }).cadenceSeconds,
        ),
        waveEndsAtSeconds: knobs.isWaveLimit
            ? readGameSecondsAfter(
                  step,
                  readWaveLimitSeconds(plan, wave, knobs, isFirstNight).seconds,
              )
            : -1,
        isCapHeld: false,
        threatAtSeconds: -1,
        lastAtSeconds: -1,
        last: null,
    });
}

/** Releases this step's creatures of a home wave's stream: its opening of
 *  hunters at once, then one each cadence while a place is free, hunters
 *  under the alive cap less a place kept for a flame threat still to come,
 *  and each flame threat late in the wave, as its share of the hunters
 *  comes out, from the side after the hunters'.
 *  A release the cap holds waits for a place and counts its next from
 *  then; one the room's births a tick hold waits a tick and keeps the
 *  clock's time. Notes the moment the wave's last creature is the one body
 *  alive. */
function releaseStream(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
    field: LightField,
    alive: number,
    aliveElites: number,
    standingNow: number,
    oneNow: Entity | undefined,
) {
    const record = siege.get(SiegeTrait);
    if (!record) return;
    const next = { ...record };
    const now = readGameSeconds(step);
    const knobs = readNightKnobs(step.world);
    const pace = readStreamPace(record.defenders, knobs, record.level, {
        isFirstNight: isFirstNightSiege(siege),
        wave: record.wave,
    });
    let living = alive;
    let elites = aliveElites;
    let stood = standingNow;
    let born: Entity | undefined;
    const wasOpened = siege.get(SiegeOpenedTrait)?.side ?? -1;
    let opened = wasOpened;
    while (readSecondsUntil(step, next.spawnAtSeconds) === 0) {
        const release = readStreamRelease(next, pace, now, living, elites);
        if (!release) break;
        const threat =
            release === "opening" || release === "hunter" ? undefined : release;
        markPlaceFreed(next, now);
        const kind =
            threat === "breaker"
                ? ShadeKind.Breaker
                : threat === "caster"
                  ? ShadeKind.Caster
                  : ShadeKind.Shade;
        const asRunner = threat === "runner";
        const asBiter = threat === "biter";
        //  The hunters' side moves round the column in runs; a threat
        //  comes from the side after the newest hunter's, so the sides
        //  open in turn.
        const side = readReleaseSide(next, threat !== undefined);
        const laneField =
            asRunner || asBiter
                ? "nextRunnerLane"
                : kind === ShadeKind.Shade
                  ? "nextShadeLane"
                  : kind === ShadeKind.Caster
                    ? "nextCasterLane"
                    : "nextBreakerLane";
        const lane = next[laneField] % Math.max(next.lanes, 1);
        const turn = readStreamTurn(next, side);
        const lanes = {
            lanes: next.lanes,
            laneAngle: next.laneAngle + turn,
            wave: next.wave,
        };
        const spawned = spawnCreature(
            step,
            siege,
            lantern,
            field,
            kind,
            lane,
            lanes,
            { isRunner: asRunner, isFlameBiter: asBiter },
        );
        if (typeof spawned === "string") {
            if (spawned === SpawnCheck.Blocked)
                next.spawnAtSeconds = readGameSecondsAfter(
                    step,
                    spawnRetrySeconds,
                );
            break;
        }
        noteStreamRelease(next, pace, release);
        if (threat === "breaker" || threat === "caster") elites++;
        if (threat && isGapAfter(threat))
            next.threatAtSeconds = readGameSecondsAfter(
                step,
                pace.threatGapSeconds,
            );
        living++;
        stood++;
        born = spawned;
        next[laneField] = lane + 1;
        if (readSideOpening(opened, side)) {
            opened = side;
            emitSideOpened(
                step,
                siege,
                lantern,
                side,
                readLaneBearing(lanes, lane),
            );
        }
    }
    //  The wave's last creature, alone with none still to come.
    const isLast =
        countThreatsLeft(next) + next.shadesLeft === 0 && stood === 1;
    if (isLast && next.lastAtSeconds < 0) next.lastAtSeconds = now;
    else if (!isLast && next.lastAtSeconds >= 0) next.lastAtSeconds = -1;
    //  Where it stands: the one counted before this step's releases, or
    //  the one this step brought out to none.
    const one = standingNow === 1 ? oneNow : born;
    const at = isLast && one?.get(TransformTrait);
    if (!isLast) next.last = null;
    else if (at && one) next.last = one;
    if (at) {
        next.lastX = toQuarter(at.position.x);
        next.lastY = toQuarter(at.position.y);
        next.lastZ = toQuarter(at.position.z);
    }
    next.alive = stood;
    if (opened !== wasOpened)
        addOrSetTrait(step, siege, SiegeOpenedTrait, { side: opened });
    //  Most steps of a wave bring out none: a write of the record as it
    //  stands changes nothing.
    if (!isSameSiegeRecord(record, next))
        setTrait(step, siege, SiegeTrait, next);
}

/** Sends every page the opening of `side` down the lane at `bearing` from
 *  `lantern`, its mouth at the arena's wall. */
function emitSideOpened(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
    side: number,
    bearing: number,
) {
    const { x, z } = readLaneMouth(
        lantern,
        lantern.radius + arenaPastRim,
        bearing,
    );
    emitEvent(
        step,
        SideOpenedEvent,
        { side, x, y: lantern.y, z },
        { entity: siege },
    );
}

/** `metres` to the nearest quarter metre. */
const toQuarter = (metres: number) => Math.round(metres * 4) / 4;

/** Whether `next` holds each field of `record` as it stands, a siege's
 *  record being fields of numbers, flags and entities. */
export function isSameSiegeRecord(record: SiegeRecord, next: SiegeRecord) {
    for (const key in next)
        if (next[key as keyof SiegeRecord] !== record[key as keyof SiegeRecord])
            return false;
    return true;
}

/** One creature of `kind`, out of the dark on `lane`, clear of every light,
 *  on floor a route joins to the lantern: the creature where it came out,
 *  `Spent` where the step's spawns spent their searches, and `Blocked`
 *  where the lane's points tried this step hold no such floor or no dark. */
function spawnCreature(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
    field: LightField,
    kind: SiegeKind,
    lane: number,
    record: Pick<SiegeRecord, "lanes" | "laneAngle" | "wave">,
    { isRunner = false, isFlameBiter = false } = {},
) {
    const bearing = readLaneBearing(record, lane);
    const options = { kind, lane, isRunner, isFlameBiter };
    if (isPineSiege(siege))
        return bringOutSiegeCreature(step, siege, lantern, field, {
            ...options,
            angle: bearing + randomRange(step, -0.25, 0.25),
        });
    const kept = siege.has(HomeSpawnSearchTrait)
        ? editTrait(step, siege, HomeSpawnSearchTrait)
        : null;
    const pending = kept?.search;
    const search: HomeSpawnSearch =
        pending &&
        pending.wave === record.wave &&
        pending.bearing === bearing &&
        pending.radius === lantern.radius &&
        pending.kind === kind &&
        pending.isRunner === isRunner &&
        pending.isFlameBiter === isFlameBiter
            ? pending
            : {
                  wave: record.wave,
                  bearing,
                  radius: lantern.radius,
                  kind,
                  isRunner,
                  isFlameBiter,
                  angle: bearing + randomRange(step, -0.25, 0.25),
                  bands: readHomeSpawnBands(lantern.radius, isRunner).map(
                      ({ from, to }) => ({
                          from,
                          to,
                          rays: [],
                          lit: [],
                      }),
                  ),
              };
    for (const band of search.bands) {
        if (hasFinishedBand(band)) continue;
        const out = bringOutSiegeCreature(
            step,
            siege,
            lantern,
            field,
            {
                ...options,
                angle: search.angle,
                from: band.from,
                to: band.to,
            },
            band,
        );
        if (
            out === SpawnCheck.Spent ||
            (out === SpawnCheck.Blocked && !hasFinishedBand(band))
        ) {
            if (!kept) addTrait(step, siege, HomeSpawnSearchTrait, { search });
            else if (search !== pending) kept.search = search;
            return out;
        }
        if (out !== SpawnCheck.Blocked) {
            if (kept) removeTrait(step, siege, HomeSpawnSearchTrait);
            return out;
        }
    }
    //  A new sweep can check floor that became available after this one passed.
    if (kept) removeTrait(step, siege, HomeSpawnSearchTrait);
    return SpawnCheck.Blocked;
}

interface SpawnRay extends SpawnRouteProgress {
    next: number;
}

interface HomeSpawnBand {
    from: number;
    to: number;
    rays: SpawnRay[];
    lit: Omit<PlayerLitPoint, "apart">[];
}

interface HomeSpawnSearch {
    wave: number;
    bearing: number;
    radius: number;
    kind: SiegeKind;
    isRunner: boolean;
    isFlameBiter: boolean;
    angle: number;
    bands: HomeSpawnBand[];
}

/** The next home creature's bearing and the samples left to check. A
 *  room checkpoint keeps these with the siege so a continue draws the
 *  next random angle at the same point as the live room. */
const HomeSpawnSearchTrait = defineTrait(
    "nightHomeSpawnSearch",
    { search: (): HomeSpawnSearch | null => null },
    { reach: Reach.Authority },
);

function hasFinishedBand({ rays, lit, to }: HomeSpawnBand) {
    return (
        lit.length === 0 &&
        rays.length === spawnTurns.length &&
        rays.every(({ next }) => next < to)
    );
}

/** Metres past the light a home night's creature comes out at the
 *  nearest, where the arena's wall holds no floor. */
const homeSpawnLeast = 9;

/** The bands, outermost first, a home night's creature searches down its
 *  ray from a light of `radius`, each `from` to `to` metres from the
 *  lantern. A hunter's runs from the arena's wall in to `homeSpawnLeast`.
 *  A runner's first is the wall's alone, so its run to the lantern is the
 *  whole way, and its second starts under every point the first tried, so
 *  a wall with no floor never stalls its wave. */
export function readHomeSpawnBands(radius: number, isRunner: boolean) {
    const from = radius + arenaPastRim - 1;
    const least = radius + homeSpawnLeast;
    if (!isRunner) return [{ from, to: least }];
    const wall = radius + arenaPastRim - runnerSpawnDepth;
    return [
        { from, to: wall },
        { from: wall - 1, to: least },
    ];
}

/** Radians off its lane a creature's spawn turns to, nearest first, where
 *  the lane meets no floor a route joins to the lantern: off the map, past
 *  a bank or into water, so the wave comes down the nearest open way. */
const spawnTurns = [0, 0.5, -0.5, 1, -1];

/** What `spawnSiegeCreature` brings out, and where. */
export interface SiegeSpawnOptions {
    kind: SiegeKind;
    /** The lane, from 0, it comes down, which its record keeps. */
    lane: number;
    /** Radians round the anchor of the ray it comes down. */
    angle: number;
    /** Its health; its kind's at the night's tier where left out. */
    health?: number;
    /** Metres from the anchor the ray's points start and end at: from 10
     *  m past the rim, 30 m deep, where left out. */
    from?: number;
    to?: number;
    /** Its scale on the shared creature body. */
    scale?: number;
    /** Its blow, its kind's where left out, as the Pine's boss strikes
     *  with its own. */
    blow?: ShadeBlow;
    /** Traits it comes out with beside its kind's, such as the Pine's
     *  boss's record. */
    traits?: readonly SpawnTrait[];
    /** Whether it is a runner, which goes for the lantern alone. */
    isRunner?: boolean;
    /** Whether it is a flame-biter, which goes for the lantern and bites
     *  it. */
    isFlameBiter?: boolean;
}

/** One trait a creature spawns with, as `spawn` takes it. */
type SpawnTrait = NonNullable<Parameters<typeof spawn>[1]["traits"]>[number];

/** One creature of a siege out of the dark down the ray at `angle` from
 *  `anchor`, or the nearest of `spawnTurns` off it that holds floor a
 *  route joins to the anchor: `Clear` where it came out, `Spent` where the
 *  step's spawns spent their searches, else `Blocked`. Where the dark
 *  holds no point the rays can use, it comes out on the same try at the
 *  point farthest from every player among those only players' lamps refuse, so no player's light holds a wave back; a lantern's
 *  light, its ward and the day still refuse it. The Pine's event brings
 *  its own down its roads with it. */
export function spawnSiegeCreature(
    step: AuthoritativeStep,
    siege: Entity,
    anchor: SiegeAnchor,
    field: LightField,
    options: SiegeSpawnOptions,
) {
    const out = bringOutSiegeCreature(step, siege, anchor, field, options);
    return typeof out === "string" ? out : SpawnCheck.Clear;
}

/** A creature brought out, or why none came: a success always carries
 *  its creature. */
type SiegeSpawnResult = Entity | SpawnCheck.Blocked | SpawnCheck.Spent;

/** One creature as `spawnSiegeCreature` brings it out: the creature, or
 *  why none came. */
function bringOutSiegeCreature(
    step: AuthoritativeStep,
    siege: Entity,
    anchor: SiegeAnchor,
    field: LightField,
    options: SiegeSpawnOptions,
    band?: HomeSpawnBand,
): SiegeSpawnResult {
    playerLit.length = 0;
    if (band)
        for (const { x, z, remaining, isOtherRouteUnavailable } of band.lit)
            if (
                readSettledLightDistance(field, x, z) <= -2 &&
                !isInWard(x, z, 2)
            ) {
                const point = keepPlayerLit(x, z);
                point.remaining = remaining;
                point.isOtherRouteUnavailable = isOtherRouteUnavailable;
            }
    for (const [index, turn] of spawnTurns.entries()) {
        const ray = band
            ? (band.rays[index] ??= {
                  next: band.from,
                  remaining: null,
                  isOtherRouteUnavailable: false,
              })
            : undefined;
        const spawned = spawnDownRay(
            step,
            siege,
            anchor,
            field,
            {
                ...options,
                angle: options.angle + turn,
            },
            ray,
        );
        if (spawned === SpawnCheck.Spent && band) keepLitSamples(band);
        if (spawned !== SpawnCheck.Blocked) return spawned;
    }
    const spawned = spawnInPlayerLight(
        step,
        siege,
        anchor,
        options,
        band !== undefined,
    );
    if (band) {
        if (spawned === SpawnCheck.Spent) keepLitSamples(band);
        else band.lit.length = 0;
    }
    return spawned;
}

function keepLitSamples(band: HomeSpawnBand) {
    let count = 0;
    for (const { x, z, remaining, isOtherRouteUnavailable } of playerLit) {
        const point = (band.lit[count++] ??= {
            x,
            z,
            remaining,
            isOtherRouteUnavailable,
        });
        point.x = x;
        point.z = z;
        point.remaining = remaining;
        point.isOtherRouteUnavailable = isOtherRouteUnavailable;
    }
    band.lit.length = count;
}

/** A point down a spawn's rays that only players' lights refuse, and the
 *  metres to the nearest player's character. */
interface PlayerLitPoint extends SpawnRouteProgress {
    x: number;
    z: number;
    apart: number;
}

//  The points this spawn's rays found lit by players alone, pooled.
const playerLit: PlayerLitPoint[] = [];
const playerLitPool: PlayerLitPoint[] = [];
//  Where each player's character stands, read once a fallback.
const playerFeet: { x: number; z: number }[] = [];

/** Keeps `x`, `z` as a point only players' lights refuse. */
function keepPlayerLit(x: number, z: number) {
    const point = (playerLitPool[playerLit.length] ??= {
        x: 0,
        z: 0,
        apart: 0,
        remaining: null,
        isOtherRouteUnavailable: false,
    });
    point.x = x;
    point.z = z;
    point.apart = Infinity;
    point.remaining = null;
    point.isOtherRouteUnavailable = false;
    playerLit.push(point);
    return point;
}

const byFarthest = (a: PlayerLitPoint, b: PlayerLitPoint) => b.apart - a.apart;

/** The creature `options` names out on the point of `playerLit` farthest
 *  from every player's character that holds floor a
 *  route joins to `lantern`, as `bringOutSiegeCreature` answers. Each point
 *  is tried in turn; most answer from the navmesh's islands with no
 *  search, and a search spends the step's shared budget, whose `Spent`
 *  waits a step and tries again from the farthest, as a spawn in the
 *  dark does down its rays. */
function spawnInPlayerLight(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
    options: SiegeSpawnOptions,
    keepsProgress: boolean,
): SiegeSpawnResult {
    if (playerLit.length === 0) return SpawnCheck.Blocked;
    const world = step.world;
    let feet = 0;
    for (const player of readPlayers(world)) {
        const at = findCharacter(world, player)?.get(TransformTrait)?.position;
        if (!at) continue;
        const kept = (playerFeet[feet++] ??= { x: 0, z: 0 });
        kept.x = at.x;
        kept.z = at.z;
    }
    for (const point of playerLit)
        for (let index = 0; index < feet; index++)
            point.apart = Math.min(
                point.apart,
                measureLength(
                    point.x - playerFeet[index].x,
                    point.z - playerFeet[index].z,
                ),
            );
    playerLit.sort(byFarthest);
    for (const [index, point] of playerLit.entries()) {
        const { x, z } = point;
        const check = checkSiegeSpawn(step, {
            x,
            z,
            to: lantern,
            lantern: lantern.entity,
            isEndJoined: (end) => isAtBuilding(world, end, lantern),
            routeProgress: keepsProgress ? point : undefined,
        });
        if (check === SpawnCheck.Spent) {
            playerLit.copyWithin(0, index);
            playerLit.length -= index;
            return check;
        }
        if (check !== SpawnCheck.Clear) continue;
        return bringOutAt(step, siege, lantern, options, x, z);
    }
    return SpawnCheck.Blocked;
}

/** One creature down the ray `options` names from `lantern`: the first of
 *  `spawnTries` dark points on floor a route joins to the lantern, as
 *  `bringOutSiegeCreature` answers. A point only players' lights refuse is
 *  kept in `playerLit`. */
function spawnDownRay(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
    field: LightField,
    options: SiegeSpawnOptions,
    ray?: SpawnRay,
): SiegeSpawnResult {
    const { angle, from = lantern.radius + spawnOut, to = from + 30 } = options;
    //  The light field draws the lanterns and the carried lamps alone, so a ward
    //  night refuses a road post's light too, as the ward's hold reads it.
    let tries = 0;
    const stride = to >= from ? 2 : -2;
    for (
        let out = ray?.next ?? from;
        (stride > 0 ? out <= to : out >= to) && tries < spawnTries;
        out += stride
    ) {
        const x = lantern.x + cosine(angle) * out;
        const z = lantern.z + sine(angle) * out;
        if (readLightDistance(field, x, z) > -2) {
            if (
                readSettledLightDistance(field, x, z) <= -2 &&
                !isInWard(x, z, 2)
            ) {
                const point = keepPlayerLit(x, z);
                if (ray) {
                    point.remaining = ray.remaining;
                    point.isOtherRouteUnavailable = ray.isOtherRouteUnavailable;
                }
            }
        } else if (!isInWard(x, z, 2)) {
            tries++;
            const check = checkSiegeSpawn(step, {
                x,
                z,
                to: lantern,
                lantern: lantern.entity,
                isEndJoined: (end) => isAtBuilding(step.world, end, lantern),
                routeProgress: ray,
            });
            if (check === SpawnCheck.Spent) return check;
            if (check === SpawnCheck.Clear)
                return bringOutAt(step, siege, lantern, options, x, z);
        }
        if (ray) {
            ray.next = out + stride;
            ray.remaining = null;
            ray.isOtherRouteUnavailable = false;
        }
    }
    return SpawnCheck.Blocked;
}

/** Brings a creature out at an authored point instead of searching down
 *  a road. The clear floor and room's birth budget still apply. */
export function spawnPlacedSiegeCreature(
    step: AuthoritativeStep,
    siege: Entity,
    anchor: SiegeAnchor,
    options: Omit<SiegeSpawnOptions, "angle" | "lane" | "from" | "to">,
    at: { x: number; z: number },
) {
    const check = checkSiegeSpawn(step, {
        ...at,
        to: at,
        lantern: anchor.entity,
    });
    if (check === SpawnCheck.Clear)
        bringOutAt(
            step,
            siege,
            anchor,
            { ...options, angle: 0, lane: 0 },
            at.x,
            at.z,
        );
    return check;
}

/** Spawns the creature `options` names at `x`, `z`, chasing `lantern`,
 *  and returns it. */
function bringOutAt(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
    {
        kind,
        lane,
        health: given,
        isRunner = false,
        isFlameBiter = false,
        scale,
        blow,
        traits = [],
    }: SiegeSpawnOptions,
    x: number,
    z: number,
): Entity {
    const settings = creatures[kind];
    const reach = isRunner
        ? runner.postReach
        : isFlameBiter
          ? flameBiter.postReach
          : settings.postReach === "rim"
            ? lantern.radius
            : settings.postReach;
    //  Its health and its blow's lever by the night's tier (N9-01).
    const level = siege.get(SiegeTrait)?.level ?? 2;
    const health =
        given ??
        (isRunner
            ? readRunnerHealth(level)
            : readAshenHealth(level)[ashenKinds[kind]]);
    const y = readGroundHeight(step.world, x, z);
    const creature = spawn(step, {
        position: [x, y, z],
        scale: scale ?? (isRunner ? runner.scale : readShadeScale(kind)),
        traits: [
            ...createShadeTraits(kind, lantern.entity, readAshenTier(level), {
                isRunner,
                blow:
                    blow ??
                    (kind === ShadeKind.Caster
                        ? isPineSiege(siege)
                            ? pineThrowerBrand
                            : homeThrowerBrand
                        : undefined),
            }),
            createSiegeShadeTrait(siege, lane, isRunner, isFlameBiter),
            ChaseTrait({
                speed: readSiegeRoleSpeed(
                    kind,
                    { isRunner, isFlameBiter },
                    isPineSiege(siege)
                        ? null
                        : readNightKnobs(step.world).commonSpeed,
                ),
                reach,
                target: lantern.entity,
                mode: ChaseMode.Route,
                orientToMovement: true,
            }),
            HealthTrait({ current: health, maximum: health }),
            TargetableTrait,
            ...traits,
        ],
    });
    if (kind === ShadeKind.Shade && !isRunner && !isFlameBiter)
        emitEvent(step, CommonArrivalEvent, { x, y, z }, { entity: creature });
    return creature;
}

/** Ends `siege` at `stage`, stamped with the second it ended; its
 *  creatures come apart. Every caller ends only a running siege. */
export function endSiege(
    step: AuthoritativeStep,
    siege: Entity,
    stage: SiegeEndStage,
    { preserveFallen = false }: { preserveFallen?: boolean } = {},
) {
    if (siege.has(HomeSpawnSearchTrait))
        removeTrait(step, siege, HomeSpawnSearchTrait);
    const record = siege.get(SiegeTrait);
    if (record)
        setTrait(step, siege, SiegeTrait, {
            ...record,
            stage,
            endedAtSeconds: readUnixSeconds(step),
            waveEndsAtSeconds: -1,
        });
    markOutcome(step, siege, readStageOutcome(stage));
    return destroySiegeCreatures(step, siege, { preserveFallen });
}

/** Clears the siege's creatures. Reports whether any kept body still needs
 *  the engine's reap to credit its killing hit. */
export function destroySiegeCreatures(
    step: AuthoritativeStep,
    siege: Entity,
    { preserveFallen = false }: { preserveFallen?: boolean } = {},
) {
    let isReapPending = false;
    readEach(step.world, allCreatures, ([shade], entity) => {
        if (shade.siege !== siege) return;
        if (preserveFallen && (entity.get(HealthTrait)?.current ?? 1) <= 0) {
            if (!entity.has(DownedTrait)) isReapPending = true;
            return;
        }
        destroy(step, entity);
    });
    return isReapPending;
}

/** Whether a fallen creature still awaits the engine's reap. */
export function hasUnreapedSiegeCreatures(world: World, siege: Entity) {
    return (
        findEntity(
            world,
            allCreatures,
            (entity) =>
                entity.get(SiegeShadeTrait)?.siege === siege &&
                !entity.has(DownedTrait) &&
                (entity.get(HealthTrait)?.current ?? 1) <= 0,
        ) !== undefined
    );
}

interface ClockBellStart {
    lantern: LanternLight;
    night: number;
}

/** A bench bell the clock may start once the final batch fits. */
export interface ClockBellOffer {
    radius: number;
    replaces?: Entity;
    roster?: readonly string[];
    ring: (step: AuthoritativeStep, start: ClockBellStart) => void;
}

interface ClockBellBatch {
    offers: ReadonlyMap<Entity, ClockBellOffer>;
    allowPartial: boolean;
    fits: (lists: readonly (readonly NightListed[])[]) => boolean;
}

const clockBellBatches = new WeakMap<World, ClockBellBatch[]>();

/** Gives the clock a batch to consider after this step's player orders.
 *  The clock tries batches in order and admits at most one with its stamps. */
export function offerClockBells(world: World, batch: ClockBellBatch) {
    let batches = clockBellBatches.get(world);
    if (!batches) clockBellBatches.set(world, (batches = []));
    batches.push(batch);
}

interface ClockStart {
    lantern: LanternLight;
    staker: Staker;
    offer?: ClockBellOffer;
}

interface ReadClockStarts {
    night: number;
    lanterns: readonly LanternLight[];
    offers?: ReadonlyMap<Entity, ClockBellOffer>;
    /** Whether the Pine's fight holds `lantern`'s stamp. */
    isStampHeld?: (lantern: Entity) => boolean;
}

function readClockStarts(
    world: World,
    { night, lanterns, offers, isStampHeld }: ReadClockStarts,
) {
    const starts: ClockStart[] = [];
    let isFilled = false;
    for (const lantern of lanterns) {
        if (!lantern.isLit) continue;
        const { entity, planter } = lantern;
        const stamped = lantern.bellNight === night && !isStampHeld?.(entity);
        const planned = offers?.get(entity);
        if (!stamped && !planned) continue;
        //  One walk of the sieges at the first possible start.
        if (!isFilled) readSiegedLanterns(world, night, sieged);
        isFilled = true;
        const standing = sieged.has(entity);
        const replaces = planned?.replaces;
        const offer = (
            replaces === undefined
                ? !standing && !stamped
                : standing &&
                  findSiege(world, entity, night) === replaces &&
                  !isRunning(replaces)
        )
            ? planned
            : undefined;
        if (!offer && (standing || !stamped)) continue;
        const staker =
            planter === ""
                ? "fixture"
                : readPlayers(world).find(
                      (player) =>
                          readPlayerId(player) === planter &&
                          findCharacter(world, player) !== null,
                  );
        if (staker) starts.push({ lantern, staker, offer });
    }
    return starts;
}

interface ClockStartLists {
    starts: ClockStart[];
    lists: NightListed[][];
}

interface ListClockStarts {
    starts: readonly ClockStart[];
    fighting: ReadonlySet<string>;
}

function listClockStarts(world: World, { starts, fighting }: ListClockStarts) {
    return readClockLists(
        world,
        starts.map(({ lantern, offer }) => ({
            lantern: offer ? { ...lantern, radius: offer.radius } : lantern,
            ringer: lantern.planter,
        })),
        fighting,
    );
}

interface CheckClockBatch extends ListClockStarts {
    batch: ClockBellBatch;
    starts: ClockStart[];
}

enum ClockRosterFit {
    Exact = "exact",
    Short = "short",
    Unexpected = "unexpected",
}

function readClockRosterFit(
    roster: readonly string[] | undefined,
    list: readonly NightListed[],
) {
    if (!roster) return ClockRosterFit.Exact;
    if (list.some(({ account }) => !roster.includes(account)))
        return ClockRosterFit.Unexpected;
    return list.length === roster.length
        ? ClockRosterFit.Exact
        : ClockRosterFit.Short;
}

const clockRosterFits: ClockRosterFit[] = [];

/** Checks planned bells together with ordinary stamps. A rejected repeat
 *  can move a passer to another circle, so read the lists again after
 *  each removal and keep the final lists for the start. */
function checkClockBatch(
    world: World,
    { starts, fighting, batch }: CheckClockBatch,
): ClockStartLists | undefined {
    //  Reject incomplete turnout before a home can take seats from another
    //  bell. The clock can seat a ringer already on a running list.
    starts = starts.filter(({ offer, lantern }) => {
        if (!offer?.roster) return true;
        const { roster, radius } = offer;
        if (
            roster.some(
                (account) =>
                    account !== lantern.planter && fighting.has(account),
            )
        )
            return false;
        return (
            countInCircle(world, {
                lantern: { ...lantern, radius },
                accounts: roster,
            }) === roster.length
        );
    });
    const offered = starts.filter(({ offer }) => offer).length;
    if (offered === 0 || (!batch.allowPartial && offered !== batch.offers.size))
        return undefined;
    while (starts.some(({ offer }) => offer)) {
        const lists = listClockStarts(world, { starts, fighting });
        let rejection = ClockRosterFit.Exact;
        for (const [index, { offer }] of starts.entries()) {
            const fit = readClockRosterFit(offer?.roster, lists[index]);
            clockRosterFits[index] = fit;
            if (
                fit === ClockRosterFit.Unexpected ||
                rejection === ClockRosterFit.Exact
            )
                rejection = fit;
        }
        if (rejection === ClockRosterFit.Exact)
            return batch.fits(lists) ? { starts, lists } : undefined;
        if (!batch.allowPartial) return undefined;
        //  Remove offers that took an unexpected account before rejecting
        //  short lists. The next seating pass can give defenders to their homes.
        let kept = 0;
        for (const [index, start] of starts.entries())
            if (clockRosterFits[index] !== rejection) starts[kept++] = start;
        starts.length = kept;
    }
    return undefined;
}

/** Starts clock sieges from ordinary stamps and eligible bench offers
 *  after player orders. An ordinary stamp seats the planter wherever they
 *  stand if they have a character in the room. A fixture rises free.
 *  A bench offer with an assigned roster waits for its defenders to be
 *  inside the circle. Scheduled benches check the full batch against the
 *  room's bound. The capacity bench's ordinary stamps can exceed it. */
export function startSieges(
    step: AuthoritativeStep,
    clock: NightClock,
    night: number,
    lanterns: readonly LanternLight[],
) {
    const world = step.world;
    const batches = clockBellBatches.get(world);
    if (batches) clockBellBatches.delete(world);
    if (clock.phase !== NightPhase.Night) return;
    //  The Pine's fight holds a stamp, which starts its night at the event's
    //  end, and a bench's offer, which the bench makes again. A bench that
    //  rings inside the fight lifts it for its own stamps and offers only.
    const isHeld = isPineHoldingBells(world);
    const canBenchRing = canBenchRingInPine(world);
    if (isHeld && !canBenchRing) return;
    const isStampHeld = isHeld
        ? (lantern: Entity) => !isBenchStamp(world, lantern, night)
        : undefined;
    const ordinary = readClockStarts(world, { night, lanterns, isStampHeld });
    if (ordinary.length === 0 && !batches) return;
    const fighting = new Set<string>();
    readEach(world, siegeReads, (_, siege) => {
        if (isRunning(siege))
            for (const account of readSealedAccounts(siege))
                fighting.add(account);
    });
    let chosen: ClockStartLists | undefined;
    if (batches)
        for (const batch of batches) {
            const starts = readClockStarts(world, {
                night,
                lanterns,
                offers: batch.offers,
                isStampHeld,
            });
            chosen = checkClockBatch(world, { starts, fighting, batch });
            if (chosen) break;
        }
    const starts = chosen?.starts ?? ordinary;
    if (starts.length === 0) return;
    const lists = chosen?.lists ?? listClockStarts(world, { starts, fighting });
    for (const [index, { lantern, staker, offer }] of starts.entries()) {
        offer?.ring(step, { lantern, night });
        const called = readCalledNight(
            lantern,
            staker === "fixture" ? null : readMaterials(step.world, staker),
        );
        callSiege(step, lantern, {
            night,
            level: called.level,
            stake: called.stake,
            staker,
            list: lists[index],
            isOpen: true,
        });
    }
    return chosen !== undefined;
}

//  The lanterns with a siege of the night `startSieges` starts, as
//  `findSiege` finds one, read at the pass's first bell.
const sieged = new Set<Entity>();

/** Reads into `into` each lantern `findSiege` finds a siege of on night
 *  `night`, in one walk of the siege records. */
export function readSiegedLanterns(
    world: World,
    night: number,
    into: Set<Entity>,
) {
    into.clear();
    readEach(world, siegeReads, ([record]) => {
        if (
            record.lantern !== null &&
            (record.night === night || isFirstDusk(record))
        )
            into.add(record.lantern);
    });
}

/** A building's edge may lie slightly past the light's rim. */
const wayWidth = 2;

//  Each step's defenders' characters by siege, and the flame each siege's
//  creatures drained.
let defendersOf = new Map<Entity, Entity[]>();
const spareDefenders: Entity[][] = [];
let siegesWithCreatures = new Set<Entity>();
const noDefenders: readonly Entity[] = [];
let downedDefenders = new Map<string, Entity>();
let standingDefenders = new Map<string, Entity>();
let defenderOrder = new Map<string, number>();
const orderedDefenders: string[] = [];
const defenderSieges = createQuery(ReadOnly(SiegeTrait, SiegeRosterTrait));
//  Each step's solo defender lying in the arena for the night's one
//  get-up still to come, by home siege.
let soloDownOf = new Map<Entity, Entity>();
let drained = new Map<Entity, number>();
//  Each step's bites on each siege's flame by kind.
let bitten = new Map<Entity, NightBites>();

/** Drains `flame` from `siege` this step by a bite of `kind`. */
function drainFlame(siege: Entity, kind: BiteKind, flame: number) {
    drained.set(siege, (drained.get(siege) ?? 0) + flame);
    const fullFlame = siege.get(SiegeTrait)?.fullFlame ?? 0;
    const bites = bitten.get(siege) ?? {};
    const was = bites[kind];
    bites[kind] = {
        count: (was?.count ?? 0) + 1,
        share: (was?.share ?? 0) + (fullFlame > 0 ? flame / fullFlame : 0),
    };
    bitten.set(siege, bites);
}

/** `bites` with this step's `more` added, or `bites` itself for none. */
function addBites(
    bites: Readonly<NightBites>,
    more: Readonly<NightBites> | undefined,
): NightBites {
    if (!more) return bites;
    const sum = { ...bites };
    for (const [kind, add] of Object.entries(more) as [BiteKind, KindBites][])
        sum[kind] = {
            count: (sum[kind]?.count ?? 0) + add.count,
            share: (sum[kind]?.share ?? 0) + add.share,
        };
    return sum;
}

/** Whether `creature` still stands: one killed this step is reaped on
 *  the next, and bites nothing meanwhile. */
const isStanding = (creature: Entity) =>
    (creature.get(HealthTrait)?.current ?? 0) > 0;

function clearDefenders() {
    for (const defenders of defendersOf.values()) {
        defenders.length = 0;
        spareDefenders.push(defenders);
    }
    defendersOf = new Map();
    soloDownOf = new Map();
    downedDefenders = new Map();
    standingDefenders = new Map();
    defenderOrder = new Map();
}

/** The characters of each siege's sealed roster in the room now. */
function gatherDefenders(world: World) {
    if (siegesWithCreatures.size === 0) return;
    // The room's order of players settles a tie, whoever rang.
    for (const player of readPlayers(world)) {
        const account = readPlayerId(player);
        const character = findCharacter(world, player);
        //  A knocked-out defender lies for a touch: no creature turns on it.
        if (account && character && !character.has(DownedTrait)) {
            defenderOrder.set(account, standingDefenders.size);
            standingDefenders.set(account, character);
        } else if (account && character)
            downedDefenders.set(account, character);
    }
    if (standingDefenders.size === 0 && downedDefenders.size === 0) return;
    readEach(world, defenderSieges, ([record], siege) => {
        if (!siegesWithCreatures.has(siege)) return;
        const accounts = isPineSiege(siege)
            ? undefined
            : readSealedAccounts(siege);
        const lying =
            accounts?.length === 1 && downedDefenders.get(accounts[0]);
        if (lying && !record.isGetUpSpent && isInArenaHold(world, siege, lying))
            soloDownOf.set(siege, lying);
        if (standingDefenders.size === 0 || accounts?.length === 0) return;
        const defenders = spareDefenders.pop() ?? [];
        defendersOf.set(siege, defenders);
        // The Pine turns on any player in the fight, in room order.
        if (!accounts) {
            for (const character of standingDefenders.values())
                if (isInPineFight(siege, character)) defenders.push(character);
            return;
        }
        // The short sealed list takes room order without allocating a sort.
        orderedDefenders.length = 0;
        for (const account of accounts) {
            const order = defenderOrder.get(account);
            if (order === undefined) continue;
            let index = orderedDefenders.length;
            while (
                index > 0 &&
                (defenderOrder.get(orderedDefenders[index - 1]) ?? 0) > order
            ) {
                orderedDefenders[index] = orderedDefenders[index - 1];
                index--;
            }
            orderedDefenders[index] = account;
        }
        for (const account of orderedDefenders) {
            const character = standingDefenders.get(account);
            if (character) defenders.push(character);
        }
    });
}

//  Each lantern's anchor by its entity, the first of the step's list, so
//  each creature finds its own without a walk of every lantern. Written
//  in place.
let anchorOf = new Map<Entity, SiegeAnchor>();

/** Indexes `lanterns` into `anchorOf`, the first anchor of an entity
 *  kept, as a walk of the list finds it. */
function indexAnchors(lanterns: readonly SiegeAnchor[]) {
    anchorOf = new Map();
    for (const anchor of lanterns)
        if (!anchorOf.has(anchor.entity)) anchorOf.set(anchor.entity, anchor);
}

/** Tends each night's brands and heavy blows at its ward,
 *  hunting defenders outside the light. */
export function tendCreatures(
    step: AuthoritativeStep,
    lanterns: readonly SiegeAnchor[],
    claimLights: readonly ClaimLight[],
) {
    const world = step.world;
    clearDefenders();
    if (findEntity(world, siegeRecords)) gatherWards(claimLights);
    else wardLights.length = 0;
    sweepHunterWays(step);
    drained = new Map();
    bitten = new Map();
    burst.length = 0;
    gatherRecentRunnerBursts(step);
    if (!gatherPlantedRunners(world)) return;
    gatherDefenders(world);
    indexAnchors(lanterns);
    updateEach(
        step,
        siegeShades,
        ([creature, shade, chase, { position }], entity) => {
            //  Anchored again below on each tick a runner stands planted,
            //  so one that unplants, leads or turns from a runner is not.
            if (chase.crowdAnchored) chase.crowdAnchored = false;
            const lantern = shade.lantern
                ? anchorOf.get(shade.lantern)
                : undefined;
            //  A guardian in a siege is the Pine's boss alone.
            if (
                !lantern ||
                !creature.siege ||
                shade.kind === ShadeKind.Watcher ||
                (isGuardianKind(shade.kind) && !entity.has(PineBossTrait))
            )
                return;
            //  Read field by field, as `get` copies the whole siege record,
            //  for each creature each step.
            if (!creature.siege.has(SiegeTrait)) return;
            if (isHomeLead(creature.siege)) {
                waitAtRim(step, entity, chase, lantern);
                return;
            }
            tendSiegeCreature(step, entity, chase, {
                siege: creature.siege,
                kind: shade.kind,
                position,
                lantern,
                baseFlame: readSiegeBaseFlame(creature.siege),
                isPine: isPineSiege(creature.siege),
                isRunner: creature.isRunner,
                isFlameBiter: creature.isFlameBiter,
            });
        },
    );
    if (burst.length) {
        const clearAtSeconds = readGameSecondsAfter(
            step,
            runnerBurstClearSeconds,
        );
        addOrSetTrait(step, world, RecentRunnerBurstsTrait, {
            places: [
                ...visibleRunnerBursts,
                ...burst.map(({ x, z, radius }) => ({
                    x,
                    z,
                    radius,
                    clearAtSeconds,
                })),
            ],
        });
        for (const { entity, x, y, z, siege } of burst) {
            if (entity.isAlive()) destroy(step, entity);
            emitEvent(
                step,
                RunnerBurstEvent,
                { x, y, z, clearAtSeconds },
                {
                    entity: siege,
                },
            );
        }
    }
    for (const [siege, flame] of drained) {
        const record = siege.get(SiegeTrait);
        //  A night already out or ended takes no more bites.
        if (!record || record.flame <= 0 || isSiegeEndStage(record.stage))
            continue;
        const left = record.flame - flame;
        //  Three bursts of a third leave a float's remainder, which is out.
        if (left <= spentFlame * record.fullFlame)
            putOutFlame(step, siege, { bites: bitten.get(siege) });
        else
            setTrait(step, siege, SiegeTrait, {
                ...record,
                flame: left,
                lowestFlame: Math.min(
                    record.lowestFlame,
                    left / record.fullFlame,
                ),
                bites: addBites(record.bites, bitten.get(siege)),
            });
    }
}

/** Takes a Warden strike from the flame immediately, before a player
 *  can bank an ember on the same step. */
export function notePineTreeBlow(
    step: AuthoritativeStep,
    siege: Entity,
    bite: number,
) {
    const record = siege.get(SiegeTrait);
    if (!record) return;
    const flame = record.flame - bite;
    if (flame <= spentFlame * record.fullFlame) {
        putOutFlame(step, siege, {});
        return;
    }
    setTrait(step, siege, SiegeTrait, {
        ...record,
        flame,
        lowestFlame: Math.min(record.lowestFlame, flame / record.fullFlame),
    });
}

/** Puts `siege`'s flame out with this step's `bites`, and ends its night
 *  lost to the flame, or to a runner's burst where the burst alone took
 *  what was left, so no ember banked on the next tick keeps the night. A cause
 *  written before stays, and `isBurst` sets the burst's where a playtest
 *  names it. The room's own loss, which a playtest's loss takes too. */
export function putOutFlame(
    step: AuthoritativeStep,
    siege: Entity,
    {
        bites,
        isBurst: isNamedBurst,
    }: { bites?: Readonly<NightBites>; isBurst?: boolean },
) {
    const record = siege.get(SiegeTrait);
    //  A night already ended keeps its stage, its end and its cause.
    if (!record || !isRunning(siege)) return;
    const isBurst = isNamedBurst ?? isBurstLoss(record, bites);
    setTrait(step, siege, SiegeTrait, {
        ...record,
        flame: 0,
        lowestFlame: 0,
        bites: addBites(record.bites, bites),
        lostTo:
            record.lostTo !== SiegeLoss.None
                ? record.lostTo
                : isBurst
                  ? SiegeLoss.Runner
                  : SiegeLoss.Flame,
    });
    //  The Pine's event ends its own night, with its end and its bell's
    //  rest, on its next step, as it reads the flame out.
    if (!isPineSiege(siege)) endSiege(step, siege, SiegeStage.Lost);
}

/** `readBaseFlame` of `siege`'s record, read field by field. */
const readSiegeBaseFlame = (siege: Entity) =>
    measureBaseFlame(
        readField(siege, SiegeTrait, "fullFlame") ?? 0,
        readField(siege, SiegeTrait, "boost") ?? BoostStep.None,
    );

/** Holds `entity` at `lantern`'s rim, striking nothing, as a home night's
 *  creature waits through its bell's lead. */
function waitAtRim(
    step: AuthoritativeStep,
    entity: Entity,
    chase: WardChase,
    lantern: SiegeAnchor,
) {
    chase.mode = ChaseMode.Route;
    chase.approachSlots = false;
    chase.target = lantern.entity;
    chase.reach = lantern.radius + channelReach;
    cancelCast(step, entity);
    strikeAt(step, entity, { target: null, isHeld: true });
}

//  The runners that burst at this step, taken away after the walk.
const burst: (RunnerPlace & { entity: Entity; siege: Entity; y: number })[] =
    [];

/** Metres past the rim a home night's heavy stands for its blow. */
export const channelReach = 1;

//  Each step's lit wards.
const wardLights: ClaimLight[] = [];

/** Files `claimLights`, every claim's light burning this step, a road
 *  post's with a lantern's: the lit wards, as the ward's hit rule reads
 *  them. */
export function gatherWards(claimLights: readonly ClaimLight[]) {
    wardLights.length = 0;
    for (const light of claimLights) wardLights.push(light);
}

/** Whether `x`, `z` stands inside a lit ward, a claim's light, its rim
 *  included, as the ward's hit rule reads it, or within `margin` metres
 *  past its rim. The wards are the last step's where a siege's spawn
 *  reads them, before this step's are gathered. */
export function isInWard(x: number, z: number, margin = 0) {
    for (const ward of wardLights)
        if (measureLength(x - ward.x, z - ward.z) <= ward.radius + margin)
            return true;
    return false;
}

/** What `tendSiegeCreature` reads beside the step, the creature and its
 *  chase. */
interface WardCreature {
    siege: Entity;
    kind: ShadeKind;
    position: { x: number; y: number; z: number };
    lantern: SiegeAnchor;
    /** Its night's full flame before the boost, which a home night's
     *  strikes take shares of, so a bigger flame is a bigger buffer. */
    baseFlame: number;
    isPine: boolean;
    isRunner: boolean;
    isFlameBiter: boolean;
}

/** The chase of a siege creature, as `tendSiegeCreature` steers
 *  it. */
type WardChase = Pick<
    TraitRecord<typeof ChaseTrait>,
    "target" | "reach" | "mode" | "approachSlots" | "crowdAnchored"
>;

/** A siege creature by its role: a runner goes for the lantern,
 *  a flame-biter bites it, a caster casts at the flame from its ring, a
 *  heavy strikes the flame and turns on a player near it, and a hunter
 *  comes for the players. */
function tendSiegeCreature(
    step: AuthoritativeStep,
    entity: Entity,
    chase: WardChase,
    creature: WardCreature,
) {
    if (creature.isRunner) tendRunner(step, entity, chase, creature);
    else if (creature.isFlameBiter)
        tendFlameBiter(step, entity, chase, creature);
    else if (creature.kind === ShadeKind.Caster)
        tendWardThrower(step, entity, chase, creature);
    else if (isHeavyBodied(creature.kind))
        tendWardHeavy(step, entity, chase, creature);
    else tendHunter(step, entity, chase, creature);
}

/** The speed a home night's creature of `kind` keeps in its role: a
 *  runner's own, a flame-biter's `flameBiterSpeed`, a hunter's the knobs'
 *  `commonSpeed` where they set one, else `nightCommonSpeed`, and any
 *  other its kind's. */
function readSiegeRoleSpeed(
    kind: ShadeKind,
    { isRunner, isFlameBiter }: { isRunner: boolean; isFlameBiter: boolean },
    commonSpeed: number | null,
) {
    if (isRunner) return runner.speed;
    if (isFlameBiter) return flameBiterSpeed;
    if (kind === ShadeKind.Shade) return commonSpeed ?? nightCommonSpeed;
    return readKindSpeed(kind);
}

/** The speed a creature keeps in its role, if it belongs to a siege. */
export function readSiegeSpeed(
    entity: Entity,
    commonSpeed: number | null = null,
): number | undefined {
    //  By field, as `get` copies the whole record, for each creature each
    //  step.
    const siege = readField(entity, SiegeShadeTrait, "siege");
    if (!siege?.has(SiegeTrait)) return undefined;
    const kind = readField(entity, ShadeTrait, "kind");
    return kind === undefined
        ? undefined
        : readSiegeRoleSpeed(
              kind,
              {
                  isRunner:
                      readField(entity, SiegeShadeTrait, "isRunner") ?? false,
                  isFlameBiter:
                      readField(entity, SiegeShadeTrait, "isFlameBiter") ??
                      false,
              },
              isPineSiege(siege) ? null : commonSpeed,
          );
}

/** Metres from the post a hunter's chase stops it at to strike the
 *  lantern, the common's post reach, and the most past it it strikes
 *  from. */
const hunterPostReach = 1.4;
const lanternStrikeSlack = 0.6;
/** Metres nearer its player a hunter must come to count as making its
 *  way, the metres it must move itself to count the same, as after a
 *  player who outruns it, and the seconds it strikes the lantern once it
 *  finds neither. */
const hunterProgressMetres = 0.5;
const hunterStrideMetres = 1.5;
const lanternTurnSeconds = 6;

/** A hunter's way to its player, the room's own: the player, the nearest
 *  it came, where it stood and the game seconds when it last made its
 *  way, and until when it strikes the lantern instead. */
interface HunterWay {
    target: Entity | null;
    nearest: number;
    fromX: number;
    fromZ: number;
    sinceSeconds: number;
    lanternUntilSeconds: number;
}
const hunterWays = new WeakMap<World, Map<Entity, HunterWay>>();

/** Whether the navmesh's islands say no route joins `from` to `to`, or
 *  `to` stands off the floor; false where only a search could tell. */
type Point = Readonly<{ x: number; y: number; z: number }>;
function isCutOff(world: World, from: Point, to: Point) {
    const reach = readNavMeshReachability(world, { from, to });
    return (
        reach === NavMeshReachability.NoRoute ||
        reach === NavMeshReachability.DestinationOffMesh
    );
}

//  The answers of `isCutOff` for the hunter `tendHunter` tends now, by the
//  player each was asked of. Neither the hunter's feet nor a player's move
//  through its turn, so each pair asks the navmesh once: a repeat answers
//  the same and renews the same routes' tiles at the same time.
let cutOffOf = new Map<Entity, boolean>();

/** `isCutOff` from the feet of the hunter `tendHunter` tends now to
 *  `player`'s `feet`, asked of the navmesh once a turn. */
function isCutOffFrom(world: World, from: Point, player: Entity, feet: Point) {
    let answer = cutOffOf.get(player);
    if (answer === undefined) {
        answer = isCutOff(world, from, feet);
        cutOffOf.set(player, answer);
    }
    return answer;
}

/** Forgets the way of each hunter that has gone. */
function sweepHunterWays(step: AuthoritativeStep) {
    const ways = hunterWays.get(step.world);
    if (!ways) return;
    for (const hunter of ways.keys())
        if (!hunter.isAlive()) ways.delete(hunter);
}

/** A home night's hunter: it comes for the nearest standing defender
 *  anywhere in the arena, in the light or out, and bites with the common's
 *  blow. While a solo lies for the night's get-up, it holds round the
 *  body. While none stands otherwise, or once it has neither come nearer
 *  its player nor moved for `hunterUnreachableSeconds`, as below one on a
 *  building, it strikes the lantern for `lanternTurnSeconds`, so no
 *  creature stands idle. */
function tendHunter(
    step: AuthoritativeStep,
    entity: Entity,
    chase: WardChase,
    { siege, kind, position, lantern, baseFlame, isPine }: WardCreature,
) {
    //  Through its wind-up it keeps its player. On its run in on a turn it
    //  keeps one a route reaches, so two players crossing at one distance
    //  never turn it, unless it gives up for the lantern.
    const defenders = defendersOf.get(siege) ?? [];
    cutOffOf = new Map();
    const windingUpOn =
        entity.has(CastingTrait) && chase.target !== siege
            ? chase.target
            : null;
    const onBeat = readCommonQuarry(entity);
    const runningFeet = onBeat?.get(TransformTrait)?.position;
    const runningInOn =
        onBeat &&
        runningFeet &&
        holdsTurnOn(onBeat, entity) &&
        defenders.includes(onBeat) &&
        (isPine || isInArena(runningFeet, lantern)) &&
        !isCutOffFrom(step.world, position, onBeat, runningFeet)
            ? onBeat
            : null;
    const picked =
        windingUpOn && defenders.includes(windingUpOn)
            ? windingUpOn
            : readHuntersPlayer(step, entity, {
                  siege,
                  kind,
                  position,
                  lantern,
                  isPine,
              });
    const hunted = picked && runningInOn ? runningInOn : picked;
    //  While a solo lies for the night's get-up, the flame's drain is the
    //  down's whole cost: the hunter holds round the body, striking
    //  nothing, and no blow lands on a downed player (`mayTell`).
    const lying = hunted ? null : (soloDownOf.get(siege) ?? null);
    //  On its player, the beat steers it as it steers a common by day: its
    //  place, its turn and its brake. Its chase here only starts it.
    huntOnBeat(step, entity, hunted);
    chase.mode = ChaseMode.Route;
    const postReach = readTreeReach(isPine, hunterPostReach);
    //  A player with no tell clock, as one continued from an older
    //  checkpoint, has no beat to steer it there, so its chase does.
    const isOffBeat = !!hunted && !hunted.has(TellClockTrait);
    if (lying) {
        chase.approachSlots = false;
        chase.target = lying;
        chase.reach = measureStandOff(kind);
    } else if (
        !hunted ||
        chase.target === siege ||
        chase.target === null ||
        (isOffBeat && chase.target !== hunted)
    ) {
        chase.approachSlots = false;
        chase.target = hunted ?? siege;
        chase.reach = hunted ? measureStandOff(kind) : postReach;
    }
    const isFlinched = isFlinching(step, entity);
    strikeAt(step, entity, { target: hunted, isHeld: isFlinched });
    const toPost = measureLength(
        position.x - lantern.x,
        position.z - lantern.z,
    );
    noteWardBlow(
        step,
        entity,
        siege,
        !hunted &&
            !lying &&
            !isFlinched &&
            toPost <= postReach + lanternStrikeSlack,
        {
            windUp: blowSeconds.common.windUp,
            intervalSeconds: hunterLanternBlow.intervalSeconds,
            flame: hunterLanternBlow.share * baseFlame,
            kind: BiteKind.Hunter,
        },
    );
}

/** The player `hunter` comes for: the nearest standing defender in the
 *  arena, kept while it makes its way nearer, or null while it strikes
 *  the lantern. */
function readHuntersPlayer(
    step: AuthoritativeStep,
    hunter: Entity,
    {
        siege,
        position,
        lantern,
        kind,
        isPine,
    }: Pick<WardCreature, "siege" | "position" | "lantern" | "kind" | "isPine">,
) {
    let ways = hunterWays.get(step.world);
    if (!ways) {
        ways = new Map();
        hunterWays.set(step.world, ways);
    }
    const now = readGameSeconds(step);
    const way = ways.get(hunter);
    if (way && now < way.lanternUntilSeconds) return null;
    //  The nearest it can reach, else the nearest, whose give-up below
    //  turns it on the lantern.
    const arena = { within: Infinity, arena: isPine ? undefined : lantern };
    const nearest =
        findDefender(siege, position, {
            ...arena,
            isReachable: (feet, defender) =>
                !isCutOffFrom(step.world, position, defender, feet),
        }) ?? findDefender(siege, position, arena);
    if (!nearest) {
        ways.delete(hunter);
        return null;
    }
    const feet = nearest.get(TransformTrait)?.position;
    const away = feet
        ? measureLength(
              feet.x - position.x,
              feet.y - position.y,
              feet.z - position.z,
          )
        : 0;
    if (!way || way.target !== nearest) {
        ways.set(hunter, {
            target: nearest,
            nearest: away,
            fromX: position.x,
            fromZ: position.z,
            sinceSeconds: now,
            lanternUntilSeconds: -1,
        });
        return nearest;
    }
    //  Its own stride counts only after a player it could reach, past the
    //  reach the check below ends at, by the same measure: along a route
    //  that reaches the player, never beneath one on a ledge, where the
    //  route is refused and it follows nowhere however far it walks.
    //  An approach slot's point stands on the floor beside its player, so
    //  a route to one is whole beneath a ledge or below an island too: the
    //  player's own point must be on the floor and joined to the hunter's,
    //  as a route to it would need.
    const isReached =
        !feet || !isCutOffFrom(step.world, position, nearest, feet);
    const isRouteWhole =
        hunter.has(ChaseRouteTrait) &&
        !readField(hunter, ChaseRouteTrait, "isPartial") &&
        readField(hunter, ChaseRouteTrait, "refusal") === null &&
        isReached;
    //  A common waiting on its place round a player it can reach comes no
    //  nearer by design, and is still on its player.
    const placeGap = readPlaceGap(hunter);
    const isWaiting =
        isReached && placeGap !== undefined && placeGap <= hunterStrideMetres;
    const isFollowing =
        isRouteWhole &&
        away > measureStandOff(kind) + hunterProgressMetres &&
        measureLength(position.x - way.fromX, position.z - way.fromZ) >=
            hunterStrideMetres;
    //  Coming nearer counts only toward a player it can reach, so one
    //  beneath a player on a ledge or a floor no route joins gives up.
    if (
        (isReached &&
            (away < way.nearest - hunterProgressMetres ||
                away <= measureStandOff(kind) + hunterProgressMetres)) ||
        isFollowing ||
        isWaiting
    ) {
        way.nearest = away;
        way.fromX = position.x;
        way.fromZ = position.z;
        way.sinceSeconds = now;
    } else if (now - way.sinceSeconds >= hunterUnreachableSeconds) {
        way.target = null;
        way.lanternUntilSeconds = now + lanternTurnSeconds;
        return null;
    }
    return nearest;
}

export { findOverlappingRunnerPlace };

interface PlantedRunner extends RunnerPlace {
    entity: Entity;
    burstAtSeconds: number;
    isStationary: boolean;
    keepsPlace: boolean;
    delaysBurst: boolean;
}

/** The last position the runner anchored, kept through a room checkpoint. */
const RunnerAnchorTrait = defineTrait(
    "nightRunnerAnchor",
    { x: 0, z: 0 },
    { reach: Reach.Authority },
);

interface RecentRunnerBurst extends RunnerPlace {
    clearAtSeconds: number;
}

const RecentRunnerBurstsTrait = defineTrait(
    "nightRecentRunnerBursts",
    { places: () => [] as RecentRunnerBurst[] },
    { reach: Reach.Authority },
);

// The ring in effectFiles.ts lasts 0.55 s at up to 1.13 times that life.
export const runnerBurstClearSeconds = 0.65;
const visibleRunnerBursts: RecentRunnerBurst[] = [];

function gatherRecentRunnerBursts(step: AuthoritativeStep) {
    visibleRunnerBursts.length = 0;
    const places = step.world.get(RecentRunnerBurstsTrait)?.places;
    if (!places) return;
    for (const place of places)
        if (readSecondsUntil(step, place.clearAtSeconds) > 0)
            visibleRunnerBursts.push(place);
    if (!visibleRunnerBursts.length)
        removeTrait(step, step.world, RecentRunnerBurstsTrait);
}

// Per-step scratch. Only the anchor and burst traits carry state across steps.
let runnerPlants = new Map<Entity, PlantedRunner>();
const runnerPlantPool: PlantedRunner[] = [];
let runnerPlantCount = 0;
const plantedRunners: PlantedRunner[] = [];
const reservedRunnerPlants: PlantedRunner[] = [];
const runnerPlace: RunnerPlace = { x: 0, z: 0, radius: 0 };

/** Gives standing anchors first claim on their spots after a shove. */
function compareRunnerPlants(one: PlantedRunner, other: PlantedRunner) {
    if (one.isStationary !== other.isStationary)
        return one.isStationary ? -1 : 1;
    return (
        one.burstAtSeconds - other.burstAtSeconds ||
        one.entity.id() - other.entity.id()
    );
}

function noteRunnerPlant(
    entity: Entity,
    position: Point,
    burstAtSeconds: number,
    isStationary: boolean,
) {
    const index = runnerPlantCount++;
    const plant = (runnerPlantPool[index] ??= {
        entity,
        x: 0,
        z: 0,
        radius: 0,
        burstAtSeconds,
        isStationary,
        keepsPlace: false,
        delaysBurst: false,
    });
    plant.entity = entity;
    plant.x = position.x;
    plant.z = position.z;
    plant.radius = readRunnerRadius(entity);
    plant.burstAtSeconds = burstAtSeconds;
    plant.isStationary = isStationary;
    plant.keepsPlace = false;
    plant.delaysBurst = false;
    return plant;
}

function readRunnerRadius(entity: Entity) {
    return (
        readField(entity, CharacterCapsuleTrait, "radius") ??
        defaultCharacterCapsule.radius
    );
}

/** Keeps one claim for each clear spot before any runner can burst. */
function gatherPlantedRunners(world: World) {
    plantedRunners.length = 0;
    reservedRunnerPlants.length = 0;
    runnerPlants = new Map();
    runnerPlantCount = 0;
    siegesWithCreatures = new Set();
    let hasCreatures = false;
    readEach(
        world,
        siegeShades,
        ([creature, , chase, { position }], entity) => {
            hasCreatures = true;
            if (creature.siege) siegesWithCreatures.add(creature.siege);
            if (
                !creature.isRunner ||
                creature.burstAtSeconds < 0 ||
                (readField(entity, HealthTrait, "current") ?? 0) <= 0
            )
                return;
            const anchor = entity.get(RunnerAnchorTrait);
            const isStationary =
                chase.crowdAnchored &&
                anchor?.x === position.x &&
                anchor.z === position.z;
            const plant = noteRunnerPlant(
                entity,
                position,
                creature.burstAtSeconds,
                isStationary,
            );
            runnerPlants.set(entity, plant);
            plantedRunners.push(plant);
        },
    );
    if (plantedRunners.length > 1) plantedRunners.sort(compareRunnerPlants);
    for (const plant of plantedRunners) {
        plant.keepsPlace = !findOverlappingRunnerPlace(
            plant,
            reservedRunnerPlants,
        );
        if (plant.keepsPlace) reservedRunnerPlants.push(plant);
    }
    // Give every anchor touched by a displaced runner a separation step.
    for (const plant of plantedRunners) {
        if (plant.keepsPlace) continue;
        for (const anchor of reservedRunnerPlants)
            if (runnerPlacesOverlap(plant, anchor)) anchor.delaysBurst = true;
    }
    return hasCreatures;
}

/** Metres past its post reach a runner plants from, as its chase stops it
 *  a little short. */
export const runnerPlantSlack = 0.6;

/** A planted runner's chase reach, past any distance a map spans, so its
 *  chase holds the siege as its target and stands it for its fuse where
 *  it planted: the fuse's tell is a creature that has stopped. A number
 *  the wire carries, which writes an infinity as null. */
const plantedReach = 1_000_000;

/** The reach to the flame from the trunk's edge at the Pine, and from
 *  the post at home. */
const readTreeReach = (isPine: boolean, reach: number) =>
    isPine ? pineTrunk.solidRadius + reach : reach;

/** A runner fuses only on a clear spot near the lantern. */
function tendRunner(
    step: AuthoritativeStep,
    entity: Entity,
    chase: WardChase,
    { siege, position, lantern, isPine }: WardCreature,
) {
    huntOnBeat(step, entity, null);
    chase.mode = ChaseMode.Route;
    chase.approachSlots = false;
    chase.target = siege;
    const reach = readTreeReach(isPine, runner.postReach);
    chase.reach = reach;
    strikeAt(step, entity, { target: null, isHeld: true });
    const record = entity.get(SiegeShadeTrait);
    if (!record || (readField(entity, HealthTrait, "current") ?? 0) <= 0)
        return;
    const plant = runnerPlants.get(entity);
    if (!plant?.keepsPlace) {
        const isInPlantReach =
            measureLength(position.x - lantern.x, position.z - lantern.z) <=
            reach + runnerPlantSlack;
        if (isInPlantReach) chase.reach = plantedReach;
        if (record.burstAtSeconds >= 0) {
            if (entity.has(RunnerAnchorTrait))
                removeTrait(step, entity, RunnerAnchorTrait);
            setTrait(step, entity, SiegeShadeTrait, { burstAtSeconds: -1 });
            return;
        }
        if (!isInPlantReach) return;
        runnerPlace.x = position.x;
        runnerPlace.z = position.z;
        runnerPlace.radius = readRunnerRadius(entity);
        if (findOverlappingRunnerPlace(runnerPlace, reservedRunnerPlants))
            return;
        const burstAtSeconds = readGameSecondsAfter(step, runner.fuseSeconds);
        setTrait(step, entity, SiegeShadeTrait, { burstAtSeconds });
        addTrait(step, entity, RunnerAnchorTrait, {
            x: position.x,
            z: position.z,
        });
        reservedRunnerPlants.push(
            noteRunnerPlant(entity, position, burstAtSeconds, false),
        );
        chase.crowdAnchored = true;
        return;
    }
    chase.reach = plantedReach;
    chase.crowdAnchored = true;
    if (!plant.isStationary)
        addOrSetTrait(step, entity, RunnerAnchorTrait, {
            x: position.x,
            z: position.z,
        });
    if (
        plant.delaysBurst ||
        readSecondsUntil(step, record.burstAtSeconds) > 0 ||
        findOverlappingRunnerPlace(plant, visibleRunnerBursts)
    )
        return;
    drainFlame(siege, BiteKind.Runner, runner.burstPoints);
    burst.push({
        entity,
        siege,
        x: position.x,
        y: position.y,
        z: position.z,
        radius: plant.radius,
    });
}

/** A flame-biter runs to the lantern past every player,
 *  never turns on one, and bites the flame for `flameBiter.bitePoints`
 *  every `flameBiter.intervalSeconds` from the post, each bite after the
 *  common's wind-up, until it is killed. A flinch holds its bite, and the
 *  next starts with a whole wind-up. */
function tendFlameBiter(
    step: AuthoritativeStep,
    entity: Entity,
    chase: WardChase,
    { siege, position, lantern, isPine }: WardCreature,
) {
    huntOnBeat(step, entity, null);
    chase.mode = ChaseMode.Route;
    chase.approachSlots = false;
    chase.target = siege;
    const reach = readTreeReach(isPine, flameBiter.postReach);
    chase.reach = reach;
    const isFlinched = isFlinching(step, entity);
    strikeAt(step, entity, { target: null, isHeld: true });
    const toPost = measureLength(
        position.x - lantern.x,
        position.z - lantern.z,
    );
    noteWardBlow(
        step,
        entity,
        siege,
        !isFlinched && toPost <= reach + lanternStrikeSlack,
        flameBiterBite,
    );
}

/** A flame-biter's bite on the lantern, as `noteWardBlow` steps it. */
const flameBiterBite = {
    windUp: blowSeconds.common.windUp,
    intervalSeconds: flameBiter.intervalSeconds,
    flame: flameBiter.bitePoints,
    kind: BiteKind.FlameBiter,
};

const brandOrder: number[] = [];
const brandDistances: number[] = [];

function compareBrandReach(left: number, right: number) {
    return brandDistances[left] - brandDistances[right];
}

//  The sight from the thrower `findBrandTarget` last looked from, this
//  step, to each defender it looked at, so its chase's reach takes the
//  answer rather than casting the same ray again. Written in place.
let sightFrom: Entity | null = null;
const sightTo: Entity[] = [];
const sightIs: boolean[] = [];

/** The nearest defender `thrower` can brand under its cast rules. Equal
 *  reaches keep room order, so the first visible defender still wins ties. */
function findBrandTarget(world: World, siege: Entity, thrower: Entity) {
    sightFrom = thrower;
    sightTo.length = 0;
    sightIs.length = 0;
    const defenders = defendersOf.get(siege);
    if (!defenders?.length) return null;
    const { settings } = throwerBrand;
    const range = measureStrikeReach(ShadeKind.Caster);
    brandOrder.length = 0;
    for (let index = 0; index < defenders.length; index++) {
        const distance = measureAbilityReach(
            thrower,
            defenders[index],
            settings,
        );
        if (distance > range) continue;
        brandDistances[index] = distance;
        brandOrder.push(index);
    }
    if (brandOrder.length > 1) brandOrder.sort(compareBrandReach);
    for (const index of brandOrder) {
        const defender = defenders[index];
        const refusal = checkTarget(world, thrower, defender, {
            hostile: true,
            range,
            sight: true,
        });
        //  The check looks last, so a refusal for sight is its answer.
        if (refusal === undefined || refusal === Refusal.NoLineOfSight) {
            sightTo.push(defender);
            sightIs.push(refusal === undefined);
        }
        if (refusal === undefined) return defender;
    }
    return null;
}

/** Metres from `quarry` `thrower`'s chase stops at, by the sight
 *  `findBrandTarget` measured this step where it looked at `quarry`. */
function readWardThrowReach(world: World, thrower: Entity, quarry: Entity) {
    const known = sightFrom === thrower ? sightTo.indexOf(quarry) : -1;
    return known >= 0
        ? readSightedThrowReach(sightIs[known])
        : readThrowReach(world, thrower, quarry);
}

/** A night's thrower hunts its defenders and never the lantern: it brands
 *  one in range and sight, keeping its target through the wind-up while
 *  the defender stays in the fight, and else closes on the nearest by its
 *  route until it sees one. With no defender standing it stands off the
 *  light. */
function tendWardThrower(
    step: AuthoritativeStep,
    entity: Entity,
    chase: WardChase,
    { siege, position, lantern, isPine }: WardCreature,
) {
    sightFrom = null;
    const defenders = defendersOf.get(siege) ?? noDefenders;
    const throwingAt = isThrowerBrand(
        readField(entity, CastingTrait, "ability"),
    )
        ? chase.target
        : null;
    const hunted =
        throwingAt && defenders.includes(throwingAt)
            ? throwingAt
            : findBrandTarget(step.world, siege, entity);
    const quarry =
        hunted ??
        findDefender(siege, position, {
            within: Infinity,
            ...(!isPine && { arena: lantern }),
        });
    chase.mode = ChaseMode.Route;
    chase.approachSlots = false;
    chase.target = quarry ?? siege;
    chase.reach = quarry
        ? readWardThrowReach(step.world, entity, quarry)
        : lantern.radius + throwerStandOffPastRim;
    //  The bell's lead holds it at the rim (`waitAtRim`), and from the
    //  first wave a home night's creatures strike in the light too.
    strikeAt(step, entity, {
        target: hunted,
        isHeld: isFlinching(step, entity),
    });
}

/** Metres past the rim a thrower with no defender to hunt stands off. */
const throwerStandOffPastRim = 10;

/** Metres a kneeling or striking boss's chase reaches, so it stands where
 *  it is. */
const kneelHoldReach = 1_000;
/** Metres from a player's middle the Pine's boss closes to: inside its
 *  slam's ring by the slack, as every kind's stand-off. */
const bossStandOff = pineBossBlow.reach - strikeSlack * pineBossScale;

/** Metres past the rim a heavy strikes the ward from at the most, past
 *  where its chase stops it. */
const heavyRimSlack = 0.5;

/** Whether the boss's `feet` stand within its strike's reach of the
 *  trunk at `tree`, where it swings from. */
const isBesideTrunk = (feet: Point, tree: SiegeAnchor) =>
    measureLength(feet.x - tree.x, feet.z - tree.z) <=
    pineTrunk.solidRadius + pineBossTree.strikeReach;

/** Ends the boss's hunt, leaving its prey off its list for the rest. */
function endWardenHunt(step: AuthoritativeStep, warden: Entity) {
    const target = warden.get(PineBossHuntTrait)?.target;
    if (!target) return;
    if (target.isAlive())
        addOrSetTrait(step, target, PineBossRestTrait, {
            untilSeconds: readGameSecondsAfter(step, pineBossHold.restSeconds),
        });
    setTrait(step, warden, PineBossHuntTrait, {
        target: null,
        sinceSeconds: readGameSeconds(step),
    });
}

/** Whether the boss may hunt `defender` at `feet`: inside its leash round
 *  `tree` and not resting from it. */
function isWardenPrey(
    step: AuthoritativeStep,
    tree: SiegeAnchor,
    feet: Point,
    defender: Entity,
) {
    const rest = defender.get(PineBossRestTrait);
    return (
        measureLength(feet.x - tree.x, feet.z - tree.z) <= pineBossHold.leash &&
        (!rest || readSecondsUntil(step, rest.untilSeconds) <= 0)
    );
}

/** A ward night's heavy (R3-1): it walks to the rim and strikes the ward,
 *  each blow taking `heavyWardBlow.flame`. It turns on one of its roster
 *  outside every lit ward within `heavyWardReach.turnReach` of it, whom
 *  its claw strikes for its blow, and gives that player up past the leash
 *  or inside a ward. A shot plays no part, so a heavy shot from farther
 *  off stays on the ward. It takes no rim slot (M-42), and a flinch ends
 *  its run of blows on the ward. */
function tendWardHeavy(
    step: AuthoritativeStep,
    entity: Entity,
    chase: WardChase,
    { siege, position, lantern, isPine }: WardCreature,
) {
    const boss = entity.get(PineBossTrait);
    //  The Pine's boss holds where it knelt, and strikes nothing (N3-10).
    if (boss && !entity.has(PineBossHuntTrait))
        addTrait(step, entity, PineBossHuntTrait);
    const hunt = boss ? entity.get(PineBossHuntTrait) : undefined;
    if (boss && boss.kneelEndsAtSeconds >= 0) {
        endWardenHunt(step, entity);
        cancelCast(step, entity);
        chase.mode = ChaseMode.Route;
        chase.approachSlots = false;
        chase.target = siege;
        chase.reach = kneelHoldReach;
        strikeAt(step, entity, { target: null, isHeld: true });
        return;
    }
    //  A turn in place by quarters plays out whole, held where it stands;
    //  `stepPineBoss` turns it, earlier in the step.
    if (boss && isWardenTurning(step, entity)) {
        chase.mode = ChaseMode.Route;
        chase.approachSlots = false;
        chase.target = siege;
        chase.reach = kneelHoldReach;
        strikeAt(step, entity, { target: null, isHeld: true });
        return;
    }
    if (boss) holdWardenToTree(step, entity);
    if (boss && entity.has(PineBossAtTreeTrait)) {
        endWardenHunt(step, entity);
        chase.mode = ChaseMode.Route;
        chase.approachSlots = false;
        chase.target = siege;
        const isSwinging =
            (entity.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1) >= 0;
        chase.reach = isSwinging
            ? kneelHoldReach
            : readTreeReach(true, pineBossTree.footing);
        //  Beside the trunk it turns to it in place for the swing.
        if (!isSwinging && isBesideTrunk(position, lantern))
            turnWardenToward(step, entity, lantern);
        strikeAt(step, entity, { target: null, isHeld: true });
        return;
    }
    //  It stands through a throw whatever comes into its leash, before
    //  it takes anyone as its prey: a defender who steps up meanwhile is
    //  neither hunted nor rested for it.
    if (boss && isWardenThrowing(step, entity)) {
        chase.mode = ChaseMode.Route;
        chase.approachSlots = false;
        chase.target = siege;
        chase.reach = kneelHoldReach;
        strikeAt(step, entity, { target: null, isHeld: true });
        return;
    }
    const windingUpOn =
        entity.has(CastingTrait) && chase.target !== siege
            ? chase.target
            : null;
    const reachOf = boss ? pineBossBlow : heavyWardReach;
    //  The player it hunts stays through a wind-up or inside the leash.
    const kept = windingUpOn ?? (chase.target !== siege ? chase.target : null);
    const keptAt = kept?.get(TransformTrait)?.position;
    //  The Pine's boss keeps to its tree: it hunts inside its leash round the trunk, for a few
    //  seconds on one defender, and rests one it gave up.
    const isPrey = (feet: Point, defender: Entity) =>
        !hunt || isWardenPrey(step, lantern, feet, defender);
    const isHuntDone =
        !!hunt &&
        kept === hunt.target &&
        kept !== windingUpOn &&
        readGameSeconds(step) - hunt.sinceSeconds > pineBossHold.huntSeconds;
    const isKept =
        !!kept &&
        !!keptAt &&
        (defendersOf.get(siege) ?? noDefenders).includes(kept) &&
        (kept === windingUpOn ||
            (!isHuntDone &&
                isPrey(keptAt, kept) &&
                measureLength(keptAt.x - position.x, keptAt.z - position.z) <=
                    reachOf.leashReach));
    if (hunt && !isKept && hunt.target) endWardenHunt(step, entity);
    const near = isKept
        ? kept
        : findDefender(siege, position, {
              within: reachOf.turnReach,
              arena: isPine ? undefined : lantern,
              isReachable: hunt ? isPrey : undefined,
          });
    if (hunt && near !== (entity.get(PineBossHuntTrait)?.target ?? null))
        setTrait(step, entity, PineBossHuntTrait, {
            target: near,
            sinceSeconds: readGameSeconds(step),
        });
    chase.mode = ChaseMode.Route;
    //  With no defender in its leash, beside its trunk, the boss stands
    //  and turns to the nearest one it sees, and roars at them, or throws
    //  its brand at the walls.
    if (boss && !near && isBesideTrunk(position, lantern)) {
        chase.approachSlots = false;
        chase.target = siege;
        chase.reach = kneelHoldReach;
        const between = {
            tree: lantern,
            defenders: defendersOf.get(siege) ?? [],
            dueAtSeconds: siege.get(PineBossPlanTrait)?.biteAtSeconds ?? -1,
        };
        if (!tendWardenBrand(step, entity, between))
            tendWardenBetween(step, entity, between);
        strikeAt(step, entity, { target: null, isHeld: true });
        return;
    }
    //  The boss plants its feet through its tell, whatever its target does
    //  meanwhile, so its slam lands round where the tell's rings lie. A
    //  planted boss claims no slot round its target.
    const isPlanted = !!boss && entity.has(CastingTrait);
    chase.approachSlots = near !== null && !isPlanted;
    chase.target = near ?? siege;
    const reach = isPine
        ? readTreeReach(true, boss ? pineBossTree.footing : channelReach)
        : lantern.radius + channelReach;
    chase.reach = isPlanted
        ? kneelHoldReach
        : near
          ? boss
              ? bossStandOff
              : measureStandOff(ShadeKind.Breaker)
          : reach;
    const isFlinched = isFlinching(step, entity);
    strikeAt(step, entity, { target: near, isHeld: isFlinched });
    //  The boss's bite on the flame is its own clock's (`src/pine/boss.ts`),
    //  not a heavy's blows on the ward.
    if (boss) return;
    const toPost = measureLength(
        position.x - lantern.x,
        position.z - lantern.z,
    );
    const isAtRim = !near && toPost <= reach + heavyRimSlack;
    noteWardBlow(step, entity, siege, isAtRim && !isFlinched, {
        ...heavyBlow,
        kind: BiteKind.Heavy,
    });
}

/** A heavy's blow on the flame: its wind-up, the seconds between blows,
 *  and the flame each takes. */
const heavyBlow = {
    windUp: blowSeconds.heavy.windUp,
    intervalSeconds: heavyWardBlow.intervalSeconds,
    flame: heavyWardBlow.flame,
};

/** Steps a heavy's blows on the ward (R3-1): its first lands its wind-up,
 *  `blowSeconds.heavy.windUp`, after it reaches the rim, and each next
 *  `heavyWardBlow.intervalSeconds` after the one before. Its
 *  `wardBlowAtSeconds` holds the game seconds the next lands at, so every
 *  page plays the wind-up before it. Leaving the rim or a flinch ends the
 *  run, and the next run starts with a whole wind-up. */
function noteWardBlow(
    step: AuthoritativeStep,
    heavy: Entity,
    siege: Entity,
    isAtRim: boolean,
    blow: {
        windUp: number;
        intervalSeconds: number;
        flame: number;
        kind: BiteKind;
    },
) {
    const record = heavy.get(SiegeShadeTrait);
    if (!record || !isStanding(heavy)) return;
    const next = record.wardBlowAtSeconds;
    if (!isAtRim || next < 0) {
        const at = isAtRim ? readGameSecondsAfter(step, blow.windUp) : -1;
        if (at !== next)
            setTrait(step, heavy, SiegeShadeTrait, {
                ...record,
                wardBlowAtSeconds: at,
                wardRunAtSeconds: isAtRim ? readGameSeconds(step) : -1,
            });
        return;
    }
    if (readSecondsUntil(step, next) > 0) return;
    //  At the Pine a blow takes 1% of the full flame over the roads (K-4).
    const isPineHeavy =
        blow.kind === BiteKind.Heavy &&
        isPineSiege(siege) &&
        siege.has(SiegeTrait);
    const bite = isPineHeavy
        ? readHeavyBite(
              readField(siege, SiegeTrait, "fullFlame") ?? 0,
              readField(siege, SiegeTrait, "lanes") ?? 0,
          )
        : blow.flame;
    drainFlame(siege, blow.kind, bite);
    setTrait(step, heavy, SiegeShadeTrait, {
        ...record,
        wardBlowAtSeconds: readGameSecondsAfter(step, blow.intervalSeconds),
    });
}

export { readShadeClipSeconds, readShadeTellSeconds, readWardBlowSeconds };

/** Metres past the arena's wall a home night's creature still turns on a
 *  defender, as one the wall stands back at its edge. */
const arenaSlack = 2;

/** Whether `feet` stand in the arena round `arena`, the light and the
 *  ground past its rim a night's creatures hunt over. */
function isInArena(feet: { x: number; z: number }, arena: SiegeAnchor) {
    return (
        measureLength(feet.x - arena.x, feet.z - arena.z) <=
        arena.radius + arenaPastRim + arenaSlack
    );
}

/** The nearest of `siege`'s roster in the room, standing, within
 *  `within` metres and within `arena` when one is named. */
function findDefender(
    siege: Entity,
    from: { x: number; z: number },
    {
        within,
        arena,
        isReachable,
    }: {
        within: number;
        arena?: SiegeAnchor;
        isReachable?: (feet: Point, defender: Entity) => boolean;
    },
) {
    let nearest: Entity | null = null;
    let nearestAway = within;
    for (const defender of defendersOf.get(siege) ?? noDefenders) {
        const feet = defender.get(TransformTrait)?.position;
        if (!feet) continue;
        if (arena && !isInArena(feet, arena)) continue;
        const away = measureLength(feet.x - from.x, feet.z - from.z);
        if (
            away < nearestAway &&
            (!isReachable || isReachable(feet, defender))
        ) {
            nearest = defender;
            nearestAway = away;
        }
    }
    return nearest;
}

/** A route may stop at a home's wall while its ward's rim stays reachable. */
const buildingReach = 3;

const wallCandidates: Entity[] = [];

/** Whether `end` stands within `buildingReach` of a piece of a building in
 *  `lantern`'s light, as a route stops short at a closed ring of walls. */
export function isAtBuilding(
    world: World,
    end: { x: number; z: number },
    lantern: SiegeAnchor,
) {
    const candidates = listPiecesNear(world, {
        x: end.x,
        z: end.z,
        radius: buildingReach,
        out: wallCandidates,
    });
    let found = false;
    for (let index = 0; index < candidates.length; index++) {
        const piece = candidates[index];
        //  A wall a night's sweep took keeps its mark for its return, and
        //  stops no route while gone.
        if (!piece.has(HomeWallTrait) || piece.has(HomeGoneTrait)) continue;
        const at = piece.get(TransformTrait)?.position;
        if (
            at !== undefined &&
            measureLength(at.x - lantern.x, at.z - lantern.z) <=
                lantern.radius + wayWidth &&
            measureLength(at.x - end.x, at.z - end.z) <= buildingReach
        ) {
            found = true;
            break;
        }
    }
    wallCandidates.length = 0;
    return found;
}

/** Rings `siege`'s flare, flinching creatures near `lantern`'s rim. False where the night's flares are spent. */
export function throwFlare(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
) {
    const record = siege.get(SiegeTrait);
    if (!record || record.flares <= 0) return false;
    setTrait(step, siege, SiegeTrait, { ...record, flares: record.flares - 1 });
    flareWard(step, siege, lantern);
    return true;
}

//  The creatures of a ward night's flare.
const flared = createQuery(ReadOnly(SiegeShadeTrait), ReadOnly(TransformTrait));
const flinched: Entity[] = [];

/** A ward night's flare (K-7): it throws nothing, and flinches each of
 *  `siege`'s creatures within the flare's reach past `lantern`'s rim for
 *  the flare's seconds. */
function flareWard(
    step: AuthoritativeStep,
    siege: Entity,
    lantern: SiegeAnchor,
) {
    const { flare } = readNightKnobs(step.world);
    flinched.length = 0;
    readEach(step.world, flared, ([creature, { position }], entity) => {
        if (creature.siege !== siege) return;
        const away = measureLength(
            position.x - lantern.x,
            position.z - lantern.z,
        );
        if (away <= lantern.radius + flare.reach) flinched.push(entity);
    });
    const until = readGameSecondsAfter(step, flare.flinchSeconds);
    for (const entity of flinched) {
        const was = entity.get(ShadeFlinchTrait);
        if (!was) addTrait(step, entity, ShadeFlinchTrait);
        setTrait(step, entity, ShadeFlinchTrait, {
            untilAtSeconds: until,
            restAtSeconds: Math.max(was?.restAtSeconds ?? -1, until),
        });
        cancelCast(step, entity);
    }
}

/** Notes `account` active in `siege`'s wave now: what the pot and the drop
 *  read at its end. */
export function noteActive(
    step: AuthoritativeStep,
    siege: Entity,
    account: string,
    { atSeconds }: { atSeconds?: number } = {},
) {
    const record = siege.get(SiegeTrait);
    const roster = siege.get(SiegeRosterTrait);
    if (!record || !roster || record.wave < 1) return;
    const was = roster.activity[account];
    //  The Pine counts by 30 s windows from its first wave, in the same
    //  mask a home night marks its waves in (K-4).
    const pine = siege.get(PineEventTrait);
    const next: Activity = {
        wave: record.wave,
        waves: pine
            ? markWindow(
                  was?.waves ?? 0,
                  readActivityWindow(
                      pine.firstWaveAtSeconds,
                      atSeconds ?? readGameSeconds(step),
                  ),
              )
            : markWave(was?.waves ?? 0, record.wave),
    };
    if (was?.wave === next.wave && was.waves === next.waves) return;
    setTrait(step, siege, SiegeRosterTrait, {
        ...copyRoster(roster),
        activity: { ...roster.activity, [account]: next },
    });
}

/** Notes `account` active in the wave of every running night whose
 *  roster holds it, for a revive of `revived`, which may help any night's
 *  defender (N2-23), and counts the revive on that night's board. */
export function noteReviverActive(
    step: AuthoritativeStep,
    account: string,
    revived: string,
) {
    readEach(step.world, siegeRecords, (_, siege) => {
        if (
            isRunning(siege) &&
            (isDefender(siege, account) ||
                (isPineSiege(siege) &&
                    isPlayerInPineFight(step.world, { siege, account })))
        ) {
            noteActive(step, siege, account);
            noteRevive(step, siege, account, revived);
        }
    });
}

interface PineDefender {
    siege: Entity;
    account: string;
}

/** Whether `account`'s character is still in `siege`'s fight. */
function isPlayerInPineFight(world: World, { siege, account }: PineDefender) {
    const player = readPlayers(world).find(
        (each) => readPlayerId(each) === account,
    );
    const character = player && findCharacter(world, player);
    return !!character && isInPineFight(siege, character);
}

/** The running night `account` helps, on its list and outside its
 *  lantern's group: its level. Null where it helps none. On the room or
 *  a page that holds the night. */
export function readHelpedNight(
    world: World,
    account: string,
): { level: number } | null {
    for (const siege of world.query(siegeRecords)) {
        const record = siege.get(SiegeTrait);
        if (
            record &&
            isRunning(siege) &&
            isDefender(siege, account) &&
            isHelper(siege, account)
        )
            return { level: record.level };
    }
    return null;
}

/** Metres past its wall a home night's arena still holds a defender: it
 *  turns one back there, and one farther off, such as one stood at home
 *  by a respawn, it neither turns back nor counts among its downs. */
export const arenaHoldReach = 3;

/** Whether `character` stands where `siege`'s arena holds it, within
 *  `arenaHoldReach` of its wall; held where the world does not hold the
 *  lantern's light yet, as on a page the lantern has not reached. */
export function isInArenaHold(
    source: TickSource,
    siege: Entity,
    character: Entity,
) {
    const lantern = readField(siege, SiegeTrait, "lantern");
    const feet = character.get(TransformTrait)?.position;
    if (!lantern || !feet) return false;
    const light = readLanternLight(source, lantern);
    if (!light) return true;
    return (
        measureLength(feet.x - light.position.x, feet.z - light.position.z) <=
        light.radius + arenaPastRim + arenaHoldReach
    );
}

/** The home night fought now, from its first wave to its end, that
 *  `account` defends and whose arena holds them, down or standing, or
 *  undefined: on the room or a page. */
export function findHeldNight(world: World, account: string) {
    const player = readPlayers(world).find(
        (each) => readPlayerId(each) === account,
    );
    const character = player && findCharacter(world, player);
    return findEntity(world, siegeRecords, (siege) => {
        const record = siege.get(SiegeTrait);
        return (
            !!record &&
            !isPineSiege(siege) &&
            (record.stage === SiegeStage.Wave ||
                record.stage === SiegeStage.Gap) &&
            readSealedAccounts(siege).includes(account) &&
            (!character || isInArenaHold(world, siege, character))
        );
    });
}

/** Whether a home night fought now holds `account` in its arena. */
export const isHeldByNight = (world: World, account: string) =>
    findHeldNight(world, account) !== undefined;

/** Whether `account` helps `siege`'s night: on its list and outside its
 *  lantern's group. A fixture's group has no members,
 *  so its night has no helpers. */
export function isHelper(siege: Entity, account: string) {
    const lantern = readField(siege, SiegeTrait, "lantern");
    const group = lantern ? readLanternGroup(lantern) : [];
    return group.length > 0 && !group.includes(account);
}

/** Reads into `into` each lantern whose ward night's waves are fought
 *  now, from its first wave to its end, in one walk of the siege records,
 *  and hands it back. On the room or a page. */
export function readFoughtWards(world: World, into: Set<Entity>): Set<Entity> {
    into.clear();
    readEach(world, siegeReads, ([record]) => {
        if (
            record.lantern !== null &&
            (record.stage === SiegeStage.Wave ||
                record.stage === SiegeStage.Gap)
        )
            into.add(record.lantern);
    });
    return into;
}

/** Whether `siege` is a home night in its bell's lead, before its first
 *  wave: its creatures keep the ward. */
export function isHomeLead(siege: Entity) {
    return (
        !isPineSiege(siege) &&
        readField(siege, SiegeTrait, "stage") === SiegeStage.Ready
    );
}

/** Whether `siege` is still being fought. */
export function isRunning(siege: Entity) {
    const stage = readField(siege, SiegeTrait, "stage");
    return (
        stage === SiegeStage.Ready ||
        stage === SiegeStage.Wave ||
        stage === SiegeStage.Gap
    );
}

/** Whether `encounter`, a siege, still runs: its creatures' kills drop
 *  embers, and its embers are carried, on the room. */
export const isEncounterRunning = (encounter: Entity) => isRunning(encounter);

/** The lantern `encounter`, a siege, is fought round, on the room. */
export const readEncounterLantern = (encounter: Entity) =>
    encounter.get(SiegeTrait)?.lantern ?? null;

/** Reads into `into` each lantern whose lost night still stands, through
 *  its draw back, in one walk of the siege records. Its watchers stay off
 *  it. On the room or a page. */
export function readLostLanterns(world: World, into: Set<Entity>): Set<Entity> {
    into.clear();
    readEach(world, siegeReads, ([record]) => {
        if (record.lantern !== null && record.stage === SiegeStage.Lost)
            into.add(record.lantern);
    });
    return into;
}
