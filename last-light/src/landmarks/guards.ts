import {
    addOrSetTrait,
    addTrait,
    DamagedEvent,
    defineEvent,
    defineTrait,
    emitEvent,
    EventScope,
    Reach,
    cosine,
    createQuery,
    destroy,
    DiedEvent,
    DownedTrait,
    findCharacter,
    findCharacterPlayer,
    GroundKind,
    GroundTrait,
    HealthTrait,
    measureLength,
    readEach,
    readEvents,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    setTrait,
    sine,
    spawn,
    TransformTrait,
    turnTowards,
    updateEach,
    type AuthoritativeStep,
    type Entity,
    type World,
    isEvery,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { readGroundHeight } from "../night/ground";
import { keeperCapsule } from "../movement/keeperBody";
import { ShadeKind, shadeCapsules, ShadeTrait } from "../night/shades";
import {
    DeepDenTrait,
    DeepShadeState,
    DeepShadeTrait,
    deepSpawnGap,
    readRemainingDeepCapacity,
    spawnDeepShade,
} from "../deep/population";
import { guardCell, LandmarkGuardTrait } from "../deep/traits";
import { RevivedEvent } from "../deep/knockout";
import { creatureWalkShare } from "../night/table";
import {
    isCacheTaken,
    readCacheGuardFalls,
    readCacheWindowIndex,
} from "./cache";
import { findLandmarkRecord, LandmarkTrait } from "./record";
import { removeCampChest, standCampChest } from "./chest";
import {
    askSiteRoom,
    dropSiteAsk,
    isSiteAskWaiting,
    isSiteReachHeld,
} from "./siteRoom";
import {
    addStandingGuard,
    createSiteFight,
    isFightJoined,
    listCredited,
    noteGuardHit,
    noteGuardKill,
    noteRevive,
    type SiteFight,
} from "./credit";
import {
    cachePatrolLeash,
    fortCasterNoticeReach,
    fortPatrolLeash,
    guardReturn,
    guardSleepReach,
    guardWakeReach,
    isCampChestSite,
    isSiteOnMap,
    placeInYard,
    SiteKind,
    type GuardedSite,
    type PatrolledSite,
    type PvpCacheSite,
} from "./sites";

//  A guarded site's own guards, a watch fort's or a burnt camp's: the
//  Deep's shade and caster as built, which its site stands, walks and
//  stands again, apart from every cell. Its patrol's shades walk one loop
//  round the yard, evenly apart; a fort's caster stands watch in the
//  gate's lane and holds its notice longer, so a player reads it before
//  its first blow. The Deep's hunt notices, chases and gives up for them,
//  by sight. Its watch keeps the fight's credit to its clear, stands a
//  camp's chest there, and stands the guards again by the
//  one return rule, with a bark before.

export { guardSleepReach, guardWakeReach } from "./sites";
/** Metres a patrol's shade gives up at, from where its chase began. */
export const patrolLeash = 30;
/** Metres the lane's caster gives up at, from its post. */
export const casterLeash = 25;
/** Seconds the lane's caster stands on its notice, turning to the player
 *  with its notice clip and voice, against every other Deep creature's
 *  0.4 s: the warning before its first blow (est.). */
export const casterNoticeSeconds = 1.2;
/** Metres from its route point a patrol's shade lets its point walk on
 *  within, so the point never outruns it. */
const keepUpReach = 3;

/** Seconds before its guards stand again that a site's bark sounds (a
 *  guess). */
export const guardBarkSeconds = 5;

/** A clear as the return rule reads it. */
interface GuardReturnOptions {
    /** The Unix second the site's last guard fell. */
    clearedAtSeconds: number;
    /** The Unix second the wake reach last emptied, or -1 while a player
     *  stands in it. */
    emptiedAtSeconds: number;
}

/** The Unix second a cleared site's guards stand again: 90 s after the
 *  last player leaves its wake reach, or 5 minutes after the clear,
 *  whichever comes first. */
export function readGuardReturnAt(clear: GuardReturnOptions): number {
    const latestReturnSeconds =
        clear.clearedAtSeconds + guardReturn.mostSeconds;
    if (clear.emptiedAtSeconds < 0) return latestReturnSeconds;
    return Math.min(
        latestReturnSeconds,
        clear.emptiedAtSeconds + guardReturn.emptySeconds,
    );
}

/** A landmark's guard slot: which creature it fields, and whether it is
 *  a camp's outer guard, which stands at its post off the loop. */
interface GuardSlot {
    slot: number;
    kind: ShadeKind.Shade | ShadeKind.Caster | ShadeKind.Breaker;
    isOuter?: boolean;
}

/** Whether `slot` of `site` walks the patrol's loop: a camp's commons
 *  but its outer guard. A working's commons, an outer guard and the
 *  elites stand at their posts. */
function isPatrolSlot(
    site: GuardedSite,
    slot: GuardSlot,
): site is PatrolledSite {
    return (
        site.kind !== SiteKind.SulfurWorking &&
        slot.kind === ShadeKind.Shade &&
        !slot.isOuter
    );
}

/** The watch's commons, then its outer guard and elites where present. */
export function listGuardSlots(site: GuardedSite): GuardSlot[] {
    const slots: GuardSlot[] = [];
    const commons =
        site.kind === SiteKind.SulfurWorking
            ? site.posts.length
            : site.patrol.shades;
    for (let slot = 0; slot < commons; slot++)
        slots.push({ slot, kind: ShadeKind.Shade });
    if ("outer" in site)
        slots.push({
            slot: slots.length,
            kind: ShadeKind.Shade,
            isOuter: true,
        });
    if (site.caster) slots.push({ slot: slots.length, kind: ShadeKind.Caster });
    if (site.heavy) slots.push({ slot: slots.length, kind: ShadeKind.Breaker });
    return slots;
}

/** The point on `site`'s patrol loop at `phase` radians. */
export function readPatrolPoint(site: PatrolledSite, phase: number) {
    return {
        x: site.middle.x + site.patrol.radius * cosine(phase),
        z: site.middle.z + site.patrol.radius * sine(phase),
    };
}

/** The phase a patrol slot starts at, evenly apart round the loop. */
function readStartPhase(site: PatrolledSite, slot: number) {
    const offset = site.kind === SiteKind.PvpCache ? Math.PI / 4 : 0;
    return (
        site.gateBearing + offset + (slot * 2 * Math.PI) / site.patrol.shades
    );
}

/** Where a slot's guard stands watch at rest: its loop's point, or the
 *  caster's or the heavy's post. */
function readPost(site: GuardedSite, { slot, kind, isOuter }: GuardSlot) {
    if (isOuter && "outer" in site) return placeInYard(site, site.outer);
    if (kind === ShadeKind.Caster && site.caster)
        return placeInYard(site, site.caster);
    if (kind === ShadeKind.Breaker && site.heavy)
        return placeInYard(site, site.heavy);
    return site.kind === SiteKind.SulfurWorking
        ? placeInYard(site, site.posts[slot])
        : readPatrolPoint(site, readStartPhase(site, slot));
}

/** The farthest a site's commons or elites can reach from its center. */
export function measureGuardReach(site: GuardedSite) {
    const leash =
        site.kind === SiteKind.WatchFort
            ? fortPatrolLeash
            : site.kind === SiteKind.PvpCache
              ? cachePatrolLeash
              : patrolLeash;
    const commons =
        site.kind === SiteKind.SulfurWorking
            ? Math.max(
                  ...site.posts.map(({ right, ahead }) =>
                      measureLength(right, ahead),
                  ),
              ) + patrolLeash
            : site.patrol.radius + leash;
    return Math.max(
        commons,
        site.caster
            ? measureLength(site.caster.right, site.caster.ahead) + casterLeash
            : 0,
        site.heavy
            ? measureLength(site.heavy.right, site.heavy.ahead) + patrolLeash
            : 0,
    );
}

/** What a guarded site's watch keeps, the room's alone. */
export interface WatchRecord {
    site: string;
    /** The Unix second each slot's guard last fell, -1 for one standing or
     *  never fallen. */
    fallenAtSeconds: readonly number[];
    /** Its fight since its guards stood, for the credit at its clear. */
    fight: SiteFight;
    /** The Unix second its last guard fell, -1 while it is not cleared. */
    clearedAtSeconds: number;
    /** The Unix second its wake reach last emptied since the clear, -1
     *  while a player stands in it. */
    emptiedAtSeconds: number;
    /** The return second its bark named, which then holds, -1 for none. */
    announcedReturnAtSeconds: number;
    /** Whether a player woke it and the room's bound had no room for its
     *  whole patrol on its last pass: "Patrol returning". */
    isHeldByBound: boolean;
    /** Whether a woken or due fort watch has nowhere for its whole group to stand. */
    isHeldBySpace?: boolean;
    /** The half hour this cache's pack belongs to. */
    cacheWindowIndex?: number;
}

/** A watch's record with nothing fallen and no fight. */
function createWatchRecord(site: string): WatchRecord {
    return {
        site,
        fallenAtSeconds: [],
        fight: createSiteFight(),
        clearedAtSeconds: -1,
        emptiedAtSeconds: -1,
        announcedReturnAtSeconds: -1,
        isHeldByBound: false,
        isHeldBySpace: false,
        cacheWindowIndex: -1,
    };
}

/** On a guarded site's watch, an entity of its own with no place, the
 *  room's alone: its record. A restart stands every guard again, since no
 *  save keeps it. */
export const LandmarkWatchTrait = defineTrait(
    "landmarkWatch",
    (): WatchRecord => createWatchRecord(""),
    { reach: Reach.Authority },
);

/** A site's bark before its guards stand again, at its middle, which each
 *  page within reach sounds and shows. */
export const GuardsStirredEvent = defineEvent(
    "guardsStirred",
    { site: "", x: 0, z: 0, returnAtSeconds: 0 },
    { scope: EventScope.Global },
);

const watches = createQuery(LandmarkWatchTrait);

/** The watch of the site `id`, or null. */
/** Every watch of `world` by its site, read once for a pass over the
 *  sites in place of a scan for each. */
export function indexLandmarkWatches(world: World): Map<string, Entity> {
    const found = new Map<string, Entity>();
    readEach(world, watches, ([watch], entity) => {
        found.set(watch.site, entity);
    });
    return found;
}

export function findLandmarkWatch(world: World, id: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, watches, ([watch], entity) => {
        if (watch.site === id) found = entity;
    });
    return found;
}

/** Whether the guardian must wait for its watch to find places to stand. */
export function isFortWatchWaitingForSpace(world: World, site: string) {
    return (
        findLandmarkWatch(world, site)?.get(LandmarkWatchTrait)
            ?.isHeldBySpace === true
    );
}

/** The Unix second a cleared watch's guards stand again: the second its
 *  bark named, or the return rule's. */
export function readWatchReturnAt(record: WatchRecord): number {
    return record.announcedReturnAtSeconds >= 0
        ? record.announcedReturnAtSeconds
        : readGuardReturnAt(record);
}

/** The record of `watch`, a fresh copy where it has none. */
function readWatch(watch: Entity, site: string): WatchRecord {
    return watch.get(LandmarkWatchTrait) ?? createWatchRecord(site);
}

/** Writes `record` onto `watch`, its lists fresh. */
function writeWatch(
    step: AuthoritativeStep,
    watch: Entity,
    record: WatchRecord,
) {
    addOrSetTrait(step, watch, LandmarkWatchTrait, {
        ...record,
        fallenAtSeconds: [...record.fallenAtSeconds],
        fight: {
            guardsHealth: record.fight.guardsHealth,
            fighters: record.fight.fighters.map((each) => ({ ...each })),
        },
    });
}

/** The second slot `slot` of `record` fell at, or -1. */
function readFallenAt(record: WatchRecord, slot: number) {
    return record.fallenAtSeconds[slot] ?? -1;
}

/** `record` with slot `slot` fallen at `seconds`, or standing at -1. */
function withFallenAt(
    record: WatchRecord,
    slot: number,
    seconds: number,
): WatchRecord {
    const fallenAtSeconds = [...record.fallenAtSeconds];
    while (fallenAtSeconds.length <= slot) fallenAtSeconds.push(-1);
    fallenAtSeconds[slot] = seconds;
    return { ...record, fallenAtSeconds };
}

/** Whether every slot of `site` has fallen in `record`: its clear. */
function isEverySlotFallen(site: GuardedSite, record: WatchRecord) {
    return listGuardSlots(site).every(
        ({ slot }) => readFallenAt(record, slot) >= 0,
    );
}

const grounds = createQuery(GroundTrait);
const guards = createQuery(LandmarkGuardTrait, DeepShadeTrait, HealthTrait);

//  This pass's standing guards, by site and slot, read once a pass.
const guardsBySite = new Map<string, Map<number, Entity>>();

/** Gathers every standing guard of `world` by its site and slot. */
function gatherGuards(world: World) {
    for (const slots of guardsBySite.values()) slots.clear();
    readEach(world, guards, ([guard, , health], entity) => {
        if (health.current <= 0) return;
        let slots = guardsBySite.get(guard.site);
        if (!slots) {
            slots = new Map();
            guardsBySite.set(guard.site, slots);
        }
        slots.set(guard.slot, entity);
    });
}

//  Every player's feet this pass, written in place.
const feet: { x: number; z: number }[] = [];

/** Gathers every player's feet this pass, for `measureNearestFoot`. */
export function gatherFeet(world: World) {
    feet.length = 0;
    for (const player of readPlayers(world)) {
        const at = findCharacter(world, player)?.get(TransformTrait)?.position;
        if (at) feet.push({ x: at.x, z: at.z });
    }
}

/** Metres from `x`, `z` to the nearest player's feet `gatherFeet` read. */
export function measureNearestFoot(x: number, z: number) {
    let nearest = Infinity;
    for (const at of feet)
        nearest = Math.min(nearest, measureLength(at.x - x, at.z - z));
    return nearest;
}

/** The space already taken by a standing guard or a point chosen this pass. */
interface GuardSpace {
    x: number;
    z: number;
    radius: number;
}

/** The guard's preferred positions: its post and the ring points outside
 *  player sight, then any clear but visible points at a warned return,
 *  farthest from players first. */
function* listStandPoints(
    site: GuardedSite,
    post: { x: number; z: number },
    radius: number,
    due: boolean,
): Generator<GuardSpace, void> {
    const near: { at: GuardSpace; metres: number }[] = [];
    const isFort = site.kind === SiteKind.WatchFort;
    // Try the post and the twelve ring points first. A warned fort return
    // can also use the gaps between ring points when players crowd them.
    const samples = isFort && due ? 24 : 12;
    for (let turn = -1; turn < samples; turn++) {
        const angle = ((turn < 12 ? turn : turn - 11.5) * Math.PI) / 6;
        const x = turn < 0 ? post.x : site.middle.x + 45 * cosine(angle);
        const z = turn < 0 ? post.z : site.middle.z + 45 * sine(angle);
        const at = { x, z, radius };
        const metres = measureNearestFoot(x, z);
        if (isFort && metres < keeperCapsule.radius + radius) continue;
        if (metres >= deepSpawnGap) yield at;
        else if (due) near.push({ at, metres });
    }
    near.sort((a, b) => b.metres - a.metres);
    for (const { at } of near) yield at;
}

/** Chooses where the missing slots stand, reserving space for the fort watch. */
function findStandPoints(
    site: GuardedSite,
    standing: ReadonlyMap<number, Entity> | undefined,
    missing: readonly GuardSlot[],
    due: boolean,
) {
    const points = new Map<number, GuardSpace>();
    const candidates = (slot: GuardSlot) =>
        listStandPoints(
            site,
            readPost(site, slot),
            shadeCapsules[slot.kind].radius,
            due,
        );
    if (site.kind !== SiteKind.WatchFort) {
        for (const slot of missing) {
            const { value: at } = candidates(slot).next();
            if (at) points.set(slot.slot, at);
        }
        return points;
    }

    const occupied: GuardSpace[] = [];
    for (const guard of standing?.values() ?? []) {
        const at = guard.get(TransformTrait)?.position;
        const kind = guard.get(ShadeTrait)?.kind;
        if (at && kind)
            occupied.push({
                x: at.x,
                z: at.z,
                radius: shadeCapsules[kind].radius,
            });
    }
    const fits = (at: GuardSpace) =>
        occupied.every(
            (other) =>
                measureLength(other.x - at.x, other.z - at.z) >=
                other.radius + at.radius,
        );
    const options = missing.map((slot) => [...candidates(slot)].filter(fits));

    // Keep each slot's usual preference where the whole watch still fits.
    // Try another point if the current choice strands a later slot.
    function placeRest(index: number): boolean {
        if (index === missing.length) return true;
        for (const at of options[index]) {
            if (!fits(at)) continue;
            occupied.push(at);
            const leavesRoom = options.every(
                (later, slot) => slot <= index || later.some(fits),
            );
            if (leavesRoom && placeRest(index + 1)) {
                points.set(missing[index].slot, at);
                return true;
            }
            occupied.pop();
        }
        return false;
    }
    return placeRest(0) ? points : null;
}

/** Stands one guard of `site`'s slot at `at`, its den on its post, so it
 *  walks home to its watch. */
function standGuard(
    step: AuthoritativeStep,
    site: GuardedSite,
    slot: GuardSlot,
    at: { x: number; z: number },
) {
    const guard = spawnDeepShade(step, {
        kind: slot.kind,
        band: site.band,
        cell: guardCell,
        at: { x: at.x, y: readGroundHeight(step.world, at.x, at.z), z: at.z },
    });
    const isCaster = slot.kind === ShadeKind.Caster;
    const isPatrol = isPatrolSlot(site, slot);

    addTrait(step, guard, LandmarkGuardTrait, {
        site: site.id,
        slot: slot.slot,
        leash: isCaster
            ? casterLeash
            : slot.isOuter
              ? readOuterLeash(site)
              : isPatrol && site.kind === SiteKind.WatchFort
                ? fortPatrolLeash
                : isPatrol && site.kind === SiteKind.PvpCache
                  ? cachePatrolLeash
                  : patrolLeash,
        noticeHoldSeconds: isCaster ? casterNoticeSeconds : 0.4,
        noticeLimit:
            isCaster && site.kind === SiteKind.WatchFort
                ? fortCasterNoticeReach
                : 0,
        walkSpeed: readPatrolSpeed(site),
        phase: isPatrol ? readStartPhase(site, slot.slot) : 0,
        seenAtSeconds: -1,
    });
    //  Its den is its post, wherever it stood up.
    const post = readPost(site, slot);
    denMoves.set(guard, post);
    return guard;
}

//  The dens to move this pass, by their guard, written in place.
const denMoves = new Map<Entity, { x: number; z: number }>();
const dens = createQuery(DeepDenTrait, TransformTrait);

/** Moves each den `denMoves` names to its point on the ground. */
function moveDens(step: AuthoritativeStep) {
    if (denMoves.size === 0) return;
    const byDen = new Map<Entity, { x: number; z: number }>();
    for (const [guard, to] of denMoves) {
        const den = guard.get(DeepShadeTrait)?.den;
        if (den) byDen.set(den, to);
    }
    updateEach(step, dens, ([transform], den) => {
        const to = byDen.get(den);
        if (!to) return;
        transform.position.set(
            to.x,
            readGroundHeight(step.world, to.x, to.z),
            to.z,
        );
    });
    denMoves.clear();
}

/** Walks each idle patrol shade's route point on round its loop, at its
 *  walk, while the shade keeps up with it. */
function walkPatrol(
    step: AuthoritativeStep,
    site: PatrolledSite,
    guard: Entity,
    seconds: number,
) {
    const record = guard.get(LandmarkGuardTrait);
    const shade = guard.get(DeepShadeTrait);
    const at = guard.get(TransformTrait)?.position;
    const den = shade?.den?.get(TransformTrait)?.position;
    if (!record || !shade || !at || !den) return;
    if (shade.state !== DeepShadeState.Idle) return;
    if (measureLength(at.x - den.x, at.z - den.z) > keepUpReach) return;
    const turn = (readPatrolSpeed(site) / site.patrol.radius) * seconds;
    const phase = (record.phase + turn) % (2 * Math.PI);
    setTrait(step, guard, LandmarkGuardTrait, { ...record, phase });
    denMoves.set(guard, readPatrolPoint(site, phase));
}

/** How a guard that stands at its post looks round: radians either side
 *  of the way out from its site's middle, seconds it holds each look, and
 *  radians a second it turns between them, a slow turn of the head and
 *  shoulders. Skyrim's posted guards look about between idles (from
 *  memory). Sight is no cone, so the look changes nothing it notices. */
const postLook = { radians: 0.6, holdSeconds: 6, turnRate: 0.9 };
/** The looks a standing guard turns through in turn, as shares of
 *  `postLook.radians`: out, to one side, out, to the other. */
const postLooks = [0, 1, 0, -1] as const;
/** Metres from its post within which a guard stands at it, rather than
 *  walks home to it. */
const atPostReach = 0.5;

const posted = createQuery(LandmarkGuardTrait, DeepShadeTrait, TransformTrait);
const outward = new Vector3();
const lookTurn = new Quaternion();
const restFacing = new Vector3(0, 0, -1);
const up = new Vector3(0, 1, 0);

/** The slots of each site, listed once. */
const slotsOf = new WeakMap<GuardedSite, Map<number, GuardSlot>>();

function readSlot(site: GuardedSite, slot: number) {
    let held = slotsOf.get(site);
    if (!held) {
        held = new Map(listGuardSlots(site).map((each) => [each.slot, each]));
        slotsOf.set(site, held);
    }
    return held.get(slot);
}

/** Turns each idle guard that stands at its post, rather than walking a
 *  loop, through a slow look round: out from its site's middle, then to
 *  either side in turn, each guard on its own beat. A standing creature
 *  otherwise stood still facing one way. */
export function lookRoundPosts(
    step: AuthoritativeStep,
    sites: readonly GuardedSite[],
) {
    const byId = readSitesById(sites);
    const now = readUnixSeconds(step);
    updateEach(step, posted, ([record, shade, transform], guard) => {
        if (shade.state !== DeepShadeState.Idle) return;
        const site = byId.get(record.site);
        const slot = site && readSlot(site, record.slot);
        if (!site || !slot || isPatrolSlot(site, slot)) return;
        const post = shade.den?.get(TransformTrait)?.position;
        const at = transform.position;
        if (!post || measureLength(at.x - post.x, at.z - post.z) > atPostReach)
            return;
        outward.set(post.x - site.middle.x, 0, post.z - site.middle.z);
        if (outward.lengthSq() < 1e-6) outward.copy(restFacing);
        lookTurn.setFromUnitVectors(restFacing, outward.normalize());
        //  Each guard's beat from its entity's number, by a golden-ratio
        //  hash, so a camp's guards never turn together.
        const offset =
            ((Math.imul(guard.id(), 0x9e3779b1) >>> 0) / 2 ** 32) *
            postLooks.length;
        const beat = Math.floor(now / postLook.holdSeconds + offset);
        lookTurn.premultiply(
            outwardLook.setFromAxisAngle(
                up,
                postLooks[beat % postLooks.length] * postLook.radians,
            ),
        );
        turnTowards(
            transform.rotation,
            lookTurn,
            postLook.turnRate * step.deltaSeconds,
        );
    });
}
const outwardLook = new Quaternion();

/** Seconds between two passes over the landmarks' watches. */
export const guardPassSeconds = 0.5;

/** Metres from a site's middle a revive counts toward the nearest fight
 *  within, where no guard downed the revived player: the lamp warning's
 *  and a signal's 60 m, a player at the site. */
export const reviveCountReach = 60;

/** The sites by id, each list's made once. */
const sitesById = new WeakMap<
    readonly GuardedSite[],
    Map<string, GuardedSite>
>();

/** `sites` by id. */
function readSitesById(sites: readonly GuardedSite[]) {
    let held = sitesById.get(sites);
    if (!held) {
        held = new Map(sites.map((site) => [site.id, site]));
        sitesById.set(sites, held);
    }
    return held;
}

const chasers = createQuery(LandmarkGuardTrait, DeepShadeTrait);

/** Which chases `readChasingSites` counts. */
export interface ChasingSitesOptions {
    /** A watch's guards alone, leaving a guardian's chase out. */
    watchOnly?: boolean;
}

/** The sites one of whose guards or guardian chases a player; with
 *  `watchOnly`, one of whose watch's guards does, the guardian's chase
 *  being its own fight's (`guardian.ts`). */
export function readChasingSites(
    world: World,
    { watchOnly = false }: ChasingSitesOptions = {},
): Set<string> {
    const chasing = new Set<string>();
    readEach(world, chasers, ([guard, shade]) => {
        if (watchOnly && guard.slot < 0) return;
        if (shade.state === DeepShadeState.Chasing) chasing.add(guard.site);
    });
    return chasing;
}

/** A knockout a guard dealt: its site while that fight goes on, null
 *  once it ended, and the downed player. */
interface GuardKnockout {
    site: string | null;
    player: Entity;
}

/** By world, each knockout a guard dealt, by player id, until that
 *  player's revive reads it, another knockout replaces it, or the player
 *  no longer lies downed. The room's alone. */
const struckByWorld = new WeakMap<World, Map<string, GuardKnockout>>();

/** `world`'s guard knockouts by player id. */
function readStruckBy(world: World) {
    let held = struckByWorld.get(world);
    if (!held) {
        held = new Map();
        struckByWorld.set(world, held);
    }
    return held;
}

/** The site whose guard knocked the player `player` out, null once that
 *  fight ended, while the room holds that knockout for a revive. */
export function findKnockoutSite(world: World, player: string) {
    return readStruckBy(world).get(player)?.site;
}

/** Ends the site `site`'s claim on each knockout its guards dealt, once
 *  its fight is over, cleared or dropped, so a revive of one counts in no
 *  fight: not its guards' next, nor another site's. A player's next
 *  knockout replaces the player's own. */
function endKnockouts(world: World, site: string) {
    for (const struck of readStruckBy(world).values())
        if (struck.site === site) struck.site = null;
}

/** Forgets each knockout whose player no longer lies downed: given up,
 *  respawned or gone from the room. A revive reads its own before this. */
function forgetEndedKnockouts(world: World) {
    const struckBy = readStruckBy(world);
    for (const [id, { player }] of struckBy)
        if (!findCharacter(world, player)?.has(DownedTrait))
            struckBy.delete(id);
}

/** A fight a revive counts in: its site's watch and the site. */
interface ReviveFight {
    watch: Entity;
    site: string;
}

/** What `findNearestFight` reads. */
interface NearestFightOptions {
    /** The guarded sites by id. */
    byId: ReadonlyMap<string, GuardedSite>;
    /** The sites a guard of whose watch chases a player. */
    chasing: ReadonlySet<string>;
    /** Where the revive stands. */
    at: { x: number; z: number };
}

/** The nearest fight under way within `reviveCountReach` of `at`, a hit
 *  landed or a guard of its watch chasing, for a revive no guard's
 *  knockout names. */
function findNearestFight(
    world: World,
    { byId, chasing, at }: NearestFightOptions,
): ReviveFight | null {
    const fights: (ReviveFight & { metres: number })[] = [];
    readEach(world, watches, ([held], watch) => {
        const site = byId.get(held.site);
        if (!site || held.clearedAtSeconds >= 0) return;
        if (!isFightJoined(held.fight) && !chasing.has(site.id)) return;
        const metres = measureLength(
            at.x - site.middle.x,
            at.z - site.middle.z,
        );
        if (metres <= reviveCountReach)
            fights.push({ watch, site: site.id, metres });
    });
    fights.sort((a, b) => a.metres - b.metres);
    return fights[0] ?? null;
}

/** Notes this step's hits, kills and revives in each fight they belong
 *  to, keeps each fallen guard's time, and clears a site whose last guard
 *  fell: its credited list bound and its chest stood. */
function noteFights(step: AuthoritativeStep, sites: readonly GuardedSite[]) {
    const byId = readSitesById(sites);
    const now = readUnixSeconds(step);
    for (const { entity, record } of readEvents(step, DamagedEvent)) {
        const guard = entity?.get(LandmarkGuardTrait);
        const player = record.instigatorPlayer;
        //  A guardian's fight is its own module's (`guardian.ts`).
        if (!guard || guard.slot < 0 || !player) continue;
        const watch = findLandmarkWatch(step.world, guard.site);
        if (!watch) continue;
        const held = readWatch(watch, guard.site);
        writeWatch(step, watch, {
            ...held,
            fight: noteGuardHit(held.fight, {
                player: readPlayerId(player),
                healthTaken: record.healthTaken,
            }),
        });
    }
    //  Each player's knockout, by the site whose guard dealt it or none,
    //  for the revive that follows. ponytail: a thrower's brand that lands
    //  after its caster died downs with no source, so its revive goes to
    //  the nearest fight within 60 m, which may be another site's, or to
    //  none past it. A fight id carried from a cast's launch to its hit
    //  would lift it.
    for (const { entity, record } of readEvents(step, DiedEvent)) {
        const downed = entity && findCharacterPlayer(step.world, entity);
        if (!downed) continue;
        const striker = record.source?.get(LandmarkGuardTrait);
        const struckBy = readStruckBy(step.world);
        //  A guardian's knockout is its own fight's (`guardian.ts`), so its
        //  revive counts in no watch's.
        if (striker)
            struckBy.set(readPlayerId(downed), {
                site: striker.slot >= 0 ? striker.site : null,
                player: downed,
            });
        else struckBy.delete(readPlayerId(downed));
    }
    //  Revives before the deaths, so a revive in the step of the last
    //  guard's fall counts toward the clear it binds. A revive belongs to
    //  the fight whose guard knocked the revived player out, wherever that
    //  was. One after a knockout no guard dealt belongs to the nearest
    //  fight under way within reach.
    const revives = readEvents(step, RevivedEvent);
    const chasing =
        revives.length > 0
            ? readChasingSites(step.world, { watchOnly: true })
            : null;
    for (const { entity, record } of revives) {
        const struckBy = readStruckBy(step.world);
        const downed = struckBy.get(record.revived);
        struckBy.delete(record.revived);
        const at = entity?.get(TransformTrait)?.position;
        const found = downed
            ? downed.site === null
                ? null
                : {
                      watch: findLandmarkWatch(step.world, downed.site),
                      site: downed.site,
                  }
            : at && chasing
              ? findNearestFight(step.world, { byId, chasing, at })
              : null;
        if (!found?.watch) continue;
        const held = readWatch(found.watch, found.site);
        writeWatch(step, found.watch, {
            ...held,
            fight: noteRevive(held.fight, record.reviver),
        });
    }
    forgetEndedKnockouts(step.world);
    for (const { entity, record } of readEvents(step, DiedEvent)) {
        const guard = entity?.get(LandmarkGuardTrait);
        if (!entity || !guard || guard.slot < 0) continue;
        const den = entity.get(DeepShadeTrait)?.den;
        if (den?.isAlive()) destroy(step, den);
        const watch = findLandmarkWatch(step.world, guard.site);
        const site = byId.get(guard.site);
        if (!watch || !site) continue;
        const watchRecord = readWatch(watch, site.id);
        if (site.kind === SiteKind.PvpCache) {
            if (watchRecord.cacheWindowIndex !== readCacheWindowIndex(now))
                continue;
            const cache = findLandmarkRecord(step.world, site.id);
            const record = cache?.get(LandmarkTrait);
            if (!cache || !record) continue;
            const next = withFallenAt(watchRecord, guard.slot, now);
            setTrait(step, cache, LandmarkTrait, {
                ...record,
                cacheGuardFalls: next.fallenAtSeconds,
            });
            if (isEverySlotFallen(site, next)) {
                endKnockouts(step.world, site.id);
                writeWatch(step, watch, { ...next, fight: createSiteFight() });
            } else writeWatch(step, watch, next);
            continue;
        }
        let held = withFallenAt(watchRecord, guard.slot, now);
        if (record.instigatorPlayer)
            held = {
                ...held,
                fight: noteGuardKill(
                    held.fight,
                    readPlayerId(record.instigatorPlayer),
                ),
            };
        if (held.clearedAtSeconds < 0 && isEverySlotFallen(site, held))
            held = clearSite(step, site, held, now);
        writeWatch(step, watch, held);
    }
}

/** `record` cleared at `now`: its credited list bound and, at a camp or a
 *  working, its chest stood with it; its fight emptied. */
function clearSite(
    step: AuthoritativeStep,
    site: GuardedSite,
    record: WatchRecord,
    now: number,
): WatchRecord {
    const credited = listCredited(record.fight);
    //  A clear no player earned stands no chest nobody can open.
    if (isCampChestSite(site) && credited.length > 0)
        standCampChest(step, site, credited);
    endKnockouts(step.world, site.id);
    return {
        ...record,
        fight: createSiteFight(),
        clearedAtSeconds: now,
        emptiedAtSeconds: isReachHeld(site) ? -1 : now,
        announcedReturnAtSeconds: -1,
    };
}

/** Whether a player `gatherFeet` read stands within `site`'s wake reach:
 *  a player just outside the yard holds its return to the 5 minutes, so
 *  no one farms a camp from beside it. */
function isReachHeld(site: GuardedSite) {
    return measureNearestFoot(site.middle.x, site.middle.z) <= guardWakeReach;
}

/** Sounds `site`'s bark to each player within `guardSleepReach` of it,
 *  naming `returnAtSeconds`, and answers whether any player heard it. */
function bark(
    step: AuthoritativeStep,
    site: GuardedSite,
    returnAtSeconds: number,
): boolean {
    const world = step.world;
    const near = readPlayers(world).filter((player) => {
        const at = findCharacter(world, player)?.get(TransformTrait)?.position;
        return (
            !!at &&
            measureLength(at.x - site.middle.x, at.z - site.middle.z) <=
                guardSleepReach
        );
    });
    if (near.length === 0) return false;
    emitEvent(
        step,
        GuardsStirredEvent,
        {
            site: site.id,
            x: site.middle.x,
            z: site.middle.z,
            returnAtSeconds,
        },
        { to: near },
    );
    return true;
}

/** Keeps a cleared site's yard and its bark, and answers whether its
 *  guards' return is due at `now`, with the nearest player `nearest`
 *  metres off. The bark sounds on a pass a player wakes the site, naming
 *  a return at least `guardBarkSeconds` ahead, so a late pass or a site
 *  nobody nears still warns before its guards stand. The warning holds,
 *  and the return falls due, while a player is within the bark's reach,
 *  so a step across the wake reach and back barks no second time. */
function tendClear(
    step: AuthoritativeStep,
    site: GuardedSite,
    watch: Entity,
    now: number,
    nearest: number,
): boolean {
    const isWoken = nearest <= guardWakeReach;
    const isAwake = nearest <= guardSleepReach;
    const held = readWatch(watch, site.id);
    //  A return the empty reach brought due holds as a player comes back
    //  into the reach, so its guards stand for them after the bark. One
    //  not yet due starts over, so the 90 s count only a whole absence.
    const isEmptyReturnDue =
        held.emptiedAtSeconds >= 0 && now >= readGuardReturnAt(held);
    const emptiedAtSeconds =
        isWoken && !isEmptyReturnDue
            ? -1
            : held.emptiedAtSeconds >= 0
              ? held.emptiedAtSeconds
              : now;
    let next = { ...held, emptiedAtSeconds };
    const returnAt = readWatchReturnAt(next);
    if (
        isWoken &&
        next.announcedReturnAtSeconds < 0 &&
        now >= returnAt - guardBarkSeconds
    ) {
        const announced = Math.max(returnAt, now + guardBarkSeconds);
        if (bark(step, site, announced))
            next = { ...next, announcedReturnAtSeconds: announced };
    }
    //  Warned, then left asleep before its guards stood: the next comer
    //  hears its own bark.
    if (!isAwake) next = { ...next, announcedReturnAtSeconds: -1 };
    const isDue =
        next.announcedReturnAtSeconds >= 0 &&
        now >= next.announcedReturnAtSeconds;
    //  Only a due return waits for the room's bound.
    if (!isDue) next = { ...next, isHeldByBound: false, isHeldBySpace: false };
    if (
        next.emptiedAtSeconds !== held.emptiedAtSeconds ||
        next.announcedReturnAtSeconds !== held.announcedReturnAtSeconds ||
        next.isHeldByBound !== held.isHeldByBound ||
        next.isHeldBySpace !== held.isHeldBySpace
    )
        writeWatch(step, watch, next);
    return isDue;
}

/** Ends `site`'s clear: its chest gone, and every slot free to stand. */
function endClear(step: AuthoritativeStep, site: GuardedSite, watch: Entity) {
    if (isCampChestSite(site)) removeCampChest(step, site.id);
    writeWatch(step, watch, createWatchRecord(site.id));
}

/** The cache's guards arm on the wall clock and keep their falls in its record. */
function tendCachePack(
    step: AuthoritativeStep,
    site: PvpCacheSite,
    existingWatch: Entity | undefined,
    now: number,
) {
    const world = step.world;
    const surface = world.queryFirst(grounds)?.get(GroundTrait)?.surface;
    if (
        surface?.kind === GroundKind.Heightfield &&
        !isSiteOnMap(site, surface.size / 2)
    )
        return;
    const cache = findLandmarkRecord(world, site.id);
    const record = cache?.get(LandmarkTrait);
    if (!record) return;

    const watch =
        existingWatch ??
        spawn(step, {
            traits: [LandmarkWatchTrait(createWatchRecord(site.id))],
        });
    const windowIndex = readCacheWindowIndex(now);
    const key = `guards:${site.id}`;
    const previous = readWatch(watch, site.id);
    let held = previous;
    const stood = guardsBySite.get(site.id);
    if (held.cacheWindowIndex !== windowIndex) {
        for (const guard of stood?.values() ?? []) {
            const den = guard.get(DeepShadeTrait)?.den;
            if (den?.isAlive()) destroy(step, den);
            destroy(step, guard);
        }
        stood?.clear();
        dropSiteAsk(world, key);
        held = {
            ...createWatchRecord(site.id),
            cacheWindowIndex: windowIndex,
            fallenAtSeconds: readCacheGuardFalls(record.cacheGuardFalls, now),
        };
    }
    const takenAt = record.openings.at(-1)?.atSeconds ?? -1;
    const missing = isCacheTaken(takenAt, now)
        ? []
        : listGuardSlots(site).filter(
              ({ slot }) => !stood?.has(slot) && readFallenAt(held, slot) < 0,
          );
    if (missing.length === 0) dropSiteAsk(world, key);
    const isHeldByBound =
        missing.length > 0 &&
        !askSiteRoom(world, key, {
            bodies: missing.length,
            free: readRemainingDeepCapacity(world),
            nowSeconds: now,
        });
    if (!isHeldByBound)
        for (const slot of missing) {
            const guard = standGuard(step, site, slot, readPost(site, slot));
            const health = guard.get(HealthTrait)?.maximum ?? 0;
            held = { ...held, fight: addStandingGuard(held.fight, health) };
        }
    if (held !== previous || held.isHeldByBound !== isHeldByBound)
        writeWatch(step, watch, { ...held, isHeldByBound });
}

/** One pass over each landmark's watch: each fight's hits, kills and
 *  revives noted and each clear bound, every step; then, each pass, each
 *  guard stood while a player nears its landmark and its slot is free,
 *  each patrol walked, each cleared site's guards stood again at their
 *  return with the bark before, and each guard gone once no player is
 *  near and none chases, a fight left unfinished dropped with them. */
export function tendGuards(
    step: AuthoritativeStep,
    sites: readonly GuardedSite[],
) {
    noteFights(step, sites);
    if (!isEvery(step, guardPassSeconds)) return;
    const now = readUnixSeconds(step);
    gatherFeet(step.world);
    gatherGuards(step.world);
    const world = step.world;
    const seconds = guardPassSeconds;
    const watchesBySite = indexLandmarkWatches(world);
    for (const site of sites) {
        if (site.kind === SiteKind.PvpCache) {
            tendCachePack(step, site, watchesBySite.get(site.id), now);
            continue;
        }
        const nearest = measureNearestFoot(site.middle.x, site.middle.z);
        const key = `guards:${site.id}`;
        //  An ask already waiting keeps to the sleep reach, as a standing
        //  patrol does, so a step back keeps its place in the queue, and so
        //  does a fort whose guardian keeps it (`holdSiteReach`).
        const isWoken =
            nearest <=
            (isSiteAskWaiting(world, key) || isSiteReachHeld(world, site.id)
                ? guardSleepReach
                : guardWakeReach);
        const watch =
            watchesBySite.get(site.id) ??
            (isWoken
                ? spawn(step, {
                      traits: [LandmarkWatchTrait(createWatchRecord(site.id))],
                  })
                : null);
        if (!watch) continue;
        const isReturn = readWatch(watch, site.id).clearedAtSeconds >= 0;
        if (isReturn && !tendClear(step, site, watch, now, nearest)) {
            dropSiteAsk(world, key);
            continue;
        }
        const slots = listGuardSlots(site);
        const stood = guardsBySite.get(site.id);
        const fresh = readWatch(watch, site.id);
        const missing = isReturn
            ? slots
            : isWoken
              ? slots.filter(
                    ({ slot }) =>
                        !stood?.has(slot) && readFallenAt(fresh, slot) < 0,
                )
              : [];
        const needsSpaceCheck =
            site.kind === SiteKind.WatchFort && missing.length > 0;
        const planned = needsSpaceCheck
            ? findStandPoints(site, stood, missing, isReturn)
            : null;
        const isHeldBySpace = needsSpaceCheck && planned === null;
        let isHeldByBound = false;
        // Only a group with standing positions needs bodies. Its guardian
        // waits on the position flag without reserving room at other sites.
        if (missing.length > 0 && !isHeldBySpace)
            isHeldByBound = !askSiteRoom(world, key, {
                bodies: missing.length,
                free: readRemainingDeepCapacity(world),
                nowSeconds: now,
            });
        else dropSiteAsk(world, key);
        if (
            isHeldByBound !== fresh.isHeldByBound ||
            isHeldBySpace !== fresh.isHeldBySpace
        )
            writeWatch(step, watch, { ...fresh, isHeldByBound, isHeldBySpace });
        if (isReturn) {
            if (isHeldByBound || isHeldBySpace) continue;
            endClear(step, site, watch);
        }
        const points =
            isHeldByBound || missing.length === 0
                ? null
                : needsSpaceCheck
                  ? planned
                  : findStandPoints(site, stood, missing, isReturn);
        let standing = 0;
        for (const slot of slots) {
            const guard = stood?.get(slot.slot);
            if (guard?.isAlive()) {
                const state = guard.get(DeepShadeTrait)?.state;
                if (
                    nearest > guardSleepReach &&
                    state !== DeepShadeState.Chasing
                ) {
                    const den = guard.get(DeepShadeTrait)?.den;
                    if (den?.isAlive()) destroy(step, den);
                    destroy(step, guard);
                    continue;
                }
                standing++;
                if (isPatrolSlot(site, slot))
                    walkPatrol(step, site, guard, seconds);
                continue;
            }
            const at = points?.get(slot.slot);
            if (!at) continue;
            const held = readWatch(watch, site.id);
            const guardNow = standGuard(step, site, slot, at);
            const health = guardNow.get(HealthTrait)?.maximum ?? 0;
            writeWatch(step, watch, {
                ...held,
                fight: addStandingGuard(held.fight, health),
            });
            standing++;
        }
        //  Nobody near and no guard up: a fight left unfinished is dropped,
        //  so its fallen guards stand with the rest next time.
        if (standing === 0 && nearest > guardSleepReach) {
            const held = readWatch(watch, site.id);
            if (
                held.clearedAtSeconds < 0 &&
                (held.fallenAtSeconds.some((each) => each >= 0) ||
                    held.fight.guardsHealth > 0)
            ) {
                writeWatch(step, watch, createWatchRecord(site.id));
                endKnockouts(step.world, site.id);
            }
        }
    }
    moveDens(step);
}

/** Metres a camp's outer guard gives up at from its post: where its
 *  patrol's loop and leash end, so its chase stays in the camp's ring. */
function readOuterLeash(site: GuardedSite) {
    if (!("outer" in site)) return patrolLeash;
    const post = measureLength(site.outer.right, site.outer.ahead);
    return site.patrol.radius + patrolLeash - post;
}

/** Metres per second a guard walks its loop or returns to its post. */
function readPatrolSpeed(site: GuardedSite) {
    const speed =
        site.kind === SiteKind.SulfurWorking ? 1.2 : site.patrol.walkSpeed;
    return speed * creatureWalkShare;
}
