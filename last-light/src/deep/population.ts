import {
    readGameSeconds,
    readGameSecondsAfter,
    readSecondsSince,
    readSecondsUntil,
    readTickIndex,
    addOrSetTrait,
    addTrait,
    Audience,
    characterMovementSettings,
    ChaseMode,
    ChaseTrait,
    createQuery,
    DamagedEvent,
    MovementTrait,
    ReadOnly,
    defineEvent,
    defineTrait,
    destroy,
    DiedEvent,
    DownedTrait,
    emitEvent,
    EventReplication,
    findCharacter,
    HealthTrait,
    isEvery,
    measureLength,
    PlayerTrait,
    randomRange,
    Reach,
    Refusal,
    readEach,
    readField,
    readEvents,
    setTrait,
    readUnixSeconds,
    readWorldTick,
    removeTrait,
    ShotJudgedEvent,
    spawn,
    TargetableTrait,
    TargetKind,
    TransformTrait,
    turnTowards,
    updateEach,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector3, type Vector3Like } from "three";
import {
    Band,
    readBand,
    readDepthPastLine,
    readSiteId,
    type DeepBand,
} from "../gathering/bands";
import { NodeHitEvent } from "../gathering/gather";
import { GatherNodeTrait } from "../gathering/nodes";
import { isClearOfBorder } from "../lantern/claims";
import { NightPhase, type NightClock } from "../night/clock";
import { readLightDistance, type LightField } from "../night/dark";
import { checkSpawn, readGroundHeight, SpawnCheck } from "../night/ground";
import {
    bandHealth,
    commonTellReach,
    CommonArrivalEvent,
    createShadeTraits,
    DeepNoticeHoldTrait,
    isHeavyBodied,
    readShadeScale,
    measureStandOff,
    measureStrikeReach,
    readKindSpeed,
    readThrowReach,
    ShadeBandTrait,
    ShadeKind,
    ShadeNoticeTrait,
    ShadeTrait,
    strikeAt,
    isGuardianKind,
    type GuardianKind,
    TellClockTrait,
    tryStrikeAt,
    type ShadeSpeedReader,
} from "../night/shades";
import { isGuardianSlam, ClawAttempt } from "../night/claw";
import { CommonWaitTrait, huntOnBeat, readCommonQuarry } from "../night/beat";
import { readNightKnobs } from "../night/knobs";
import { hunterUnreachableSeconds, startingKnobs } from "../night/table";
import { interestRadius } from "../room";
import { CastingTrait, hasLineOfSight } from "@spawnite/engine/abilities";
import { isFlinching } from "../creatures/flinch";
import { isGunId } from "../weapons/arms";
import { isInClaimLight } from "./healing";
import { readClaimLights, type ClaimLight } from "../pvp/light";
import { isInPvpZone } from "../pvp/zone";
import { guardCell, LandmarkGuardTrait } from "./traits";
import {
    guardWakeReach,
    isGuardedCell,
    isGuardedSite,
    isInLandmarkClearing,
    placeInYard,
    readLandmarkSites,
    type LandmarkSite,
} from "../landmarks/sites";
import { readSiteReserve } from "../landmarks/siteRoom";
import { ashenSpeeds, creatureSpeedShare } from "../night/table";

//  The Deep's own shades, as the design page's "The Deep's rules" set
//  them. The Deep is a grid of 30 m cells, and one cell of each square of
//  four past the line holds its band's walkers by the hour. A cell's
//  shades stand only while a player is near it, each spawned out of the
//  player's sight, so a world holds the shades round its players and
//  never the whole Deep. A shade
//  notices a player at the range the player's lamp and gunfire give,
//  chases and strikes, and gives up at its leash to walk back to its den,
//  the spot it spawned on. A cell its players emptied comes back 90 s on
//  with no player near. Its kills drop their ember as
//  `coal.ts` does for any shade outside a siege. Each band stands at most
//  its ceiling of camps, a camp being one cell's shades, so a world's
//  Deep holds a number the map owns rather than one per player, as DayZ's
//  map ceilings over zones that wake near players do.

/** Metres on a side of one of the Deep's cells, the design's 30 m. */
export const deepCellSize = 30;
/** Metres apart the game's walker cells lie: one cell of each square of
 *  four, so the Deep reads as camps a player chooses, with few creatures
 *  between them, the design's 60 m grid. The cells keep their 30 m, which
 *  the hunts and the wake read. */
export const walkerSpacing = 60;
/** Metres from every player a shade comes out at least: out of the
 *  player's sight, the design's 40 m. */
export const deepSpawnGap = 40;
/** Seconds after a cell is emptied that its shades come back, and the
 *  metres from its middle no player may stand within then. */
export const refillSeconds = 90;
export const refillClearance = 80;
/** Seconds the faster refill never goes under. */
export const fastestRefillSeconds = 30;

/** Each band's ceiling of standing camps. */
export type DeepCeilings = Readonly<Record<DeepBand, number>>;

/** The Deep's budget: each band's ceiling of standing camps, or null for
 *  none, the per-player rule where every cell a player nears stands;
 *  whether a camp refills faster for the players round it when it lost
 *  its last shade, 90 s over their count's square root and never under
 *  `fastestRefillSeconds`; and the seconds a cell whose camp a wake took
 *  waits before it takes another camp's place, none where left out. */
//  A type, not an interface: a plugin records its options as JSON.
export type DeepBudget = {
    ceilings: DeepCeilings | null;
    fasterRefill: boolean;
    takenWaitSeconds?: number;
    /** Metres apart the cells that stand walkers lie, a whole number of
     *  cells: every cell where left out. */
    walkerSpacing?: number;
};

/** Camps within `wakeReach` of a player, of any band and an emptied one
 *  counted, at which her wakes take no camp a player woke. At a ceiling on
 *  the 100-bot siege night, against taking at any count: 1 cut the trades
 *  after a turn-over to none but left 38% of players past the line one
 *  camp near and cut the shades chasing by a third; 2 cut the trades by
 *  about 93% and kept the chases and the shades near. */
export const coverCamps = 2;

/** Seconds a cell whose camp a wake took waits before it takes another
 *  camp's place, none by default. 30 cut the camps stood at a ceiling by
 *  30 to 42% but left each player about 8% fewer camps within 60 m; 10
 *  kept the camps and cut 1 to 8% (40-bot valley pairs). Since a
 *  covered player's wake takes no woken camp, the 100-bot siege night
 *  trades 2.9 camps in a 15 s off a turn-over, against 7.5 before.
 *  The delay stays off pending a decision. */
export const takenWaitSeconds = 0;

/** The game's budget, chosen from the hundred bench: the most
 *  camps each band of the forest edge held at 100 players, standing and
 *  emptied, since an emptied camp holds its place, 37, 52 and 47,
 *  rounded up, on the rings before 2026-11-22. A lone player wakes at
 *  most 14 cells, under every ceiling, and the valley stands at it. The
 *  faster refill waits for the bench's encounter rates. */
export const deepBudget: DeepBudget = {
    ceilings: {
        [Band.First]: 40,
        [Band.Second]: 55,
        [Band.Third]: 50,
        //  The design's ceiling for band 4 (N9-12).
        [Band.Fourth]: 30,
    },
    fasterRefill: false,
    takenWaitSeconds,
    walkerSpacing,
};
/** The default room-wide Deep bound, counting living walkers, guards and
 *  guardians from spawn. A site's patrol waits until it fits whole. Idle
 *  walker camps can give way to a waiting site. */
export const deepBodyBound = startingKnobs.deepBodyBound;

/** The Deep's living bodies in `world`, guards and guardians among them. */
export function countDeepBodies(world: World) {
    let count = 0;
    readEach(world, cellShades, ([, health]) => {
        if (health.current > 0) count++;
    });
    return count;
}

/** Bodies the room can still stand under its configured bound. */
export function readRemainingDeepCapacity(world: World) {
    const { deepBodyBound } = readNightKnobs(world);
    return Math.max(deepBodyBound - countDeepBodies(world), 0);
}

/** What a creature notices a player by: the lit lamp every character
 *  carries, or a gun the player fired within `gunshotSeconds`, which
 *  reaches farther. Nothing occludes a wild creature's notice, as the
 *  design says; a landmark's guard notices only a player it sees. */
export enum NoticeCue {
    Lamp = "lamp",
    Gunshot = "gunshot",
}
/** Metres a creature notices a player within by each cue. */
export type NoticeReach = Readonly<Record<NoticeCue, number>>;
/** Metres a wild common and a wild elite (a caster, a breaker or a
 *  guardian) notice a player within: two thirds of a landmark watch's,
 *  rounded, so a player sees a creature before it sees the player and can
 *  walk past one out of reach.
 *  ponytail: the vigil's fog halves them; it lands with the vigil. */
const wildCommonReach: NoticeReach = {
    [NoticeCue.Lamp]: 9,
    [NoticeCue.Gunshot]: 17,
};
const wildEliteReach: NoticeReach = {
    [NoticeCue.Lamp]: 17,
    [NoticeCue.Gunshot]: 27,
};
/** Metres a wild creature of each kind notices a player within. */
export const wildNoticeReaches: Readonly<Record<DeepKind, NoticeReach>> = {
    [ShadeKind.Shade]: wildCommonReach,
    [ShadeKind.Caster]: wildEliteReach,
    [ShadeKind.Breaker]: wildEliteReach,
    [ShadeKind.Guardian]: wildEliteReach,
    [ShadeKind.Warden]: wildEliteReach,
};
/** Metres a landmark watch's common and elite notice a player within, by
 *  sight alone: a fort's watch sees from afar. A common's lamp 14 m and shot 25 m are
 *  playtest values, down from the design's 25 and 40, which the elites keep. */
const guardCommonReach: NoticeReach = {
    [NoticeCue.Lamp]: 14,
    [NoticeCue.Gunshot]: 25,
};
const guardEliteReach: NoticeReach = {
    [NoticeCue.Lamp]: 25,
    [NoticeCue.Gunshot]: 40,
};
/** Metres a landmark watch's creature of each kind notices a player
 *  within. */
export const guardNoticeReaches: Readonly<Record<DeepKind, NoticeReach>> = {
    [ShadeKind.Shade]: guardCommonReach,
    [ShadeKind.Caster]: guardEliteReach,
    [ShadeKind.Breaker]: guardEliteReach,
    [ShadeKind.Guardian]: guardEliteReach,
    [ShadeKind.Warden]: guardEliteReach,
};
export const gunshotSeconds = 5;
/** Seconds a Deep creature of each kind stands on its spot as it notices
 *  a player, turning to face the player, before it runs: its notice's
 *  clip plays through it, as a Souls enemy's or a Deep Rock grunt's alert
 *  roots it before its charge (from memory). A hit ends it at once. The
 *  game's first values, for the Deep's play check. */
export const deepNoticeHoldSeconds: Readonly<Record<DeepKind, number>> = {
    [ShadeKind.Shade]: 0.4,
    [ShadeKind.Caster]: 0.4,
    [ShadeKind.Breaker]: 0.4,
    [ShadeKind.Guardian]: 0.4,
    [ShadeKind.Warden]: 0.4,
};
/** Metres a second a Deep shade of each band runs: 2.71 in band 1
 *  and 2.95 deeper, between the keeper's 2.25 backward walk and
 *  3.75 jog (`movement/speeds.ts`, `game.ts`). Provisional, tuned from
 *  play. */
export const deepRunSpeeds: Readonly<Record<DeepBand, number>> = {
    [Band.First]: 5.5 * creatureSpeedShare,
    [Band.Second]: 6 * creatureSpeedShare,
    [Band.Third]: 6 * creatureSpeedShare,
    [Band.Fourth]: 6 * creatureSpeedShare,
};
/** Metres from its den a chasing shade gives up at, the design's leash. */
export const leashReach = 60;
/** Metres from a player a cell's middle comes within before the cell's
 *  shades stand, and beyond which they go again unless one chases: a
 *  cell wakes ahead of a walker, so its far side still lies past
 *  `deepSpawnGap` (est., the game's own value). */
export const wakeReach = 60;
/** Seconds between two passes over the cells, and the most shades one pass
 *  brings out, so a crowd crossing the line spreads its spawns. */
export const passSeconds = 0.5;
const spawnsPerPass = 48;
/** Points in a cell a missing shade tries, each pass. */
const spawnTries = 4;
/** Metres from its den a returning shade stands home at. */
const denReach = 0.5;
/** Ground displacement that counts as progress during a chase. */
const chaseProgressMetres = 0.5;
/** Seconds between two looks of an idle shade for a player, and between
 *  two of its light tests: one step in four at the room's 20 a second.
 *  A shade that chases or returns looks and tests every step. */
export const lookSeconds = 0.2;
/** The phases an idle shade's looks spread over, one a step at 20. */
const lookPhases = 4;
/** Seconds a returning shade has to reach its den, the 60 m at a
 *  depth-1 shade's 2.7 m a second and some, before it counts as unable
 *  to and goes once out of sight, for its cell to stand again (est.). */
const returnSeconds = 30;
/** Where a Deep shade stands in its hunt. */
export enum DeepShadeState {
    /** At its den, watching for a player. */
    Idle = "idle",
    /** After the player its `ChaseTrait` names. */
    Chasing = "chasing",
    /** Walking back to its den after giving up, noticing nobody. */
    Returning = "returning",
}

/** A shade of the Deep: its cell, its den, where it spawned, and where it
 *  stands in its hunt. The room's own. */
export const DeepShadeTrait = defineTrait(
    "deepShade",
    {
        cell: 0,
        den: null as Entity | null,
        state: DeepShadeState.Idle,
        /** Game seconds it entered its state at. */
        stateAtSeconds: 0,
        /** Game seconds its notice's hold ends at, or -1: it stands until
         *  then, turning to face the player it noticed. */
        holdUntilAtSeconds: -1,
        progressX: 0,
        progressZ: 0,
        /** Game seconds of the last progress sample, or -1 when the shade
         *  isn't trying to close the gap. */
        progressAtSeconds: -1,
        /** Whether its death was counted against its cell. */
        isCounted: false,
    },
    { entities: ["den"], reach: Reach.Authority },
);

/** A creature that has begun its return after a stalled chase. */
export const DeepChaseStalledEvent = defineEvent(
    "deepChaseStalled",
    {},
    { replication: EventReplication.AuthorityOnly },
);

/** The spot a Deep shade spawned on, which its leash is measured from and
 *  it walks back to: an entity, since a chase follows an entity. No page
 *  holds it. */
export const DeepDenTrait = defineTrait("deepDen");

/** Game seconds a player's character last fired a gun at, which every shade
 *  within its kind's gunshot reach hears for `gunshotSeconds`. The room's
 *  own. */
export const GunshotTrait = defineTrait(
    "deepGunshot",
    { atSeconds: 0 },
    { reach: Reach.Authority },
);

/** The last strike a character landed inside a landmark's yard. */
const MiningNoiseTrait = defineTrait(
    "deepMiningNoise",
    { site: "", x: 0, z: 0, atSeconds: 0 },
    { reach: Reach.Authority },
);
const miningNoticeReach = 25;

/** On the world, the room's own: each cell whose camp a wake took at a
 *  ceiling, by its id, with the game second its wait ends, the budget's
 *  `takenWaitSeconds` of play after the take. Until then the cell stands
 *  only under its band's ceiling and takes no camp's place. A wait in play
 *  seconds holds as long in a room that runs behind as in one that keeps
 *  up. Without it, a camp a wake took woke
 *  again and took the next camp's place, and the ceilings traded camps
 *  twice a second. */
export const DeepTakenTrait = defineTrait(
    "deepTaken",
    { waitEndsAtSeconds: (): ReadonlyMap<number, number> => new Map() },
    { reach: Reach.Authority },
);

/** What a cell owes: the shades of each kind its players killed since it
 *  was last full, the Unix second of the last kill, and whether that kill
 *  left it no shade standing, so it stands none until it is full again,
 *  whatever the hour adds. A cell missing from the record owes nothing. */
export interface DeepCellRecord {
    lost: Readonly<Record<CellKind, number>>;
    lostAtSeconds: number;
    isEmptied: boolean;
    /** The players within `refillClearance` of its middle at that kill,
     *  which the faster refill reads. */
    crowd: number;
}

/** The kinds the Deep's hunt fields: a cell's and a site's guards. */
export type DeepKind = Exclude<ShadeKind, ShadeKind.Watcher>;

/** The kinds a cell of the Deep holds: a guardian or the warden stands at
 *  its site alone. */
export type CellKind = Exclude<DeepKind, GuardianKind>;

/** On the world, the room's own: every cell that owes shades, by its id. */
export const DeepCellsTrait = defineTrait(
    "deepCells",
    { cells: (): ReadonlyMap<number, DeepCellRecord> => new Map() },
    { reach: Reach.Authority },
);

/** What a full cell holds by day and by night. */
interface CellPopulation {
    day: readonly DeepKind[];
    night: readonly DeepKind[];
}

/** Each band's walker cell, by day and by night, the design's thinned
 *  walkers: one in bands 1 and 2, and one by day and two by night deeper,
 *  a caster in band 3's night and a breaker in band 4's (guess). The
 *  elites come with the night and count in it. */
const populations: Readonly<Record<Band, CellPopulation>> = {
    [Band.Woods]: { day: [], night: [] },
    [Band.First]: {
        day: [ShadeKind.Shade],
        night: [ShadeKind.Shade],
    },
    [Band.Second]: {
        day: [ShadeKind.Shade],
        night: [ShadeKind.Shade],
    },
    [Band.Third]: {
        day: [ShadeKind.Shade],
        night: [ShadeKind.Caster, ShadeKind.Shade],
    },
    [Band.Fourth]: {
        day: [ShadeKind.Shade],
        night: [ShadeKind.Breaker, ShadeKind.Shade],
    },
};

/** The shades a full cell of `band` holds by day or by night. */
export function composeCell(band: Band, isNight: boolean): readonly DeepKind[] {
    return isNight ? populations[band].night : populations[band].day;
}

/** The night's count stands from the dusk, as the dark pours, to the
 *  dawn. */
const isNightPhase = (clock: NightClock) =>
    clock.phase === NightPhase.Dusk || clock.phase === NightPhase.Night;

/** Cells along each axis the id packs, round the map's middle. */
const cellsAcross = 4096;

/** The id of the cell holding `x`, `z`. */
export function readDeepCell(x: number, z: number) {
    const column = Math.floor(x / deepCellSize) + cellsAcross / 2;
    const row = Math.floor(z / deepCellSize) + cellsAcross / 2;
    return column * cellsAcross + row;
}

/** The middle of cell `cell`, written into `into`. */
export function readCellCentre(
    cell: number,
    into: Pick<Vector3, "x" | "z"> = { x: 0, z: 0 },
) {
    const column = Math.floor(cell / cellsAcross) - cellsAcross / 2;
    const row = (cell % cellsAcross) - cellsAcross / 2;
    into.x = (column + 0.5) * deepCellSize;
    into.z = (row + 0.5) * deepCellSize;
    return into;
}

/** Whether cell `cell` stands walkers where they stand `spacing` metres
 *  apart: at 60 m, one of each square of four cells. */
export function isWalkerCell(cell: number, spacing = walkerSpacing) {
    const step = Math.max(Math.round(spacing / deepCellSize), 1);
    const column = Math.floor(cell / cellsAcross) - cellsAcross / 2;
    const row = (cell % cellsAcross) - cellsAcross / 2;
    return (
        ((column % step) + step) % step === 0 &&
        ((row % step) + step) % step === 0
    );
}

/** What cell `cell` owes, or undefined where it owes nothing. */
export function findDeepCellRecord(world: World, cell: number) {
    return world.get(DeepCellsTrait)?.cells.get(cell);
}

/** What spawns one Deep shade. */
export interface DeepShadeOptions {
    kind: DeepKind;
    band: DeepBand;
    cell: number;
    at: Vector3Like;
}

/** Spawns a Deep shade watching from its den at the given spot. Its band
 *  sets its health and follows it wherever it chases. */
export function spawnDeepShade(writer: Authority, options: DeepShadeOptions) {
    const { kind, band, cell, at } = options;
    const position: [number, number, number] = [at.x, at.y, at.z];
    const den = spawn(writer, {
        position,
        traits: [DeepDenTrait],
        visibility: Audience.Nobody,
    });
    const health = bandHealth[band][kind];
    const creature = spawn(writer, {
        position,
        scale: readShadeScale(kind),
        traits: [
            ...createShadeTraits(kind, null, band),
            DeepShadeTrait({ cell, den, state: DeepShadeState.Idle }),
            ShadeBandTrait({ band, isZoneSpawn: isInPvpZone(at) }),
            ShadeNoticeTrait,
            ChaseTrait({
                speed: ashenSpeeds.common,
                reach: denReach,
                target: den,
                targets: TargetKind.None,
                mode: ChaseMode.Route,
                orientToMovement: true,
            }),
            HealthTrait({ current: health, maximum: health }),
            TargetableTrait,
        ],
    });
    if (kind === ShadeKind.Shade)
        emitEvent(
            writer,
            CommonArrivalEvent,
            { x: at.x, y: at.y, z: at.z },
            { entity: creature },
        );
    return creature;
}

/** Turns `shade`, idle or on its way home, to hunt `character`, as its
 *  notice does, its notice's hold and clip included: what a player's hit
 *  does, so a player it cannot notice never wears it down unanswered.
 *  Answers whether it turned. */
export function provokeDeepShade(
    step: AuthoritativeStep,
    shade: Entity,
    character: Entity,
): boolean {
    const record = shade.get(DeepShadeTrait);
    const chase = shade.get(ChaseTrait);
    const kind = shade.get(ShadeTrait)?.kind;
    if (!record || !chase || !kind || kind === ShadeKind.Watcher) return false;
    if (record.state === DeepShadeState.Chasing) return false;
    const now = readGameSeconds(step);
    const guard = shade.get(LandmarkGuardTrait);
    if (guard)
        setTrait(step, shade, LandmarkGuardTrait, {
            ...guard,
            seenAtSeconds: now,
        });
    setTrait(step, shade, DeepShadeTrait, {
        ...record,
        state: DeepShadeState.Chasing,
        stateAtSeconds: now,
        holdUntilAtSeconds: readGameSecondsAfter(
            step,
            guard?.noticeHoldSeconds ?? deepNoticeHoldSeconds[kind],
        ),
    });
    if (!shade.has(DeepNoticeHoldTrait))
        addTrait(step, shade, DeepNoticeHoldTrait);
    setTrait(step, shade, ShadeNoticeTrait, { atSeconds: now });
    setTrait(step, shade, ChaseTrait, {
        ...chase,
        target: character,
        reach: measureStandOff(kind),
        //  A common's beat places it round the player itself.
        approachSlots: kind !== ShadeKind.Shade,
    });
    if (kind === ShadeKind.Shade) huntOnBeat(step, shade, character);
    return true;
}

//  The players a step reads, written in place: each character's feet, what
//  a creature notices it by, and whether a creature may follow it.
interface Quarry {
    character: Entity;
    x: number;
    y: number;
    z: number;
    notice: NoticeCue;
    miningNoise?: TraitRecord<typeof MiningNoiseTrait>;
    isFair: boolean;
}
const quarries: Quarry[] = [];
let quarryCount = 0;
const players = createQuery(PlayerTrait);
const burning: ClaimLight[] = [];

/** Reads every player's character into `quarries`. */
function gatherQuarries(step: AuthoritativeStep) {
    const world = step.world;
    //  Every claim's light, the road posts' with the lanterns', as healing
    //  and the PvP rules read it.
    readClaimLights(step, burning);
    quarryCount = 0;
    readEach(world, players, (_, player) => {
        const character = findCharacter(world, player);
        const feet = character?.get(TransformTrait)?.position;
        if (!character || !feet) return;
        const quarry = (quarries[quarryCount++] ??= {
            character,
            x: 0,
            y: 0,
            z: 0,
            notice: NoticeCue.Lamp,
            isFair: false,
        });
        quarry.character = character;
        quarry.x = feet.x;
        quarry.y = feet.y;
        quarry.z = feet.z;
        const shot = character.get(GunshotTrait)?.atSeconds;
        quarry.notice =
            shot !== undefined && readSecondsSince(step, shot) < gunshotSeconds
                ? NoticeCue.Gunshot
                : NoticeCue.Lamp;
        const miningNoise = character.get(MiningNoiseTrait);
        quarry.miningNoise =
            miningNoise &&
            readSecondsSince(step, miningNoise.atSeconds) < gunshotSeconds
                ? miningNoise
                : undefined;
        //  No ordinary creature enters a claim's light, and a knocked-out
        //  player lies for a touch.
        quarry.isFair =
            !character.has(DownedTrait) &&
            !isInClaimLight(burning, feet.x, feet.z);
    });
}

/** Notes each gun the room heard fired this step on its shooter's
 *  character. */
function hearGunshots(step: AuthoritativeStep) {
    for (const { record } of readEvents(step, ShotJudgedEvent)) {
        //  Every gun fires with powder, which a shade hears.
        if (!isGunId(record.weapon)) continue;
        for (let index = 0; index < quarryCount; index++) {
            const { character } = quarries[index];
            if (record.shooter !== character) continue;
            addOrSetTrait(step, character, GunshotTrait, {
                atSeconds: readGameSeconds(step),
            });
            quarries[index].notice = NoticeCue.Gunshot;
        }
    }
}

const nodeOwners = new WeakMap<
    readonly LandmarkSite[],
    ReadonlyMap<string, LandmarkSite>
>();

/** The site's own nodes (as keyed by the gathering) and the watch each
 * belongs to. A node elsewhere can never set a watch's mining cue. */
function readNodeOwners(sites: readonly LandmarkSite[]) {
    const held = nodeOwners.get(sites);
    if (held) return held;
    const owners = new Map<string, LandmarkSite>();
    for (const site of sites) {
        if (!("nodes" in site)) continue;
        for (const node of site.nodes) {
            const { x, z } = placeInYard(site, node.at);
            owners.set(readSiteId(node.kind, x, z), site);
        }
    }
    nodeOwners.set(sites, owners);
    return owners;
}

function hearNodeStrikes(step: AuthoritativeStep) {
    const hits = readEvents(step, NodeHitEvent);
    if (hits.length === 0) return;
    const owners = readNodeOwners(readLandmarkSites(step.world));
    for (const { entity, record } of hits) {
        const node = entity?.get(GatherNodeTrait);
        const at = entity?.get(TransformTrait)?.position;
        const site = node && owners.get(node.siteId);
        const quarry = record.by && findQuarryOf(record.by);
        if (!site || !at || !quarry?.isFair) continue;
        if (
            measureLength(quarry.x - site.middle.x, quarry.z - site.middle.z) >
            site.yardRadius
        )
            continue;
        const noise = {
            site: site.id,
            x: at.x,
            z: at.z,
            atSeconds: readGameSeconds(step),
        };
        addOrSetTrait(step, quarry.character, MiningNoiseTrait, noise);
        quarry.miningNoise = noise;
    }
}

/** The world's cell record, copied for a write where it changed. */
function writeCells(
    step: AuthoritativeStep,
    edit: (cells: Map<number, DeepCellRecord>) => void,
) {
    const cells = new Map(step.world.get(DeepCellsTrait)?.cells);
    edit(cells);
    addOrSetTrait(step, step.world, DeepCellsTrait, { cells });
}

/** Counts each Deep shade killed this step against its cell, and takes
 *  its den away. */
function countKills(step: AuthoritativeStep) {
    killed.length = 0;
    for (const { entity } of readEvents(step, DiedEvent)) {
        const shade = entity?.get(DeepShadeTrait);
        const kind = entity?.get(ShadeTrait)?.kind;
        if (!entity || !shade || !kind || kind === ShadeKind.Watcher) continue;
        //  A landmark's guard owes no cell; its landmark stands it again.
        if (shade.cell === guardCell || isGuardianKind(kind)) continue;
        setTrait(step, entity, DeepShadeTrait, {
            ...shade,
            den: null,
            isCounted: true,
        });
        if (shade.den?.isAlive()) destroy(step, shade.den);
        killed.push(shade.cell, kindIndex[kind]);
    }
    if (killed.length === 0) return;
    const now = readUnixSeconds(step);
    standing.clear();
    readEach(step.world, cellShades, ([shade, health]) => {
        if (health.current > 0) standing.add(shade.cell);
    });
    writeCells(step, (cells) => {
        for (let index = 0; index < killed.length; index += 2) {
            const cell = killed[index];
            const kind = kindsByIndex[killed[index + 1]];
            const owed = cells.get(cell);
            const lost = { ...(owed?.lost ?? noneLost) };
            lost[kind]++;
            readCellCentre(cell, centre);
            cells.set(cell, {
                lost,
                lostAtSeconds: now,
                isEmptied: !standing.has(cell),
                crowd: countQuarriesWithin(centre.x, centre.z, refillClearance),
            });
        }
    });
}
//  This step's kills, as cell and kind index pairs, and the cells that
//  still have a shade standing.
const killed: number[] = [];
const standing = new Set<number>();
const kindsByIndex: readonly CellKind[] = [
    ShadeKind.Shade,
    ShadeKind.Caster,
    ShadeKind.Breaker,
];
const kindIndex: Readonly<Record<CellKind, number>> = {
    [ShadeKind.Shade]: 0,
    [ShadeKind.Caster]: 1,
    [ShadeKind.Breaker]: 2,
};
const noneLost: Readonly<Record<CellKind, number>> = {
    [ShadeKind.Shade]: 0,
    [ShadeKind.Caster]: 0,
    [ShadeKind.Breaker]: 0,
};

/** The shades of `kind` cell `cell` of `band` holds now: its count at the
 *  hour less those it lost. */
function readOwed(
    band: Band,
    isNight: boolean,
    kind: CellKind,
    record: DeepCellRecord | undefined,
) {
    let count = 0;
    for (const held of composeCell(band, isNight)) if (held === kind) count++;
    return Math.max(count - (record?.lost[kind] ?? 0), 0);
}

/** The players whose characters stand within `reach` of `x`, `z`. */
function countQuarriesWithin(x: number, z: number, reach: number) {
    let count = 0;
    for (let index = 0; index < quarryCount; index++) {
        const quarry = quarries[index];
        if (measureLength(quarry.x - x, quarry.z - z) <= reach) count++;
    }
    return count;
}

/** Metres from `x`, `z` to the nearest player's character. */
function measureNearestQuarry(x: number, z: number) {
    let nearest = Infinity;
    for (let index = 0; index < quarryCount; index++) {
        const quarry = quarries[index];
        nearest = Math.min(nearest, measureLength(quarry.x - x, quarry.z - z));
    }
    return nearest;
}

//  Each pass's counts: the living shades of each cell, three kinds to a
//  cell, and the cells it woke.
const living = new Map<number, number[]>();
const spareCounts: number[][] = [];
const woken = new Set<number>();
const centre = { x: 0, z: 0 };
const deepShades = createQuery(
    DeepShadeTrait,
    ShadeTrait,
    HealthTrait,
    TransformTrait,
);
//  The same shades, for the passes that read fewer of their traits: a
//  walk builds a record for each trait its query names, read or not.
const keptShades = createQuery(DeepShadeTrait, ShadeTrait, HealthTrait);
const cellShades = createQuery(DeepShadeTrait, HealthTrait);
/** Counts `shade` among its cell's living. */
function countLiving(cell: number, kind: CellKind) {
    let counts = living.get(cell);
    if (!counts) {
        counts = spareCounts.pop() ?? [0, 0, 0];
        counts.fill(0);
        living.set(cell, counts);
    }
    counts[kindIndex[kind]]++;
    return counts;
}

/** One pass over the cells: a cell's losses forgotten after their 90 s,
 *  each shade whose cell no player nears any longer, whose hour ended or
 *  that cannot get home taken away out of sight, and the missing shades
 *  of each cell a player nears spawned. */
function tendCells(
    step: AuthoritativeStep,
    field: LightField,
    clock: NightClock,
    budget: DeepBudget,
) {
    const world = step.world;
    const { ceilings } = budget;
    const { deepSleepReach } = readNightKnobs(world);
    const isNight = isNightPhase(clock);
    const now = readUnixSeconds(step);
    for (const counts of living.values()) spareCounts.push(counts);
    living.clear();
    //  Every pass, whatever its ceilings: the sets are the module's, and a
    //  world after a capped one would read its evictions.
    held.clear();
    evicted.clear();
    //  One at no health holds its place until its loss is counted, so its
    //  cell spawns none in its stead, and its camp never goes to make room:
    //  the count next step would mark it emptied, a second place.
    readEach(world, keptShades, ([shade, { kind }, health]) => {
        if (kind === ShadeKind.Watcher || isGuardianKind(kind)) return;
        if (shade.cell === guardCell) return;
        if (health.current > 0 || !shade.isCounted)
            countLiving(shade.cell, kind);
        if (health.current <= 0 && !shade.isCounted && budget.ceilings)
            held.add(shade.cell);
    });
    settleCells(step, now, budget);
    const record = world.get(DeepCellsTrait)?.cells;
    //  Shades whose cell no player nears, or past their hour's count, go
    //  once no player can see them.
    readEach(
        world,
        deepShades,
        ([shade, { kind }, health, { position }], entity) => {
            if (health.current <= 0 || kind === ShadeKind.Watcher) return;
            //  A site's guard, a guardian among them, owes no cell.
            if (shade.cell === guardCell || isGuardianKind(kind)) return;
            if (shade.state === DeepShadeState.Chasing) {
                if (ceilings) held.add(shade.cell);
                return;
            }
            //  Read for every shade only where a camp may go to make room.
            const isInSight =
                !!ceilings &&
                measureNearestQuarry(position.x, position.z) < deepSpawnGap;
            if (isInSight) held.add(shade.cell);
            readCellCentre(shade.cell, centre);
            const isNear =
                measureNearestQuarry(centre.x, centre.z) <= deepSleepReach;
            const counts = living.get(shade.cell);
            const owed = readOwed(
                readBand(centre.x, centre.z),
                isNight,
                kind,
                record?.get(shade.cell),
            );
            //  A spare one goes home first, then goes.
            const isSpare =
                shade.state === DeepShadeState.Idle &&
                !!counts &&
                counts[kindIndex[kind]] > owed;
            const isStranded =
                shade.state === DeepShadeState.Returning &&
                readSecondsSince(step, shade.stateAtSeconds) > returnSeconds;
            if (isNear && !isSpare && !isStranded) return;
            //  Never in a player's sight.
            if (
                isInSight ||
                (!ceilings &&
                    measureNearestQuarry(position.x, position.z) < deepSpawnGap)
            )
                return;
            if (counts) counts[kindIndex[kind]]--;
            if (shade.den?.isAlive()) destroy(step, shade.den);
            destroy(step, entity);
        },
    );
    room = readRemainingDeepCapacity(world) - readSiteReserve(world);
    //  A budget with no ceilings, today's rule for a test, ranks no camp,
    //  so no walker gives way to a waiting site there.
    if (ceilings) {
        gatherCamps(world, record);
        giveWayToSites(ceilings, readGameSeconds(step));
        if (room < 0) giveWayUnderBound(-room, readGameSeconds(step));
    }
    spacing = budget.walkerSpacing ?? deepCellSize;
    const taken = world.get(DeepTakenTrait)?.waitEndsAtSeconds;
    const waitSeconds = budget.takenWaitSeconds ?? 0;
    wakeCells(step, field, {
        isNight,
        record,
        ceilings,
        seconds: readGameSeconds(step),
        taken,
    });
    if (evicted.size > 0) evictCamps(step);
    noteTaken(step, taken, waitSeconds);
}

//  Each pass's camps where the bands have ceilings. By band, at index band
//  less one: how many stand, those that may go to make room with no player
//  within `wakeReach`, and those that may go with one. Over every band:
//  the cells a chase or a player's sight holds, and those that go.
const standingCamps = [0, 0, 0, 0];
//  The bodies this pass's wakes may still stand under the room's bound,
//  and the metres apart its walker cells lie.
let room = 0;
let spacing = deepCellSize;
//  The sites one of whose guards or guardian stands, by id.
const guardedSites = new Set<string>();
const siteGuards = createQuery(LandmarkGuardTrait, HealthTrait);
const held = new Set<number>();
const idleCamps: number[][] = [[], [], [], []];
const wokenCamps: number[][] = [[], [], [], []];
const evicted = new Set<number>();

/** Whether `band` is one a Deep shade stands in. */
const deepBands: readonly DeepBand[] = [
    Band.First,
    Band.Second,
    Band.Third,
    Band.Fourth,
];

function isDeepBand(band: Band): band is DeepBand {
    return band !== Band.Woods;
}

/** Whether cell `cell` holds a shade this pass counts. */
function hasLiving(cell: number) {
    const counts = living.get(cell);
    return !!counts && counts[0] + counts[1] + counts[2] > 0;
}

/** Whether cell `cell` is a standing camp: one of its shades stands, or
 *  it was emptied and holds its place until it refills, so a kill never
 *  stands the next camp beside the killer. */
function isStanding(cell: number, owed: DeepCellRecord | undefined) {
    return hasLiving(cell) || !!owed?.isEmptied;
}

/** Counts each band's standing camps, and gathers those that may go to
 *  make room, unwatched and not emptied: none of its shades chasing or in
 *  a player's sight. */
function gatherCamps(
    world: World,
    record: ReadonlyMap<number, DeepCellRecord> | undefined,
) {
    standingCamps.fill(0);
    countStandingSites(world);
    for (const cells of idleCamps) cells.length = 0;
    for (const cells of wokenCamps) cells.length = 0;
    for (const cell of living.keys()) {
        if (!hasLiving(cell)) continue;
        readCellCentre(cell, centre);
        const band = readBand(centre.x, centre.z);
        if (!isDeepBand(band)) continue;
        standingCamps[band - 1]++;
        if (held.has(cell) || record?.get(cell)?.isEmptied) continue;
        const isWoken = measureNearestQuarry(centre.x, centre.z) <= wakeReach;
        (isWoken ? wokenCamps : idleCamps)[band - 1].push(cell);
    }
    if (record)
        for (const [cell, owed] of record) {
            if (!owed.isEmptied || hasLiving(cell)) continue;
            readCellCentre(cell, centre);
            const band = readBand(centre.x, centre.z);
            if (isDeepBand(band)) standingCamps[band - 1]++;
        }
}

/** Takes an idle walker camp away for each camp a band stands past its
 *  ceiling at `seconds` of play. Only a site stands a band past it, and a
 *  site never waits, so with no idle camp the band stays over until a
 *  walker camp goes. */
function giveWayToSites(ceilings: DeepCeilings, seconds: number) {
    for (const band of deepBands) {
        while (standingCamps[band - 1] > ceilings[band]) {
            const going = findLowestCamp(idleCamps[band - 1], seconds);
            if (going === undefined) break;
            evicted.add(going);
            standingCamps[band - 1]--;
        }
    }
}

/** An idle walker camp as the room's bound reads it: its cell, its
 *  bodies and its place in the order camps go, the lowest first. */
export interface IdleCamp {
    cell: number;
    bodies: number;
    rank: number;
}

/** The idle camps that go, the lowest rank first in any band, until their
 *  bodies and the `leaving` bodies already going, such as the camps a
 *  band's ceiling sends, cover the `short` bodies the sites waiting on the
 *  room's bound lack: a site is what a player walked out for, and an idle
 *  camp has no player within its wake. Fewer where the idle camps run
 *  out. */
export function pickCampsUnderBound(
    short: number,
    idle: readonly IdleCamp[],
    leaving = 0,
): number[] {
    const going: number[] = [];
    let left = short - leaving;
    for (const camp of [...idle].sort((a, b) => a.rank - b.rank)) {
        if (left <= 0) break;
        going.push(camp.cell);
        left -= camp.bodies;
    }
    return going;
}

/** The living bodies of the walker camp in `cell`. */
function countCampBodies(cell: number) {
    const counts = living.get(cell);
    return counts ? counts[0] + counts[1] + counts[2] : 0;
}

/** Takes away the idle camps `pickCampsUnderBound` picks for `short`
 *  bodies at `seconds` of play. Their bodies go at the pass's end, so the
 *  sites stand on a later pass. */
function giveWayUnderBound(short: number, seconds: number) {
    const idle: IdleCamp[] = [];
    let leaving = 0;
    for (const cell of evicted) leaving += countCampBodies(cell);
    for (const cell of idleCamps.flat()) {
        if (evicted.has(cell)) continue;
        idle.push({
            cell,
            bodies: countCampBodies(cell),
            rank: readCampRank(cell, seconds),
        });
    }
    for (const cell of pickCampsUnderBound(short, idle, leaving)) {
        evicted.add(cell);
        readCellCentre(cell, centre);
        const band = readBand(centre.x, centre.z);
        if (isDeepBand(band)) standingCamps[band - 1]--;
    }
}

/** Counts each guarded site a player stands within its wake of, or one
 *  of whose guards stands, as one camp of its band, so its guards and the
 *  cells round it never stand past the band's ceiling together. A site
 *  never goes to make room. */
function countStandingSites(world: World) {
    guardedSites.clear();
    readEach(world, siteGuards, ([guard, health]) => {
        if (health.current > 0) guardedSites.add(guard.site);
    });
    for (const site of readLandmarkSites(world)) {
        if (!isGuardedSite(site)) continue;
        if (
            guardedSites.has(site.id) ||
            measureNearestQuarry(site.middle.x, site.middle.z) <= guardWakeReach
        )
            standingCamps[site.band - 1]++;
    }
}

/** The place of cell `cell` in the order camps stand in during refill
 *  cycle `cycle`, the lowest going first: a hash of the two, so the order
 *  turns over each cycle and no cell is always the one that goes. */
export function rankCamp(cell: number, cycle: number) {
    let hash = Math.imul(cell ^ Math.imul(cycle + 1, 0x9e3779b1), 0x85ebca6b);
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35);
    hash ^= hash >>> 16;
    return hash >>> 0;
}

/** The rank of cell `cell`'s camp at `seconds` of the room's play: its
 *  `rankCamp` in the refill cycle of play it falls in, so the order turns
 *  over every 90 s of the room's own clock. A room's clock starts at its
 *  first step, so no two rooms turn over together on the wall's second. */
export function readCampRank(cell: number, seconds: number) {
    return rankCamp(cell, Math.floor(seconds / refillSeconds));
}

/** The camp of `band` that goes at `seconds` of play to make room for
 *  cell `cell`: the lowest ranked with no player within `wakeReach`, or
 *  else, for a wake whose player has fewer than `coverCamps` camps within
 *  `wakeReach` (`isCovered` false), the lowest ranked a player woke, where
 *  it ranks under `cell`, so two wakes never take each other's place back
 *  and forth. A covered player's wake takes no woken camp, so when the
 *  rank turns over the parties round a crowded band keep most of their
 *  camps rather than trade them at once. Undefined where none may go. */
function pickEviction(
    band: DeepBand,
    cell: number,
    seconds: number,
    isCovered: boolean,
) {
    const idle = findLowestCamp(idleCamps[band - 1], seconds);
    if (idle !== undefined) return idle;
    if (isCovered) return undefined;
    const woken = findLowestCamp(wokenCamps[band - 1], seconds);
    return woken !== undefined &&
        readCampRank(woken, seconds) < readCampRank(cell, seconds)
        ? woken
        : undefined;
}

/** The lowest ranked of `cells` at `seconds` that has not gone yet. */
function findLowestCamp(cells: readonly number[], seconds: number) {
    let lowest: number | undefined;
    let rank = Infinity;
    for (const cell of cells) {
        if (evicted.has(cell)) continue;
        const each = readCampRank(cell, seconds);
        if (each < rank) {
            lowest = cell;
            rank = each;
        }
    }
    return lowest;
}

/** Writes this pass's taken camps into `DeepTakenTrait`, each waiting
 *  `waitSeconds` of play, and drops each whose wait ended: once a pass,
 *  and only where something changed. */
function noteTaken(
    step: AuthoritativeStep,
    taken: ReadonlyMap<number, number> | undefined,
    waitSeconds: number,
) {
    if (waitSeconds <= 0 && !taken?.size) return;
    let isEnded = false;
    if (taken)
        for (const until of taken.values())
            if (readSecondsUntil(step, until) === 0) isEnded = true;
    if (evicted.size === 0 && !isEnded) return;
    const cells = new Map(taken);
    for (const [cell, until] of cells)
        if (readSecondsUntil(step, until) === 0) cells.delete(cell);
    if (waitSeconds > 0) {
        const until = readGameSecondsAfter(step, waitSeconds);
        for (const cell of evicted) cells.set(cell, until);
    }
    addOrSetTrait(step, step.world, DeepTakenTrait, {
        waitEndsAtSeconds: cells,
    });
}

/** Takes away every shade of the camps that went this pass, and its den:
 *  none of them is in a player's sight, as `gatherCamps` chose them. */
function evictCamps(step: AuthoritativeStep) {
    readEach(step.world, cellShades, ([shade, health], entity) => {
        if (health.current <= 0 || !evicted.has(shade.cell)) return;
        if (shade.den?.isAlive()) destroy(step, shade.den);
        destroy(step, entity);
    });
}

/** Forgets each cell's losses 90 s after its last kill, once no player
 *  stands within 80 m of its middle, so it stands full again: an emptied
 *  cell, as the design says, and a cell its players only thinned. */
function settleCells(step: AuthoritativeStep, now: number, budget: DeepBudget) {
    const cells = step.world.get(DeepCellsTrait)?.cells;
    if (!cells || cells.size === 0) return;
    let isChanged = false;
    for (const [cell, owed] of cells)
        if (isSettled(cell, owed, now, budget)) isChanged = true;
    if (!isChanged) return;
    writeCells(step, (written) => {
        for (const [cell, owed] of written)
            if (isSettled(cell, owed, now, budget)) written.delete(cell);
    });
}

/** Whether cell `cell`'s losses have passed their wait with no player
 *  within 80 m: 90 s, or with the faster refill 90 s over the square root
 *  of the players round it at its last kill, at least 30 s. */
function isSettled(
    cell: number,
    owed: DeepCellRecord,
    now: number,
    { fasterRefill }: DeepBudget,
) {
    const wait = fasterRefill
        ? Math.max(
              refillSeconds / Math.sqrt(Math.max(owed.crowd, 1)),
              fastestRefillSeconds,
          )
        : refillSeconds;
    readCellCentre(cell, centre);
    return (
        now >= owed.lostAtSeconds + wait &&
        measureNearestQuarry(centre.x, centre.z) > refillClearance
    );
}

/** The camps whose middles lie within `wakeReach` of `x`, `z`, of any
 *  band and an emptied one counted, up to `coverCamps`, less those this
 *  pass's wakes already took. */
function countCampsNear(
    x: number,
    z: number,
    record: ReadonlyMap<number, DeepCellRecord> | undefined,
) {
    let camps = 0;
    const from = Math.floor((x - wakeReach) / deepCellSize);
    const to = Math.floor((x + wakeReach) / deepCellSize);
    const fromRow = Math.floor((z - wakeReach) / deepCellSize);
    const toRow = Math.floor((z + wakeReach) / deepCellSize);
    for (let column = from; column <= to; column++)
        for (let row = fromRow; row <= toRow; row++) {
            const cell = readDeepCell(
                (column + 0.5) * deepCellSize,
                (row + 0.5) * deepCellSize,
            );
            readCellCentre(cell, centre);
            if (measureLength(centre.x - x, centre.z - z) > wakeReach) continue;
            //  A camp an earlier wake of this pass took goes this pass.
            if (evicted.has(cell)) continue;
            if (isStanding(cell, record?.get(cell)) && ++camps >= coverCamps)
                return camps;
        }
    return camps;
}

/** What a pass's wakes read: the hour, the cells' records, the ceilings
 *  and the game second that orders an eviction. */
interface WakeContext {
    isNight: boolean;
    record: ReadonlyMap<number, DeepCellRecord> | undefined;
    ceilings: DeepCeilings | null;
    seconds: number;
    /** The cells whose camp a wake took, with the game second each one's
     *  wait ends. */
    taken: ReadonlyMap<number, number> | undefined;
}

/** Spawns the missing shades of every cell whose middle lies within
 *  `wakeReach` of a player, up to `spawnsPerPass`, from a player that
 *  turns over each pass so no player always wakes first. A cell that is
 *  no camp yet stands only under its band's ceiling, or in the place of a
 *  camp that may go; otherwise its wake is refused. */
function wakeCells(
    step: AuthoritativeStep,
    field: LightField,
    { isNight, record, ceilings, seconds, taken }: WakeContext,
) {
    woken.clear();
    let spawns = 0;
    //  The pass's own count, which rises by one each pass at any rate.
    const first =
        quarryCount === 0
            ? 0
            : Math.floor(readGameSeconds(step) / passSeconds + 1e-6) %
              quarryCount;
    for (let turn = 0; turn < quarryCount && spawns < spawnsPerPass; turn++) {
        const { x, z } = quarries[(first + turn) % quarryCount];
        //  A player far inside the line wakes nothing.
        if (readDepthPastLine(x, z) < -wakeReach - deepCellSize) continue;
        const from = Math.floor((x - wakeReach) / deepCellSize);
        const to = Math.floor((x + wakeReach) / deepCellSize);
        const fromRow = Math.floor((z - wakeReach) / deepCellSize);
        const toRow = Math.floor((z + wakeReach) / deepCellSize);
        //  Her camps within reach, up to `coverCamps`: at that many her
        //  wakes take no woken camp's place.
        let camps = countCampsNear(x, z, record);
        for (let column = from; column <= to; column++)
            for (let row = fromRow; row <= toRow; row++) {
                const cell = readDeepCell(
                    (column + 0.5) * deepCellSize,
                    (row + 0.5) * deepCellSize,
                );
                if (woken.has(cell)) continue;
                readCellCentre(cell, centre);
                if (measureLength(centre.x - x, centre.z - z) > wakeReach)
                    continue;
                woken.add(cell);
                const owed = record?.get(cell);
                const band = readBand(centre.x, centre.z);
                const isNew =
                    !!ceilings && isDeepBand(band) && !isStanding(cell, owed);
                const isFull =
                    isNew && standingCamps[band - 1] >= ceilings[band];
                //  A cell whose camp a wake took waits before it takes
                //  another's place, so the two never trade back.
                const waitsUntil = taken?.get(cell);
                if (
                    isFull &&
                    waitsUntil !== undefined &&
                    readSecondsUntil(step, waitsUntil) > 0
                )
                    continue;
                const isCovered = camps >= coverCamps;
                const going = isFull
                    ? pickEviction(band, cell, seconds, isCovered)
                    : undefined;
                if (isFull && going === undefined) {
                    //  Refused for her cover alone: a later player with
                    //  fewer camps near may still wake it.
                    if (isCovered) woken.delete(cell);
                    continue;
                }
                const wasStanding = isStanding(cell, owed);
                const spawned = fillCell(step, field, isNight, cell, owed);
                spawns += spawned;
                if (spawned > 0 && !wasStanding) camps++;
                if (isNew && spawned > 0) {
                    if (going === undefined) standingCamps[band - 1]++;
                    else {
                        evicted.add(going);
                        //  A camp of her own that goes leaves her none
                        //  the more.
                        readCellCentre(going, centre);
                        if (
                            measureLength(centre.x - x, centre.z - z) <=
                            wakeReach
                        )
                            camps--;
                    }
                }
                if (spawns >= spawnsPerPass) return;
            }
    }
}

/** Spawns what cell `cell` is missing of its count at the hour, each at a
 *  point in the cell past the line, in the dark, on floor, and out of
 *  every player's sight; answers how many it spawned. */
function fillCell(
    step: AuthoritativeStep,
    field: LightField,
    isNight: boolean,
    cell: number,
    owed: DeepCellRecord | undefined,
) {
    //  Walkers stand in the budget's cells alone.
    if (!isWalkerCell(cell, spacing)) return 0;
    const { x, z } = readCellCentre(cell, centre);
    if (!isClearOfBorder(x, z)) return 0;
    const band = readBand(x, z);
    if (!isDeepBand(band)) return 0;
    //  A guarded site's own guards stand in its yard's cells in their
    //  stead: a cell whose middle its clearing holds, and the cell that
    //  holds its own middle.
    if (isGuardedCell(readLandmarkSites(step.world), x, z, deepCellSize / 2))
        return 0;
    //  An emptied cell stands nothing until its 90 s, at any hour.
    if (owed?.isEmptied) return 0;
    const counts = living.get(cell);
    let spawned = 0;
    for (const kind of kindsByIndex) {
        const missing =
            readOwed(band, isNight, kind, owed) -
            (counts?.[kindIndex[kind]] ?? 0);
        for (let count = 0; count < missing; count++) {
            //  At the room's bound the rest waits for a body to fall.
            if (room <= 0) return spawned;
            const at = findSpawnPoint(step, field, x, z);
            if (!at) return spawned;
            spawnDeepShade(step, { kind, band, cell, at });
            countLiving(cell, kind);
            room--;
            spawned++;
        }
    }
    return spawned;
}

//  A spawn's point, written in place.
const spawnPoint = { x: 0, y: 0, z: 0 };

/** A point in the cell round `x`, `z` where a shade may come out: past
 *  the line and inside the map, in the dark, on floor, and `deepSpawnGap`
 *  or more from every player; null where `spawnTries` find none. */
function findSpawnPoint(
    step: AuthoritativeStep,
    field: LightField,
    x: number,
    z: number,
) {
    const half = deepCellSize / 2;
    for (let tries = 0; tries < spawnTries; tries++) {
        const pointX = x + randomRange(step, -half, half);
        const pointZ = z + randomRange(step, -half, half);
        if (!isClearOfBorder(pointX, pointZ)) continue;
        if (readDepthPastLine(pointX, pointZ) <= 0) continue;
        if (isInLandmarkClearing(pointX, pointZ, readLandmarkSites(step.world)))
            continue;
        if (measureNearestQuarry(pointX, pointZ) < deepSpawnGap) continue;
        if (readLightDistance(field, pointX, pointZ) >= 0) continue;
        //  Nor in a claim's light the field does not draw, a road post's,
        //  where it would idle out of every chase.
        if (isInClaimLight(burning, pointX, pointZ)) continue;
        if (checkSpawn(step.world, pointX, pointZ) !== SpawnCheck.Clear)
            continue;
        spawnPoint.x = pointX;
        spawnPoint.y = readGroundHeight(step.world, pointX, pointZ);
        spawnPoint.z = pointZ;
        return spawnPoint;
    }
    return null;
}

const hunters = createQuery(
    DeepShadeTrait,
    ReadOnly(ShadeTrait),
    ChaseTrait,
    ReadOnly(TransformTrait, HealthTrait),
);

/** A detour counts as progress because the creature's feet are moving. */
function hasStalled(
    step: AuthoritativeStep,
    shade: TraitRecord<typeof DeepShadeTrait>,
    position: Readonly<Vector3Like>,
    isClosing: boolean,
) {
    if (!isClosing) {
        shade.progressAtSeconds = -1;
        return false;
    }
    const dx = position.x - shade.progressX;
    const dz = position.z - shade.progressZ;
    if (
        shade.progressAtSeconds < 0 ||
        dx * dx + dz * dz >= chaseProgressMetres * chaseProgressMetres
    ) {
        shade.progressX = position.x;
        shade.progressZ = position.z;
        shade.progressAtSeconds = readGameSeconds(step);
        return false;
    }
    return (
        readSecondsSince(step, shade.progressAtSeconds) >=
        hunterUnreachableSeconds
    );
}

function returnToDen(
    step: AuthoritativeStep,
    entity: Entity,
    shade: TraitRecord<typeof DeepShadeTrait>,
    chase: TraitRecord<typeof ChaseTrait>,
) {
    shade.state = DeepShadeState.Returning;
    shade.stateAtSeconds = readGameSeconds(step);
    shade.progressAtSeconds = -1;
    chase.target = shade.den;
    chase.reach = denReach;
    chase.approachSlots = false;
    huntOnBeat(step, entity, null);
    strikeAt(step, entity, { target: null });
}

/** Whether a shade is still short of where it can start its attack. */
function isShortOfAttack(
    kind: ShadeKind,
    chaseReach: number,
    huntsOnBeat: boolean,
    dx: number,
    dy: number,
    dz: number,
) {
    if (huntsOnBeat && measureLength(dx, dz) > commonTellReach) return true;
    if (kind === ShadeKind.Caster && chaseReach < measureStandOff(kind))
        return true;
    return measureLength(dx, dy, dz) > measureStrikeReach(kind);
}

/** Steps each Deep shade's hunt: an idle one notices the nearest player
 *  within that player's range, a chasing one strikes after its tell and
 *  gives up past its leash or once its player is out of its reach, and a
 *  returning one stands idle again at its den. One that cannot get home
 *  goes in `tendCells`. */
function hunt(step: AuthoritativeStep) {
    updateEach(
        step,
        hunters,
        ([shade, { kind }, chase, { position }, health], entity) => {
            if (health.current <= 0 || kind === ShadeKind.Watcher) return;
            //  An idle shade looks once in each of its looks, on the phase
            //  its entity sets; its den is read after that.
            if (
                shade.state === DeepShadeState.Idle &&
                !(entity.has(LandmarkGuardTrait)
                    ? isEvery(step, guardLookSeconds, {
                          offsetSeconds: readLookOffsetSeconds(entity),
                      })
                    : isLookDue(step, entity))
            )
                return;
            const den = shade.den?.get(TransformTrait)?.position;
            if (!shade.den || !den) return;
            //  A landmark's watch notices by its own reaches, and gives up
            //  by them.
            const reaches = (
                entity.has(LandmarkGuardTrait)
                    ? guardNoticeReaches
                    : wildNoticeReaches
            )[kind];
            switch (shade.state) {
                case DeepShadeState.Idle: {
                    const guard = entity.get(LandmarkGuardTrait);
                    //  A landmark's guard notices only a player it sees.
                    const quarry = guard
                        ? findSeenQuarry(step.world, entity, reaches)
                        : findQuarry(position.x, position.z, reaches);
                    if (!quarry) return;
                    if (guard)
                        setTrait(step, entity, LandmarkGuardTrait, {
                            ...guard,
                            seenAtSeconds: readGameSeconds(step),
                        });
                    shade.state = DeepShadeState.Chasing;
                    shade.stateAtSeconds = readGameSeconds(step);
                    //  Once a hunt: a new target mid-chase turns to it on
                    //  the run.
                    shade.holdUntilAtSeconds = readGameSecondsAfter(
                        step,
                        guard?.noticeHoldSeconds ?? deepNoticeHoldSeconds[kind],
                    );
                    if (!entity.has(DeepNoticeHoldTrait))
                        addTrait(step, entity, DeepNoticeHoldTrait);
                    //  Every page that holds it plays its notice from this
                    //  moment, once for the hunt.
                    setTrait(step, entity, ShadeNoticeTrait, {
                        atSeconds: readGameSeconds(step),
                    });
                    chase.target = quarry.character;
                    //  It stands back through its tell, inside its blow.
                    chase.reach = measureStandOff(kind);
                    //  A common's beat places it round the player itself,
                    //  and a thrower holds no place on a ring, which would
                    //  walk it away from a player who comes on.
                    chase.approachSlots = isHeavyBodied(kind);
                    if (kind === ShadeKind.Shade)
                        huntOnBeat(step, entity, quarry.character);
                    return;
                }
                case DeepShadeState.Chasing: {
                    //  A waiting common's chase names its place on the
                    //  beat, not the player.
                    const target =
                        kind === ShadeKind.Shade
                            ? readCommonQuarry(entity)
                            : chase.target;
                    const quarry = target && findQuarryOf(target);
                    const guard = entity.get(LandmarkGuardTrait);
                    const leash = guard?.leash ?? leashReach;
                    //  Past its leash, or its player past where it could
                    //  notice the player from the leash's end, such as
                    //  from a chase stalled at a bank it cannot climb.
                    const isLeashed =
                        measureLength(position.x - den.x, position.z - den.z) >
                            leash ||
                        (!!quarry &&
                            measureLength(quarry.x - den.x, quarry.z - den.z) >
                                leash + reaches[NoticeCue.Gunshot]);
                    const isLost =
                        !!guard &&
                        !!quarry &&
                        hasLostSight(step, entity, guard, quarry.character);
                    if (!quarry || !quarry.isFair || isLeashed || isLost) {
                        returnToDen(step, entity, shade, chase);
                        return;
                    }
                    //  A caster out of sight of its quarry closes in by its
                    //  route until its brand can see the player.
                    if (kind === ShadeKind.Caster)
                        chase.reach = readThrowReach(
                            step.world,
                            entity,
                            quarry.character,
                        );
                    const isHeld =
                        isFlinching(step, entity) ||
                        readSecondsUntil(step, shade.holdUntilAtSeconds) > 0;
                    const isWaiting =
                        kind === ShadeKind.Shade &&
                        (readField(entity, CommonWaitTrait, "thereAtSeconds") ??
                            -1) >= 0;
                    const huntsOnBeat =
                        kind === ShadeKind.Shade &&
                        quarry.character.has(TellClockTrait);
                    const wasCasting = entity.has(CastingTrait);
                    const strike = tryStrikeAt(step, entity, {
                        target: quarry.character,
                        isHeld,
                    });
                    const isClosing =
                        !isHeld &&
                        !isWaiting &&
                        !wasCasting &&
                        strike !== ClawAttempt.Started &&
                        (strike === Refusal.NoLineOfSight ||
                            strike === Refusal.OutOfRange ||
                            isShortOfAttack(
                                kind,
                                chase.reach,
                                huntsOnBeat,
                                quarry.x - position.x,
                                quarry.y - position.y,
                                quarry.z - position.z,
                            ));
                    if (hasStalled(step, shade, position, isClosing)) {
                        returnToDen(step, entity, shade, chase);
                        emitEvent(step, DeepChaseStalledEvent, { entity });
                        return;
                    }
                    return;
                }
                case DeepShadeState.Returning:
                    if (
                        measureLength(position.x - den.x, position.z - den.z) <=
                        denReach + 0.5
                    ) {
                        shade.state = DeepShadeState.Idle;
                        shade.stateAtSeconds = readGameSeconds(step);
                    }
                    return;
            }
        },
    );
}

/** Seconds into each `lookSeconds` an idle Deep shade looks at, from
 *  its entity's number alone, so a replay and a rerun give the same night
 *  whatever order a query walks. */
export function readLookOffsetSeconds(entity: Entity) {
    return (readLookPhase(entity) * lookSeconds) / lookPhases;
}

/** `entity`'s phase among `lookPhases`: a golden-ratio hash's top two
 *  bits, which spread consecutive numbers. */
const readLookPhase = (entity: Entity) =>
    Math.imul(entity.id(), 0x9e3779b1) >>> 30;

//  Whether each phase's look is due, read once a step for every shade.
const lookDue = Array.from({ length: lookPhases }, () => false);
let lookWorld: World | null = null;
let lookTick = -1;

/** Whether an idle Deep shade `entity` looks and tests its light on
 *  `step`: one step in four at 20 a second, on its own phase. */
function isLookDue(step: AuthoritativeStep, entity: Entity) {
    const tick = readTickIndex(step.tick);
    if (step.world !== lookWorld || tick !== lookTick) {
        lookWorld = step.world;
        lookTick = tick;
        for (let phase = 0; phase < lookPhases; phase++)
            lookDue[phase] = isEvery(step, lookSeconds, {
                offsetSeconds: (phase * lookSeconds) / lookPhases,
            });
    }
    return lookDue[readLookPhase(entity)];
}

/** Seconds between two sight checks of a landmark's guard, so its three
 *  guards cost a ray or two a second each. */
export const guardLookSeconds = 0.5;
/** Seconds a landmark's guard chases a player it cannot see before it
 *  gives up, as a Hunt or Metro enemy loses a player behind cover (from
 *  memory). */
export const guardLostSeconds = 3;

/** Whether `guard`'s chase has gone `guardLostSeconds` without sight of
 *  `target`, read every `guardLookSeconds`; a sight read keeps its game
 *  seconds. */
function hasLostSight(
    step: AuthoritativeStep,
    entity: Entity,
    guard: TraitRecord<typeof LandmarkGuardTrait>,
    target: Entity,
) {
    if (!isEvery(step, guardLookSeconds)) return false;
    if (hasLineOfSight(step.world, entity, target)) {
        setTrait(step, entity, LandmarkGuardTrait, {
            ...guard,
            seenAtSeconds: readGameSeconds(step),
        });
        return false;
    }
    return readSecondsSince(step, guard.seenAtSeconds) > guardLostSeconds;
}

/** The nearest player a creature at `x`, `z` notices by `reaches`: one a
 *  creature may follow, within the range of what it notices her by. */
function findQuarry(x: number, z: number, reaches: NoticeReach) {
    let found: Quarry | null = null;
    let nearest = Infinity;
    for (let index = 0; index < quarryCount; index++) {
        const quarry = quarries[index];
        if (!quarry.isFair) continue;
        const away = measureLength(quarry.x - x, quarry.z - z);
        if (away <= reaches[quarry.notice] && away < nearest) {
            found = quarry;
            nearest = away;
        }
    }
    return found;
}

/** The nearest player the guard sees and can notice by its ordinary
 * reach or by a strike on one of its own site's nodes. */
function findSeenQuarry(world: World, looker: Entity, reaches: NoticeReach) {
    const at = looker.get(TransformTrait)?.position;
    if (!at) return null;
    const guard = looker.get(LandmarkGuardTrait);
    const limit = guard?.noticeLimit || Infinity;
    let found: Quarry | null = null;
    let nearest = Infinity;
    for (let index = 0; index < quarryCount; index++) {
        const quarry = quarries[index];
        if (!quarry.isFair) continue;
        const away = measureLength(quarry.x - at.x, quarry.z - at.z);
        if (away >= nearest) continue;
        const noise = quarry.miningNoise;
        const hearsStrike =
            noise &&
            noise.site === guard?.site &&
            measureLength(noise.x - at.x, noise.z - at.z) <= miningNoticeReach;
        if (away > Math.min(limit, reaches[quarry.notice]) && !hearsStrike)
            continue;
        if (!hasLineOfSight(world, looker, quarry.character)) continue;
        found = quarry;
        nearest = away;
    }
    return found;
}

/** The player whose character is `character`, as this step read it. */
function findQuarryOf(character: Entity) {
    for (let index = 0; index < quarryCount; index++)
        if (quarries[index].character === character) return quarries[index];
    return null;
}

/** The Deep's step, inside the night's: its kills counted, a pass over
 *  its cells every `passSeconds` seconds under `budget`, and every
 *  shade's hunt. */
export function advanceDeep(
    step: AuthoritativeStep,
    field: LightField,
    clock: NightClock,
    budget: DeepBudget,
) {
    gatherQuarries(step);
    hearGunshots(step);
    hearNodeStrikes(step);
    wakeShotShades(step);
    countKills(step);
    if (isEvery(step, passSeconds)) tendCells(step, field, clock, budget);
    hunt(step);
}

/** Turns each Deep creature a player's hit lands on to hunt that
 *  player, whatever its notice reach, where the shooter stands within the
 *  room's interest radius, the farthest a page sees it from; one hunting
 *  a player keeps its hunt. Its leash holds as for any hunt. A hit that
 *  takes no health is no hit. */
function wakeShotShades(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, DamagedEvent)) {
        if (!entity?.has(DeepShadeTrait) || record.healthTaken <= 0) continue;
        const player = record.instigatorPlayer;
        const character = player && findCharacter(step.world, player);
        const at = character?.get(TransformTrait)?.position;
        const from = entity.get(TransformTrait)?.position;
        if (!character || !at || !from) continue;
        if (measureLength(at.x - from.x, at.z - from.z) > interestRadius)
            continue;
        provokeDeepShade(step, entity, character);
    }
}

const holders = createQuery(
    DeepShadeTrait,
    ChaseTrait,
    TransformTrait,
    DeepNoticeHoldTrait,
);
const struck = new Set<Entity>();
const restFacing = new Vector3(0, 0, -1);
const facingWay = new Vector3();
const facingTurn = new Quaternion();

/** Holds each Deep creature on its spot through its notice, turning it to
 *  face its player at its turn rate, as `characters()` turns a body: run
 *  after the step sets the creatures' speeds, as a flinch's hold is. A hit
 *  this step that takes health ends the hold, so its flinch, or its run,
 *  starts at once. */
export function holdNoticing(step: AuthoritativeStep) {
    struck.clear();
    for (const { entity, record } of readEvents(step, DamagedEvent))
        if (entity && record.healthTaken > 0) struck.add(entity);
    updateEach(step, holders, ([shade, chase, transform], entity) => {
        const isOver = readSecondsUntil(step, shade.holdUntilAtSeconds) === 0;
        if (isOver || struck.has(entity)) {
            if (!isOver) shade.holdUntilAtSeconds = -1;
            removeTrait(step, entity, DeepNoticeHoldTrait);
            return;
        }
        chase.speed = 0;
        const to = readCommonQuarry(entity)?.get(TransformTrait)?.position;
        if (!to) return;
        const from = transform.position;
        facingWay.set(to.x - from.x, 0, to.z - from.z);
        if (facingWay.lengthSq() === 0) return;
        facingTurn.setFromUnitVectors(restFacing, facingWay.normalize());
        const { turnRate } =
            entity.get(MovementTrait) ?? characterMovementSettings;
        turnTowards(
            transform.rotation,
            facingTurn,
            turnRate * step.deltaSeconds,
        );
    });
}

/** Overrides the default shade speed for Deep shades. An idle guard walks
 *  its route, a guardian stands through its slam's wind-up, and any other
 *  runs at its band's speed up to its kind's. */
export const readDeepShadeSpeed: ShadeSpeedReader = (entity, band) => {
    if (!isDeepBand(band)) return undefined;
    if (!entity.has(DeepShadeTrait)) return undefined;
    //  A guardian stands through its slam's wind-up, so its ring stays
    //  where it rose and a player steps out of it.
    if (isGuardianSlam(readField(entity, CastingTrait, "ability"))) return 0;
    //  A landmark's guard walks its route until it hunts.
    if (
        entity.has(LandmarkGuardTrait) &&
        readField(entity, DeepShadeTrait, "state") === DeepShadeState.Idle
    )
        return readField(entity, LandmarkGuardTrait, "walkSpeed");
    const kind = readField(entity, ShadeTrait, "kind") ?? ShadeKind.Shade;
    return Math.min(deepRunSpeeds[band], readKindSpeed(kind));
};

/** Every Deep shade standing in `world`, for a bench's count. */
export function countDeepShades(world: World) {
    let count = 0;
    readEach(world, cellShades, () => {
        count++;
    });
    return count;
}

/** The Deep's standing camps and shades in bands 1 to 4, by band, as a
 *  bench reads them: a camp is a cell its shades stand in, and an emptied
 *  camp, which holds its place against the ceiling until it refills,
 *  counts apart. */
export interface DeepCensus {
    camps: number[];
    shades: number[];
    emptied: number[];
}

//  The last census, of one world at one tick: a bench's gauges read it
//  six times a step.
const census: DeepCensus = {
    camps: [0, 0, 0, 0],
    shades: [0, 0, 0, 0],
    emptied: [0, 0, 0, 0],
};
const censusCells = new Set<number>();
let censusWorld: World | null = null;
let censusTick = -1;

/** The Deep's camps and shades by band in `world` now, counted once a
 *  tick; the record is the module's own, so a caller copies what it
 *  keeps. */
export function readDeepCensus(world: World): Readonly<DeepCensus> {
    const tick = readTickIndex(readWorldTick(world));
    if (world === censusWorld && tick === censusTick) return census;
    censusWorld = world;
    censusTick = tick;
    census.camps.fill(0);
    census.shades.fill(0);
    census.emptied.fill(0);
    censusCells.clear();
    readEach(world, keptShades, ([shade, { kind }, health]) => {
        if (kind === ShadeKind.Watcher || health.current <= 0) return;
        if (shade.cell === guardCell) return;
        readCellCentre(shade.cell, censusCentre);
        const band = readBand(censusCentre.x, censusCentre.z);
        if (!isDeepBand(band)) return;
        census.shades[band - 1]++;
        if (censusCells.has(shade.cell)) return;
        censusCells.add(shade.cell);
        census.camps[band - 1]++;
    });
    for (const [cell, owed] of world.get(DeepCellsTrait)?.cells ?? []) {
        if (!owed.isEmptied || censusCells.has(cell)) continue;
        readCellCentre(cell, censusCentre);
        const band = readBand(censusCentre.x, censusCentre.z);
        if (isDeepBand(band)) census.emptied[band - 1]++;
    }
    return census;
}
const censusCentre = { x: 0, z: 0 };
