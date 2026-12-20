import { useRef } from "react";
import { TransformTrait, useCharacter, useWorldRead } from "@spawnite/engine";
import {
    createQuery,
    measureLength,
    readEach,
    readField,
    readGameSeconds,
    readSecondsSince,
    readUnixSeconds,
    type World,
} from "@spawnite/engine/core";
import {
    guardWakeReach,
    readLandmarkSites,
    SiteKind,
    type LandmarkSite,
} from "../landmarks/sites";
import { SiteStatesTrait, type SiteStateEntry } from "../landmarks/siteStates";
import { readNightRim } from "../night/firstDusk";
import { isRunning, SiegeTrait } from "../night/siege";
import { arenaPastRim } from "../night/table";
import { isPineSiege } from "../pine/eventTrait";
import type { GroundPoint } from "../pvp/light";
import { readCompass } from "./compassWords";
import { describeSiteMark, siteReadyLine } from "./siteMark";
import { listSignalSiteIdsAt } from "./SignalLook";
import { useLandmarkSites } from "../landmarks/useLandmarkSites";

//  A camp is off the map, so a player nearing one with no guards up reads
//  why on the tracker, in the map card's words. A ready camp shows
//  nothing, since its standing guards say so, and no camp shows inside a
//  home's ring during its night, whose own HUD holds the screen.

/** A camp's state as a player on its approach reads it. */
export interface CampApproach {
    id: string;
    name: string;
    line: string;
    /** The point of the compass the camp lies on from the player. */
    direction: string;
}

/** The tracker's card for where a player stands: the site it is for, and
 *  the camp whose state it carries, which may be another site's. */
export interface SiteCardHere {
    siteId: string | null;
    /** Where the site lies, while another site of its name is in reach
     *  and its name alone would not say which the card's action is for. */
    siteDirection: string | null;
    approach: CampApproach | null;
}

export interface FindCampApproachOptions {
    sites: readonly LandmarkSite[];
    entries: readonly SiteStateEntry[];
    at: GroundPoint;
    nowSeconds: number;
}

export interface PickSiteCardOptions extends FindCampApproachOptions {
    /** Whether the player stands inside a home's ring during its night. */
    isInNight: boolean;
}

/** The point of the compass `to` lies on from `from`, in lower case. */
function readCompassPoint(from: GroundPoint, to: GroundPoint) {
    const bearing = Math.atan2(to.z - from.z, to.x - from.x);
    return readCompass(bearing).toLowerCase();
}

/** The nearest of `sites` that is a camp, within its guards' wake reach
 *  of `at` and not ready, or null. */
export function findCampApproach({
    sites,
    entries,
    at,
    nowSeconds,
}: FindCampApproachOptions): CampApproach | null {
    let found: CampApproach | null = null;
    let nearest = guardWakeReach;
    for (const site of sites) {
        if (site.kind !== SiteKind.BurntCamp) continue;
        const away = measureLength(at.x - site.middle.x, at.z - site.middle.z);
        if (away > nearest) continue;
        const entry = entries.find((each) => each.site === site.id) ?? null;
        const mark = describeSiteMark(site, entry, nowSeconds);
        if (!mark || mark.state === siteReadyLine) continue;
        found = {
            id: site.id,
            name: site.name,
            line: mark.state,
            direction: readCompassPoint(at, site.middle),
        };
        nearest = away;
    }
    return found;
}

/** The card for a player at `at`: the site it can signal from, the camp
 *  that is not ready first, so a line never sits under another camp's
 *  action. Inside a home's night it holds no camp. */
export function pickSiteCard({
    isInNight,
    ...options
}: PickSiteCardOptions): SiteCardHere {
    const { sites, at } = options;
    const approach = isInNight ? null : findCampApproach(options);
    const hereIds = listSignalSiteIdsAt(sites, at).filter(
        (id) =>
            !isInNight ||
            sites.find((site) => site.id === id)?.kind !== SiteKind.BurntCamp,
    );
    const siteId =
        approach && hereIds.includes(approach.id)
            ? approach.id
            : (hereIds[0] ?? null);
    const site = sites.find((each) => each.id === siteId);
    const hasTwin =
        !!site &&
        hereIds.some(
            (id) =>
                id !== site.id &&
                sites.find((each) => each.id === id)?.name === site.name,
        );
    return {
        siteId,
        siteDirection: hasTwin ? readCompassPoint(at, site.middle) : null,
        approach,
    };
}

const ledgers = createQuery(SiteStatesTrait);
const sieges = createQuery(SiegeTrait, TransformTrait);
const noEntries: readonly SiteStateEntry[] = [];

/** Whether `at` stands inside the ring of a home night being fought. */
function isInHomeNight(world: World, at: GroundPoint) {
    let isInside = false;
    readEach(world, sieges, ([siege, { position }], entity) => {
        if (isInside || isPineSiege(entity) || !isRunning(entity)) return;
        isInside =
            measureLength(at.x - position.x, at.z - position.z) <=
            readNightRim(world, entity, siege.lantern) + arenaPastRim;
    });
    return isInside;
}

const noCard: SiteCardHere = {
    siteId: null,
    siteDirection: null,
    approach: null,
};

/** Seconds between position samples for the tracker's site card. A walking
 *  player covers about 3 m in that time. */
export const siteCardSeconds = 0.5;

/** The tracker's site and camp state for the local character. Reads a new
 *  ledger as it arrives and samples movement each `siteCardSeconds`. */
export function useSiteCardHere() {
    const character = useCharacter();
    const heldRef = useRef<{
        card: SiteCardHere;
        atSeconds: number;
        character: typeof character;
        entries: readonly SiteStateEntry[];
        world: World;
    } | null>(null);
    const card = useWorldRead((world) => {
        const ledger = world.queryFirst(ledgers);
        const entries =
            (ledger && readField(ledger, SiteStatesTrait, "entries")) ??
            noEntries;
        const now = readGameSeconds(world);
        const last = heldRef.current;
        if (
            last &&
            last.world === world &&
            last.character === character &&
            last.entries === entries &&
            now >= last.atSeconds &&
            readSecondsSince(world, last.atSeconds) < siteCardSeconds
        )
            return last.card;
        const at = character?.get(TransformTrait)?.position;
        const next = at
            ? pickSiteCard({
                  sites: readLandmarkSites(world),
                  entries,
                  at,
                  nowSeconds: readUnixSeconds(world),
                  isInNight: isInHomeNight(world, at),
              })
            : noCard;
        heldRef.current = {
            card: next,
            atSeconds: now,
            character,
            entries,
            world,
        };
        return next;
    });
    const sites = useLandmarkSites();
    return {
        site: sites.find((site) => site.id === card.siteId) ?? null,
        siteDirection: card.siteDirection,
        approach: card.approach,
    };
}
