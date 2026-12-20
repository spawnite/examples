import {
    addTrait,
    definePlugin,
    defineSystem,
    Phase,
    removeTrait,
} from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { inventory } from "@spawnite/engine/inventory";
import {
    cacheClaimsSave,
    keepChestOffers,
    keepLandmarkChests,
    openLandmarkChests,
    watchLandmarkChests,
} from "./chest";
import { isGuardianFallOver, tendGuardians } from "./guardian";
import { lookRoundPosts, tendGuards } from "./guards";
import { LandmarksView } from "./LandmarksHud";
import {
    isDiscoverableSite,
    recordSiteDiscoveries,
    siteDiscoveriesSave,
} from "./discovery";
import { keepSiteStates } from "./siteStates";
import {
    isClearChestSite,
    isGuardedSite,
    isGuardianSite,
    isSharedChestSite,
    landmarkSites,
    LandmarkSitesTrait,
    type LandmarkSite,
} from "./sites";

//  The sites of the Deep, as the site kit's rows place them: each burnt
//  camp a guarded yard whose chest stands at its clear, each watch fort
//  and the Heart a guardian whose chest stands at its fall, each paying
//  every player its fight credited a roll of the pay table (`pay.ts`).
//  Beside them stand each sulfur working, a guarded yard of veins, each
//  road post, a safe light on its road, and the PvP zone's shared cache.
//  The game lists `landmarkSave` on its `worldSaves`.

/** What `landmarks()` takes. A type, not an interface: a plugin records
 *  its options as JSON. */
export type LandmarksOptions = {
    /** The landmarks the world holds; the game's own where left out. */
    sites?: readonly LandmarkSite[];
};

/** The Deep's landmarks: their chests, their records and their watches. */
export const landmarks = definePlugin((options: LandmarksOptions = {}) => {
    const sites = options.sites ?? landmarkSites;
    const caches = sites.filter(isSharedChestSite);
    const clearSites = sites.filter(isClearChestSite);
    const guarded = sites.filter(isGuardedSite);
    const discoverable = sites.filter(isDiscoverableSite);
    const guardianSites = sites.filter(isGuardianSite);
    return {
        name: "landmarks",
        options: { sites },
        description:
            "The Deep's sites: each camp's chest, which stands when its last guard falls, and each fort's and the Heart's, which stands when its guardian falls, each paying every player its fight credited one roll of its row of the pay table; the PvP zone's cache, which its half hour's first opener takes, its draws seeded by the half hour; and each guarded site's watch and its state on the map.",
        requires: [behaviours, inventory],
        component: LandmarksView,
        saves: {
            cacheClaims: cacheClaimsSave,
            siteDiscoveries: siteDiscoveriesSave,
        },
        setup: (world, writer) => {
            addTrait(writer, world, LandmarkSitesTrait, { sites });
            const stopWatching = watchLandmarkChests(world, writer);
            return () => {
                stopWatching();
                removeTrait(writer, world, LandmarkSitesTrait);
            };
        },
        systems: [
            defineSystem({
                name: "discoverSites",
                phase: Phase.Rules,
                description:
                    "Records the camps, forts and workings a player visits on their map.",
                run: (step) => recordSiteDiscoveries(step, discoverable),
            }),
            defineSystem({
                name: "chests",
                phase: Phase.Rules,
                description:
                    "Stands the cache's chest where the world does not hold it yet at its spot, and drops each daily chest an older save brought back.",
                run: (step) =>
                    keepLandmarkChests(step, {
                        caches,
                        isFallOver: isGuardianFallOver,
                    }),
            }),
            defineSystem({
                name: "openings",
                phase: Phase.Rules,
                description:
                    "Answers each press on a landmark's chest by its rule, the take put in the opener's bag.",
                run: (step) =>
                    openLandmarkChests(step, {
                        caches,
                        clearSites,
                        isFallOver: isGuardianFallOver,
                    }),
            }),
            defineSystem({
                name: "offers",
                phase: Phase.Rules,
                description:
                    "Keeps on each online player the clear chests that hold a share for that player, for that player's page.",
                run: keepChestOffers,
            }),
            defineSystem({
                name: "guards",
                phase: Phase.Rules,
                description:
                    "Stands each guarded site's guards while a player nears it and walks its patrol round the yard; keeps each fight's credit, stands a camp's chest at its clear, and stands the guards again 90 s after the last player leaves the 80 m wake reach or 5 minutes after the clear, with a bark 5 s before; and takes the watch away once nobody is near, dropping a fight left unfinished.",
                run: (step) => tendGuards(step, guarded),
            }),
            defineSystem({
                name: "guardLooks",
                phase: Phase.Rules,
                description:
                    "Turns each idle guard standing at its post, rather than walking a loop, through a slow look round: out from its site's middle, then to either side in turn.",
                run: (step) => lookRoundPosts(step, guarded),
            }),
            defineSystem({
                name: "guardians",
                phase: Phase.Rules,
                description:
                    "Stands each watch fort's and the heart's guardian while a player nears it, keeps who is in its fight and resizes its health as the count rises, pays its clear's spark to each crediting group and stands its chest for each crediting player, and stands it again after its return with a 10 s tell. Its chest goes as it stands again.",
                run: (step) => tendGuardians(step, guardianSites),
            }),
            defineSystem({
                name: "siteStates",
                phase: Phase.Rules,
                description:
                    "Writes each guarded site's state for every page's map on a change: ready, in a fight, or resetting with its guards' return, and a fort's guardian's return.",
                run: (step) => keepSiteStates(step, guarded),
            }),
        ],
    };
});
