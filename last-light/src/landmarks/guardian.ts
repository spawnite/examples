import { AbilitiesTrait } from "@spawnite/engine/abilities";
import {
    cosine,
    sine,
    addTrait,
    createQuery,
    DamagedEvent,
    defineEvent,
    defineSave,
    defineTrait,
    destroy,
    DiedEvent,
    DownedTrait,
    emitEvent,
    EventScope,
    findCharacter,
    findCharacterPlayer,
    HealthTrait,
    isEvery,
    measureLength,
    readEach,
    readEvents,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    Reach,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    DeepChaseStalledEvent,
    DeepShadeState,
    DeepShadeTrait,
    provokeDeepShade,
    readRemainingDeepCapacity,
    spawnDeepShade,
} from "../deep/population";
import { guardCell, LandmarkGuardTrait } from "../deep/traits";
import { RevivedEvent } from "../deep/knockout";
import {
    createSiteFight,
    listCredited,
    noteGuardHit,
    noteGuardKill,
    noteRevive,
} from "./credit";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { grantSpark } from "../lantern/levels";
import { readGroundHeight } from "../night/ground";
import { ShadeKind } from "../night/shades";
import { readGroupKey } from "../group/group";
import {
    gatherFeet,
    guardPassSeconds,
    guardSleepReach,
    guardWakeReach,
    isFortWatchWaitingForSpace,
    measureNearestFoot,
} from "./guards";
import {
    countFighters,
    createGuardianRecord,
    fightSeconds,
    guardianTellSeconds,
    judgeGuardianClear,
    noteFightTouch,
    readGuardianHealth,
    readGuardianReturnSeconds,
    resizeGuardianHealth,
    type ClearGroup,
    type GuardianBand,
    type GuardianFight,
    type GuardianRecord,
} from "./guardianRule";
import { heartSlamBlow } from "../night/claw";
import { placeInYard, SiteKind, type GuardianSite } from "./sites";
import { findCampChest, removeCampChest, standCampChest } from "./chest";
import {
    askSiteRoom,
    dropSiteAsk,
    holdSiteReach,
    isSiteAskWaiting,
} from "./siteRoom";

//  A watch fort's or the heart's guardian in the room: the heavy's body and rules at a
//  boss's scale, its blow the slam, which the Deep's hunt notices, chases
//  and gives up for as it does a site's guards. This module stands it at
//  its fort while a player is near, keeps who is in its fight and resizes
//  its health as the count rises, pays its clear, and stands it again
//  10 or 30 minutes after its fall, whoever stands near, with a 10 s
//  tell. Its rules are `guardianRule.ts`.

/** The slot a guardian's `LandmarkGuardTrait` names: none of its guards',
 *  whose slots count up from 0. */
export const guardianSlot = -1;

/** Metres from its post a guardian gives up at: its gunshot notice and
 *  its slam's ring past it, so every player it notices can be reached.
 *  On giving up it stands at full health for one player, its fight
 *  empty, as a raid boss evades (est.). */
export const guardianLeash = 45;

/** On a guardian: its fort, its band, and its fight, the room's alone. */
export const GuardianTrait = defineTrait(
    "guardian",
    () => ({
        site: "",
        band: 1 as GuardianBand,
        fight: { touches: [], fighters: 0 } as GuardianFight,
        /** Who earns its clear, by the camp's rule (`credit.ts`). */
        credit: createSiteFight(),
    }),
    { reach: Reach.Authority },
);

/** On a fort's guardian record, an entity of its own with no place: what
 *  a restart keeps, the room's alone. */
export const GuardianRecordTrait = defineTrait(
    "guardianRecord",
    (): GuardianRecord => createGuardianRecord(""),
    { reach: Reach.Authority, types: { fellAtSeconds: "float64" } },
);

/** The guardian's last fall if it still owes a return, or -1. */
export function readGuardianPendingFall(holder: Entity | null) {
    const record = holder?.get(GuardianRecordTrait);
    return record?.hasReturned ? -1 : (record?.fellAtSeconds ?? -1);
}

/** Each fort's guardian record in the world's, so a restart keeps its
 *  fall and each group's first clear. The game lists it on `defineGame`'s
 *  `worldSaves`, under `guardians`. */
export const guardianSave = defineSave({
    scopes: ["world"],
    each: GuardianRecordTrait,
    version: 2,
    migrations: {
        //  Version 1 kept each later clear's gather minutes within its
        //  player's day, a cap the fort's chest on every clear replaced.
        2: ({ laterPays: _laterPays, ...fields }: { laterPays: unknown }) =>
            fields,
    },
});

/** On a fort's guardian record, the room's alone and never saved: the
 *  return its tell ran for, so it runs once. */
export const GuardianToldTrait = defineTrait(
    "guardianTold",
    { returnAtSeconds: -1 },
    { reach: Reach.Authority },
);

/** A guardian's 10 s tell before its return, at its fort's middle, which
 *  each page within reach shows. */
export const GuardianStirredEvent = defineEvent(
    "guardianStirred",
    { site: "", x: 0, z: 0, returnAtSeconds: 0 },
    { scope: EventScope.Global },
);

/** A guardian's clear, to each crediting player: its fort, and whether
 *  the group earned a spark. Its chest stands for the player's share. */
export const GuardianClearedEvent = defineEvent("guardianCleared", {
    site: "",
    spark: "",
});

const guardians = createQuery(GuardianTrait, HealthTrait);
/** Whether `site`'s guardian waits on the room's bound: its fort's
 *  return is due or a player woke it, and the queue has no body for it
 *  yet: "Patrol returning". */
export function isGuardianHeldByBound(world: World, site: string) {
    return isSiteAskWaiting(world, `guardian:${site}`);
}

/** A knockout a guardian dealt: the player, and the guardian while the
 *  fight it was dealt in stands, null once that fight gave up. */
interface GuardianKnockout {
    player: PlayerEntity;
    guardian: Entity | null;
}

/** By world, each knocked-out player's id and the guardian fight that
 *  knocked the player out, for the revive that follows. */
const downedBy = new WeakMap<World, Map<string, GuardianKnockout>>();

/** The knockouts of `world` by player id. */
function readDownedBy(world: World) {
    let held = downedBy.get(world);
    if (!held) downedBy.set(world, (held = new Map()));
    return held;
}
const records = createQuery(GuardianRecordTrait);

/** The standing guardian of `site`, or null. */
export function findGuardian(world: World, site: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, guardians, ([guardian, health], entity) => {
        if (guardian.site === site && health.current > 0) found = entity;
    });
    return found;
}

/** The guardian record of `site`, or null. */
export function findGuardianRecord(world: World, site: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, records, ([record], entity) => {
        if (record.site === site) found = entity;
    });
    return found;
}

/** Metres a guardian stands clear of every player's feet. */
const guardianStandClear = 3;

/** Where `site`'s guardian stands: its post, or where a player stands on
 *  it, the first point 4 m round the post clear of every player, else the
 *  one farthest from them, so it never stands on a player and no player
 *  holds it down. Reads the feet `gatherFeet` took. */
function findGuardianStand(site: GuardianSite) {
    const post = placeInYard(site, site.guardian);
    let farthest = { at: post, metres: measureNearestFoot(post.x, post.z) };
    if (farthest.metres >= guardianStandClear) return post;
    for (let turn = 0; turn < 8; turn++) {
        const angle = (turn * Math.PI) / 4;
        const at = {
            x: post.x + 4 * cosine(angle),
            z: post.z + 4 * sine(angle),
        };
        const metres = measureNearestFoot(at.x, at.z);
        if (metres >= guardianStandClear) return at;
        if (metres > farthest.metres) farthest = { at, metres };
    }
    return farthest.at;
}

/** The kind `site`'s guardian stands as: the warden at the heart, the
 *  Pine's boss's body, and a guardian at a watch fort. */
export const readGuardianKind = (site: GuardianSite) =>
    site.kind === SiteKind.Heart ? ShadeKind.Warden : ShadeKind.Guardian;

/** Stands `site`'s guardian at its post, at its band's health for one
 *  player, its fight empty: at the heart, the warden with the heart's
 *  slam for its blow. */
export function standGuardian(step: AuthoritativeStep, site: GuardianSite) {
    const post = findGuardianStand(site);
    const band: GuardianBand = site.band;
    const guardian = spawnDeepShade(step, {
        kind: readGuardianKind(site),
        band: site.band,
        cell: guardCell,
        at: {
            x: post.x,
            y: readGroundHeight(step.world, post.x, post.z),
            z: post.z,
        },
    });
    if (site.kind === SiteKind.Heart)
        setTrait(step, guardian, AbilitiesTrait, {
            grants: [{ ability: heartSlamBlow.name, source: "shade" }],
        });
    const health = readGuardianHealth(band, 1);
    setTrait(step, guardian, HealthTrait, {
        current: health,
        maximum: health,
    });
    addTrait(step, guardian, LandmarkGuardTrait, {
        site: site.id,
        slot: guardianSlot,
        leash: guardianLeash,
        noticeHoldSeconds: 0.4,
        noticeLimit: 0,
        walkSpeed: 0,
        phase: 0,
        seenAtSeconds: -1,
    });
    addTrait(step, guardian, GuardianTrait, {
        site: site.id,
        band,
        fight: { touches: [], fighters: 0 },
        credit: createSiteFight(),
    });
    return guardian;
}

/** Notes one touch of `guardian` by the player `playerId`, and resizes its
 *  health where the count rose: on a hit on it always, and on its hit on
 *  a player once it has taken damage, since the count is read first when
 *  it first takes damage. */
function touchGuardian(
    step: AuthoritativeStep,
    guardian: Entity,
    playerId: string,
    healthTaken: number | null,
    landedOn: number,
) {
    const isHitOnIt = healthTaken !== null;
    const record = guardian.get(GuardianTrait);
    const health = guardian.get(HealthTrait);
    if (!record || !health) return;
    //  Read before the writes below, since a record reads live.
    const { band, fight: before } = record;
    const credit = isHitOnIt
        ? //  Against the health it had as the step's hits landed, before
          //  any of them resized it.
          noteGuardHit(
              { ...record.credit, guardsHealth: landedOn },
              { player: playerId, healthTaken },
          )
        : record.credit;
    const { current, maximum } = health;
    const now = readUnixSeconds(step);
    let fight = noteFightTouch(before, {
        player: playerId,
        group: readGroupKey(step.world, playerId),
        atSeconds: now,
    });
    if (isHitOnIt || fight.fighters > 0) fight = countFighters(fight, now);
    const counted = before.fighters;
    setTrait(step, guardian, GuardianTrait, {
        site: record.site,
        band,
        fight,
        credit,
    });
    if (fight.fighters <= counted || current <= 0) return;
    setTrait(
        step,
        guardian,
        HealthTrait,
        resizeGuardianHealth(
            { current, maximum },
            readGuardianHealth(band, fight.fighters),
        ),
    );
}

/** Notes each hit on a guardian by a player and each of its hits on a
 *  player's character this step. */
function noteTouches(
    step: AuthoritativeStep,
    stalledGuardians: ReadonlySet<Entity>,
) {
    //  Each guardian's full health as this step's hits landed on it, read
    //  before the first of them adds a fighter and resizes it.
    const landedOn = new Map<Entity, number>();
    const readLandedOn = (guardian: Entity) => {
        let maximum = landedOn.get(guardian);
        if (maximum === undefined) {
            maximum = guardian.get(HealthTrait)?.maximum ?? 0;
            landedOn.set(guardian, maximum);
        }
        return maximum;
    };
    for (const { entity, record } of readEvents(step, DamagedEvent)) {
        //  A hit or a strike that takes no health, such as a tag on a
        //  corpse, touches nobody: no fighter, no resize, no hunt.
        if (!entity || record.healthTaken <= 0) continue;
        if (entity.has(GuardianTrait)) {
            const player = record.instigatorPlayer;
            if (!player) continue;
            touchGuardian(
                step,
                entity,
                readPlayerId(player),
                record.healthTaken,
                readLandedOn(entity),
            );
            if (!stalledGuardians.has(entity)) {
                const character = findCharacter(step.world, player);
                if (character) provokeDeepShade(step, entity, character);
            }
            continue;
        }
        const source = record.source;
        if (!source?.isAlive() || !source.has(GuardianTrait)) continue;
        const player = findCharacterPlayer(step.world, entity);
        if (player)
            touchGuardian(
                step,
                source,
                readPlayerId(player),
                null,
                readLandedOn(source),
            );
    }
    //  Each knockout, by the guardian that dealt it or none, then each
    //  revive in the fight of that guardian alone, toward the reviver's
    //  credit where the reviver also hit it, as a camp's revive belongs to
    //  the fight whose guard knocked the player out.
    const downed = readDownedBy(step.world);
    for (const { entity, record } of readEvents(step, DiedEvent)) {
        const player = entity && findCharacterPlayer(step.world, entity);
        if (!player) continue;
        if (record.source?.has(GuardianTrait))
            downed.set(readPlayerId(player), {
                player,
                guardian: record.source,
            });
        else downed.delete(readPlayerId(player));
    }
    for (const { record } of readEvents(step, RevivedEvent)) {
        const entity = downed.get(record.revived)?.guardian;
        downed.delete(record.revived);
        const guardian = entity?.isAlive() && entity.get(GuardianTrait);
        if (!entity || !guardian) continue;
        setTrait(step, entity, GuardianTrait, {
            ...guardian,
            credit: noteRevive(guardian.credit, record.reviver),
        });
    }
    //  A knockout whose player no longer lies downed, given up, respawned
    //  or gone from the room, is forgotten.
    for (const [id, { player }] of downed)
        if (!findCharacter(step.world, player)?.has(DownedTrait))
            downed.delete(id);
}

/** What a crediting group holds, for the clear's rule. */
function readClearGroup(world: World, playerId: string): ClearGroup | null {
    const group = findPlayerGroup(world, playerId)?.get(GroupTrait);
    if (!group) return null;
    return {
        group: readGroupKey(world, playerId),
        level: group.level,
        sparks: group.sparks,
    };
}

/** Pays each guardian that fell this step: its clear judged against its
 *  fort's record, each spark granted to its group, the record written, and
 *  its fort's chest stood with a share for each crediting player. */
function payFalls(step: AuthoritativeStep, sites: readonly GuardianSite[]) {
    for (const { entity, record: death } of readEvents(step, DiedEvent)) {
        const guardian = entity?.get(GuardianTrait);
        if (!entity || !guardian) continue;
        const site = sites.find((each) => each.id === guardian.site);
        if (!site) continue;
        const world = step.world;
        const now = readUnixSeconds(step);
        //  Every player whose touch earns the clear, keyed by the group it
        //  holds at the fall, so a switch of group within the window
        //  credits the group it joined and one who left still earns its
        //  group's clear. Its word reaches the players in the room alone.
        const present = new Map<string, PlayerEntity>();
        for (const player of readPlayers(world))
            present.set(readPlayerId(player), player);
        const killer = death.instigatorPlayer;
        const fight = killer
            ? noteGuardKill(guardian.credit, readPlayerId(killer))
            : guardian.credit;
        const credits = listCredited(fight).map((player) => ({
            player,
            group: readGroupKey(world, player),
        }));
        const groups: ClearGroup[] = [];
        for (const { player } of credits) {
            const held = readClearGroup(world, player);
            if (held && !groups.some((each) => each.group === held.group))
                groups.push(held);
        }
        const holder =
            findGuardianRecord(world, site.id) ??
            spawn(step, {
                traits: [GuardianRecordTrait(createGuardianRecord(site.id))],
            });
        const record =
            holder.get(GuardianRecordTrait) ?? createGuardianRecord(site.id);
        const judged = judgeGuardianClear(record, {
            nowSeconds: now,
            band: guardian.band,
            credits,
            groups,
        });
        setTrait(step, holder, GuardianRecordTrait, judged.record);
        for (const { group, spark } of judged.sparks) {
            const member = credits.find((each) => each.group === group);
            const held = member && findPlayerGroup(world, member.player);
            if (held) grantSpark(step, held, spark);
        }
        //  A fall no player earned stands no chest nobody can open.
        if (credits.length > 0)
            standCampChest(
                step,
                site,
                credits.map(({ player }) => player),
            );
        for (const { player: playerId, group } of credits) {
            const player = present.get(playerId);
            const character = player && findCharacter(world, player);
            if (!player || !character) continue;
            emitEvent(
                step,
                GuardianClearedEvent,
                {
                    site: site.id,
                    spark:
                        judged.sparks.find((each) => each.group === group)
                            ?.spark ?? "",
                },
                { entity: character, to: player },
            );
        }
        const den = entity.get(DeepShadeTrait)?.den;
        if (den?.isAlive()) destroy(step, den);
    }
}

/** Whether `guardian` has left its fight: it gives up its chase, or it
 *  chases nobody and nobody touched it in the last 30 s. */
function isOutOfFight(
    guardian: Entity,
    state: DeepShadeState | undefined,
    now: number,
) {
    if (state === DeepShadeState.Returning) return true;
    if (state === DeepShadeState.Chasing) return false;
    const touches = guardian.get(GuardianTrait)?.fight.touches ?? [];
    let last = -Infinity;
    for (const touch of touches) last = Math.max(last, touch.atSeconds);
    return touches.length > 0 && now - last > fightSeconds;
}

/** Stands `guardian`, giving up, at full health for one player with its
 *  fight empty, so a pull, a chip and a leash never wears it down. */
function evadeGuardian(step: AuthoritativeStep, guardian: Entity) {
    const record = guardian.get(GuardianTrait);
    const health = guardian.get(HealthTrait);
    if (!record || !health || health.current <= 0) return;
    const full = readGuardianHealth(record.band, 1);
    if (
        record.fight.touches.length === 0 &&
        health.current === full &&
        health.maximum === full
    )
        return;
    const { site, band } = record;
    //  Its knockouts end with the fight they were dealt in, so a revive
    //  counts in no later attempt.
    for (const knockout of readDownedBy(step.world).values())
        if (knockout.guardian === guardian) knockout.guardian = null;
    setTrait(step, guardian, GuardianTrait, {
        site,
        band,
        fight: { touches: [], fighters: 0 },
        credit: createSiteFight(),
    });
    setTrait(step, guardian, HealthTrait, { current: full, maximum: full });
}

/** Runs `site`'s tell once, `guardianTellSeconds` before its return. */
function tellReturn(
    step: AuthoritativeStep,
    site: GuardianSite,
    holder: Entity,
    returnAtSeconds: number,
) {
    if (holder.get(GuardianToldTrait)?.returnAtSeconds === returnAtSeconds)
        return;
    if (holder.has(GuardianToldTrait))
        setTrait(step, holder, GuardianToldTrait, { returnAtSeconds });
    else addTrait(step, holder, GuardianToldTrait, { returnAtSeconds });
    const world = step.world;
    const near = readPlayers(world).filter((player) => {
        const at = findCharacter(world, player)?.get(TransformTrait)?.position;
        return (
            !!at &&
            measureLength(at.x - site.middle.x, at.z - site.middle.z) <=
                guardSleepReach
        );
    });
    emitEvent(
        step,
        GuardianStirredEvent,
        {
            site: site.id,
            x: site.middle.x,
            z: site.middle.z,
            returnAtSeconds,
        },
        { to: near },
    );
}

/** Whether the fall `site`'s chest stands for is over: its guardian is due
 *  back, by the saved fall and today's return rule, and stands again, or no
 *  fall is held. A due guardian that waits on the room's bound, or for a
 *  player to near its fort, leaves its chest open. */
export function isGuardianFallOver(world: World, site: GuardianSite) {
    const holder = findGuardianRecord(world, site.id);
    const fellAt =
        site.kind === SiteKind.WatchFort
            ? readGuardianPendingFall(holder)
            : (holder?.get(GuardianRecordTrait)?.fellAtSeconds ?? -1);
    return (
        fellAt < 0 ||
        (readUnixSeconds(world) >=
            fellAt + readGuardianReturnSeconds(site.band) &&
            findGuardian(world, site.id) !== null)
    );
}

const stalledGuardians = new Set<Entity>();

/** One step over each fort's guardian: each touch noted, each fall paid;
 *  then, each pass, each guardian stood while a player nears its fort and
 *  its return is due, its tell run 10 s before, and each gone once no
 *  player is near and it chases nobody. */
export function tendGuardians(
    step: AuthoritativeStep,
    sites: readonly GuardianSite[],
) {
    stalledGuardians.clear();
    for (const { entity } of readEvents(step, DeepChaseStalledEvent))
        if (entity?.has(GuardianTrait)) stalledGuardians.add(entity);
    // Hits that landed before giving up still count, then the fight resets.
    noteTouches(step, stalledGuardians);
    for (const guardian of stalledGuardians) evadeGuardian(step, guardian);
    payFalls(step, sites);
    if (!isEvery(step, guardPassSeconds)) return;
    const world = step.world;
    //  A chest belongs to one fall, so it goes as its guardian stands again.
    for (const site of sites)
        if (findCampChest(world, site.id) && isGuardianFallOver(world, site))
            removeCampChest(step, site.id);
    const now = readUnixSeconds(step);
    gatherFeet(world);
    for (const site of sites) {
        const nearest = measureNearestFoot(site.middle.x, site.middle.z);
        const guardian = findGuardian(world, site.id);
        if (guardian) {
            holdSiteReach(world, site.id, false);
            const state = guardian.get(DeepShadeTrait)?.state;
            if (isOutOfFight(guardian, state, now))
                evadeGuardian(step, guardian);
            if (nearest > guardSleepReach && state !== DeepShadeState.Chasing) {
                const den = guardian.get(DeepShadeTrait)?.den;
                if (den?.isAlive()) destroy(step, den);
                destroy(step, guardian);
            }
            continue;
        }
        const holder = findGuardianRecord(world, site.id);
        const record = holder?.get(GuardianRecordTrait);
        const fellAt =
            site.kind === SiteKind.WatchFort
                ? readGuardianPendingFall(holder)
                : (record?.fellAtSeconds ?? -1);
        const returnAt =
            fellAt >= 0 ? fellAt + readGuardianReturnSeconds(site.band) : -1;
        //  A return its tell warned of keeps to the tell's own reach, so a
        //  player who heard it and stepped back still meets it.
        const isTold =
            returnAt >= 0 &&
            holder?.get(GuardianToldTrait)?.returnAtSeconds === returnAt;
        //  An ask already waiting keeps to the sleep reach, as its fort's
        //  standing watch does, so a step back never reads it ready.
        const key = `guardian:${site.id}`;
        const isReachHeld = isTold || isSiteAskWaiting(world, key);
        //  Its watch keeps the same reach, so it asks first and stands
        //  beside the guardian. A withdrawn ask keeps it only for a told
        //  return.
        const reach = isReachHeld ? guardSleepReach : guardWakeReach;
        if (nearest > reach) {
            dropSiteAsk(world, key);
            holdSiteReach(world, site.id, isTold);
            continue;
        }
        holdSiteReach(world, site.id, isReachHeld);
        if (holder && returnAt >= 0) {
            if (now < returnAt - guardianTellSeconds) continue;
            if (now < returnAt) {
                tellReturn(step, site, holder, returnAt);
                continue;
            }
        }
        if (
            site.kind === SiteKind.WatchFort &&
            isFortWatchWaitingForSpace(world, site.id)
        ) {
            dropSiteAsk(world, key);
            continue;
        }
        //  One body under the room's bound, in the queue's order.
        const isAllotted = askSiteRoom(world, key, {
            bodies: 1,
            free: readRemainingDeepCapacity(world),
            nowSeconds: now,
        });
        if (!isAllotted) continue;
        standGuardian(step, site);
        //  The heart's chest and return read the fall itself, so the mark
        //  only tells the site's ledger its glow may stand again.
        if (holder && record && fellAt >= 0)
            setTrait(step, holder, GuardianRecordTrait, {
                ...record,
                hasReturned: true,
            });
        if (findCampChest(world, site.id)) removeCampChest(step, site.id);
    }
}
