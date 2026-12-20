import {
    addOrSetTrait,
    createQuery,
    defineSave,
    defineTrait,
    findCharacter,
    PlayerTrait,
    Reach,
    readEach,
    readField,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import {
    guardWakeReach,
    SiteKind,
    type BurntCampSite,
    type LandmarkSite,
    type SulfurWorkingSite,
    type WatchFortSite,
} from "./sites";
import { readLandmarkSites } from "./sitesTrait";

/** Site ids the player has discovered in this world, visible to that player. */
export const SiteDiscoveriesTrait = defineTrait(
    "siteDiscoveries",
    () => ({ ids: [] as string[] }),
    { reach: Reach.Owner },
);

type DiscoverableSite = BurntCampSite | WatchFortSite | SulfurWorkingSite;

/** Whether the map reveals this site after the reader visits it. */
export function isDiscoverableSite(
    site: LandmarkSite,
): site is DiscoverableSite {
    return (
        site.kind === SiteKind.BurntCamp ||
        site.kind === SiteKind.WatchFort ||
        site.kind === SiteKind.SulfurWorking
    );
}

const noDiscoveries: readonly string[] = [];
const players = createQuery(PlayerTrait);
const wakeReachSquared = guardWakeReach ** 2;
//  Taken off each gap, in metres, so a gap rounded up by its square root
//  never lets a player who reached the circle pass for one short of it.
const slackMargin = 1e-6;

interface SiteVisit {
    /** Where the pass last read every site for the player. */
    x: number;
    z: number;
    known: readonly string[];
    /** How far the player stood from the nearest undiscovered site's
     *  circle there: a player who moves less discovers nothing. */
    slack: number;
}

interface SiteVisits {
    sites: readonly DiscoverableSite[];
    previous: Map<Entity, SiteVisit>;
}

const visitsByWorld = new WeakMap<World, SiteVisits>();

/** The player's own discoveries, empty before their first visit. */
export function readSiteDiscoveries(player: Entity | null): readonly string[] {
    return player
        ? (readField(player, SiteDiscoveriesTrait, "ids") ?? noDiscoveries)
        : noDiscoveries;
}

/** Records camps, forts and workings the player comes close enough to wake.
 *  A player reaches no undiscovered site's circle before moving farther
 *  than the gap to the nearest one, so the pass reads the sites again only
 *  then, or when the player's discoveries change: the same marks as a read
 *  of every site each step. */
export function recordSiteDiscoveries(
    step: AuthoritativeStep,
    sites: readonly DiscoverableSite[],
): void {
    if (sites.length === 0) return;
    let visits = visitsByWorld.get(step.world);
    if (!visits || visits.sites !== sites) {
        visits = { sites, previous: new Map() };
        visitsByWorld.set(step.world, visits);
    }
    //  A new map each pass rather than the last one emptied, whose table
    //  would be written into the old generation once it is old.
    const { previous } = visits;
    const current = new Map<Entity, SiteVisit>();
    readEach(step.world, players, (_, player) => {
        const character = findCharacter(step.world, player);
        if (!character) return;
        const at = readField(character, TransformTrait, "position");
        if (!at) return;
        const known = readSiteDiscoveries(player);
        if (known.length === sites.length) return;
        const last = previous.get(player);
        if (last && last.known === known && last.slack > 0) {
            const dx = at.x - last.x;
            const dz = at.z - last.z;
            if (dx * dx + dz * dz < last.slack * last.slack) {
                current.set(player, last);
                return;
            }
        }
        let discovered: string[] | undefined;
        let nearestSquared = Infinity;
        for (const site of sites) {
            if ((discovered ?? known).includes(site.id)) continue;
            const dx = at.x - site.middle.x;
            const dz = at.z - site.middle.z;
            const squared = dx * dx + dz * dz;
            if (squared > wakeReachSquared) {
                nearestSquared = Math.min(nearestSquared, squared);
                continue;
            }
            (discovered ??= [...known]).push(site.id);
        }
        if (discovered)
            addOrSetTrait(step, player, SiteDiscoveriesTrait, {
                ids: discovered,
            });
        const visit = last ?? { x: at.x, z: at.z, known, slack: 0 };
        visit.x = at.x;
        visit.z = at.z;
        visit.known = discovered ? readSiteDiscoveries(player) : known;
        visit.slack = Math.sqrt(nearestSquared) - guardWakeReach - slackMargin;
        current.set(player, visit);
    });
    // Only keep players the latest pass visited.
    visits.previous = current;
}

/** Discoveries follow the site id in the player's record for this world. */
export const siteDiscoveriesSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: 1,
    schema: z.object({ ids: z.array(z.string()) }),
    read: ({ player }) => ({ ids: [...readSiteDiscoveries(player)] }),
    restore: ({ world, writer, player }, saved) => {
        const remaining = new Set(
            readLandmarkSites(world)
                .filter(isDiscoverableSite)
                .map((site) => site.id),
        );
        const ids = saved.ids.filter((id) => remaining.delete(id));
        addOrSetTrait(writer, player, SiteDiscoveriesTrait, { ids });
    },
});
