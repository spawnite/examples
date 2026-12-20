import {
    createQuery,
    defineTrait,
    setTrait,
    spawn,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isRoomScanDue } from "../rules/roomCadences";
import { isFightJoined } from "./credit";
import {
    findGuardian,
    findGuardianRecord,
    GuardianTrait,
    isGuardianHeldByBound,
    readGuardianPendingFall,
} from "./guardian";
import { readGuardianReturnSeconds } from "./guardianRule";
import {
    indexLandmarkWatches,
    LandmarkWatchTrait,
    readChasingSites,
    readWatchReturnAt,
} from "./guards";
import { isGuardianSite, type GuardedSite } from "./sites";

//  Each guarded site's state for the map, so a player never walks to an
//  empty yard: ready, in a fight a second party may join, resetting from
//  its clear to its guards' return, or its patrol returning while the
//  Deep's bound on bodies holds it, and a fort's guardian's return.
//  The room writes it on a change; every page reads it.

/** What a guarded site's yard holds for a player who walks to it. */
export enum SiteState {
    /** Its guards stand, or stand as a player nears, and nobody fights
     *  them. */
    Ready = "ready",
    /** A guard chases a player, or a player's hit landed on its guards
     *  since they stood: a fight to join. */
    Fight = "fight",
    /** Its guards fell, and its chest stands until they return. */
    Resetting = "resetting",
    /** A player woke it, and its guards wait for room under the Deep's
     *  bound on bodies, with no countdown. */
    PatrolReturning = "patrol-returning",
}

/** One site's entry: its state, the Unix second its guards return while
 *  its watch is cleared, a fort's guardian fight among them, and the
 *  second a fort's or the heart's guardian is due while it is down. Each is -1 for none. */
export interface SiteStateEntry {
    site: string;
    state: SiteState;
    returnAtSeconds: number;
    guardianAtSeconds: number;
    /** Set while only a fort's guardian waits on the room's bound, its
     *  watch standing or on its own timer: "Guardian returning". */
    isGuardianWaiting?: boolean;
}

/** On a ledger entity with no pose, which every page holds whatever the
 *  distance, as `SiteSignalsTrait` is held: each guarded site's entry that
 *  is not plain ready. Never saved: a restart stands every guard again. */
export const SiteStatesTrait = defineTrait("siteStates", () => ({
    entries: [] as SiteStateEntry[],
}));

const ledgers = createQuery(SiteStatesTrait);

/** The entry of site `id` in `world`, or null for a site that is ready
 *  with no guardian down. */
export function readSiteState(world: World, id: string): SiteStateEntry | null {
    const entries = world.queryFirst(ledgers)?.get(SiteStatesTrait)?.entries;
    return entries?.find((entry) => entry.site === id) ?? null;
}

/** Whether two lists of entries say the same, in the same order. */
function isSameEntries(
    held: readonly SiteStateEntry[],
    next: readonly SiteStateEntry[],
) {
    return (
        held.length === next.length &&
        held.every(
            (entry, index) =>
                entry.site === next[index].site &&
                entry.state === next[index].state &&
                entry.returnAtSeconds === next[index].returnAtSeconds &&
                entry.guardianAtSeconds === next[index].guardianAtSeconds &&
                entry.isGuardianWaiting === next[index].isGuardianWaiting,
        )
    );
}

/** Writes `entries` onto the ledger where they differ from what it holds,
 *  standing the ledger where none stands yet. */
export function writeSiteStates(
    step: AuthoritativeStep,
    entries: readonly SiteStateEntry[],
) {
    const ledger = step.world.queryFirst(ledgers);
    const held = ledger?.get(SiteStatesTrait)?.entries ?? [];
    if (isSameEntries(held, entries)) return;
    const copy = entries.map((entry) => ({ ...entry }));
    if (ledger) setTrait(step, ledger, SiteStatesTrait, { entries: copy });
    else spawn(step, { traits: [SiteStatesTrait({ entries: copy })] });
}

/** The entry of `site`, or null where it is ready with no
 *  guardian down. `chasing` holds the sites one of whose guards or
 *  guardian chases a player. */
function readEntry(
    world: World,
    site: GuardedSite,
    chasing: ReadonlySet<string>,
    watches: ReadonlyMap<string, Entity>,
): SiteStateEntry | null {
    const watch = watches.get(site.id)?.get(LandmarkWatchTrait);
    let guardianAtSeconds = -1;
    if (isGuardianSite(site) && !findGuardian(world, site.id)) {
        const fellAt = readGuardianPendingFall(
            findGuardianRecord(world, site.id),
        );
        //  Past due too, until the guardian stands: a fort's lamp and the
        //  heart's glow stay down while its return waits on a player or a
        //  body.
        guardianAtSeconds =
            fellAt >= 0 ? fellAt + readGuardianReturnSeconds(site.band) : -1;
    }
    const isGuardianFought =
        (findGuardian(world, site.id)?.get(GuardianTrait)?.fight.touches
            .length ?? 0) > 0;
    let state = SiteState.Ready;
    let returnAtSeconds = -1;
    if (watch && watch.clearedAtSeconds >= 0) {
        state = SiteState.Resetting;
        returnAtSeconds = readWatchReturnAt(watch);
    }
    if (
        chasing.has(site.id) ||
        isGuardianFought ||
        (state === SiteState.Ready && watch && isFightJoined(watch.fight))
    ) {
        state = SiteState.Fight;
    }
    //  Woken, or at a due return, with no room for its whole patrol or
    //  for its guardian. A watch still on its own timer keeps its
    //  countdown while only the guardian waits.
    let isGuardianWaiting = false;
    if (
        state !== SiteState.Fight &&
        (watch?.isHeldByBound || watch?.isHeldBySpace)
    ) {
        state = SiteState.PatrolReturning;
        returnAtSeconds = -1;
    } else if (
        state !== SiteState.Fight &&
        isGuardianSite(site) &&
        isGuardianHeldByBound(world, site.id)
    ) {
        state = SiteState.PatrolReturning;
        isGuardianWaiting = true;
    }
    if (state === SiteState.Ready && guardianAtSeconds < 0) return null;
    return {
        site: site.id,
        state,
        returnAtSeconds,
        guardianAtSeconds,
        ...(isGuardianWaiting && { isGuardianWaiting }),
    };
}

/** Publishes each site's changed state one tick after the patrol and
 *  guardian pass in the launch room. */
export function keepSiteStates(
    step: AuthoritativeStep,
    sites: readonly GuardedSite[],
) {
    if (!isRoomScanDue(step, "keepSiteStates")) return;
    const chasing = readChasingSites(step.world);
    const watches = indexLandmarkWatches(step.world);
    const entries: SiteStateEntry[] = [];
    for (const site of sites) {
        const entry = readEntry(step.world, site, chasing, watches);
        if (entry) entries.push(entry);
    }
    writeSiteStates(step, entries);
}
