import {
    measureLength,
    readLocalCharacter,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { create } from "zustand";
import type { NodeSite } from "../gathering/bands";
import {
    isClearedSite,
    readHomeClearings,
    type Clearing,
} from "../gathering/clearing";
import {
    isListedFelledTree,
    readFelledTrees,
    readMinedRocks,
} from "../gathering/nodes";
import { type PlacedSite } from "../gathering/forestSites";
import { NodeKind } from "../gathering/resources";
import {
    collectSitesNear,
    findSite,
    readPageScatter,
    type NodeScatter,
} from "../gathering/scatter";
import { findPlayerGroup } from "../group/group";
import { findGroupHome, readLanternLight } from "../lantern/lantern";
import { findHomeRefusal, lineRadius, pinePosition } from "../lantern/claims";
import { readLocalGroupView, readPackedPlanter } from "../group/view";
import type { MapPoint } from "../map/mapMarks";
import { readReaderId } from "../map/mapPicture";
import { readGroundHeight } from "../night/ground";
import { readPlantSpot } from "./plantSpot";
import { findCurrentStep } from "./starterChain";
import { StepPlace } from "./stepPlace";
import { watchpost } from "../landmarks/sites";

//  The place a starter step names, where the world marker, the compass and
//  the map point. The wood step's is the nearest stand of wood, chosen
//  once and held, so its marker never swaps between two stands a step
//  apart: until the stand is felled, or until the player reached it and
//  walked on, as a Division 2 waypoint holds its target (from memory).

/** Metres from a stand within which the player has reached it, a swing's
 *  reach and a step. */
export const woodReachRadius = 4;
/** Metres from a reached stand past which the player has walked on, and
 *  the nearest is chosen again. */
export const woodLeaveRadius = 12;

/** The stand the wood step holds, and whether the player has reached
 *  it. */
export interface StandHold {
    siteId: string;
    isReached: boolean;
}

/** What `chooseStand` reads. */
export interface ChooseStandOptions {
    /** The sites near the player, of every kind. */
    sites: readonly NodeSite[];
    /** The site ids of those gone for now: felled trees, spent rocks. */
    felled: ReadonlySet<string>;
    /** The kind of stand chosen: marked trees by default, or rocks. */
    kind?: NodeKind;
    /** Where the player stands. */
    from: MapPoint;
    /** What the last choice held, or null. */
    held: StandHold | null;
}

/** Whether `site` is a stand of `kind` that stands. */
function isStanding(
    site: NodeSite,
    felled: ReadonlySet<string>,
    kind: NodeKind,
) {
    return site.kind === kind && !felled.has(site.id);
}

/** The stand the wood step points at: the held one while it stands and
 *  the player has not walked on from it, else the nearest that stands, the
 *  lower id winning a tie; null where none stands among `sites`. */
export function chooseStand({
    sites,
    felled,
    from,
    held,
    kind = NodeKind.MarkedTree,
}: ChooseStandOptions): StandHold | null {
    if (held) {
        const site = sites.find((each) => each.id === held.siteId);
        if (site && isStanding(site, felled, kind)) {
            const metres = measureLength(site.x - from.x, site.z - from.z);
            if (!held.isReached)
                return metres <= woodReachRadius
                    ? { siteId: held.siteId, isReached: true }
                    : held;
            if (metres <= woodLeaveRadius) return held;
        }
    }
    let nearest: NodeSite | null = null;
    let nearestMetres = Infinity;
    for (const site of sites) {
        if (!isStanding(site, felled, kind)) continue;
        const metres = measureLength(site.x - from.x, site.z - from.z);
        if (
            metres < nearestMetres ||
            (metres === nearestMetres && nearest && site.id < nearest.id)
        ) {
            nearest = site;
            nearestMetres = metres;
        }
    }
    return nearest && { siteId: nearest.id, isReached: false };
}

/** Metres round the player a stand is looked for in. */
const standSearchRadius = 160;
/** Metres inside the line a stand lies, so the step never
 *  sends a newcomer past it. */
const woodLineMargin = 20;

/** Metres from a burnt camp's middle within which its mark hides: inside
 *  its small yard, an estimate the play check tunes. */
const campArrival = 10;

/** Metres over the ground each place's mark stands: a tree's mark at a
 *  trunk's height, a home's over its roof. */
const placeLifts: Readonly<Record<StepPlace, number>> = {
    [StepPlace.Plot]: 3,
    [StepPlace.Home]: 4.5,
    [StepPlace.Wood]: 3,
    [StepPlace.Ore]: 2,
    [StepPlace.Camp]: 6,
    [StepPlace.Fort]: 22,
    [StepPlace.Pine]: 2,
};

/** Metres from each place within which its world mark hides, as a
 *  waypoint clears on arrival: a swing's reach of the stand, and the
 *  home's light round the player. */
export const placeArrivals: Readonly<Record<StepPlace, number>> = {
    [StepPlace.Plot]: 8,
    [StepPlace.Home]: 12,
    [StepPlace.Wood]: woodReachRadius,
    [StepPlace.Ore]: woodReachRadius,
    [StepPlace.Camp]: campArrival,
    [StepPlace.Fort]: watchpost.yardRadius,
    [StepPlace.Pine]: 3,
};

/** Metres round each place's point within which nothing dims its mark:
 *  the stand's trunk, which the ground's own body holds, and the home's
 *  lantern post. */
export const placeMargins: Readonly<Record<StepPlace, number>> = {
    [StepPlace.Plot]: 2,
    [StepPlace.Home]: 1.5,
    [StepPlace.Wood]: 2,
    [StepPlace.Ore]: 2,
    [StepPlace.Camp]: campArrival,
    [StepPlace.Fort]: watchpost.yardRadius,
    [StepPlace.Pine]: 2,
};

/** The place the current starter step names, in metres, as the world
 *  marker, the compass and the map show it. */
export interface ObjectivePlace {
    place: StepPlace;
    x: number;
    y: number;
    z: number;
}

/** The page's objective place and the wood stand it holds. */
interface ObjectivePlaceState {
    shown: ObjectivePlace | null;
    stand: StandHold | null;
}

/** The current step's place, which `refreshObjectivePlace` writes. */
export const useObjectivePlace = create<ObjectivePlaceState>(() => ({
    shown: null,
    stand: null,
}));

//  Scratch for the site search, cleared on each call.
const nearSites = new Set<number>();

/** The stands of `kind` inside the line near `from`, from the scatter,
 *  in no order: a small tree a home's land cleared stands nowhere. */
function listStands(
    scatter: NodeScatter,
    from: MapPoint,
    kind: NodeKind,
    clearings: readonly Clearing[],
): PlacedSite[] {
    collectSitesNear(scatter, [from], standSearchRadius, nearSites);
    const sites: PlacedSite[] = [];
    for (const index of nearSites) {
        const site = scatter.sites[index];
        if (
            site.kind === kind &&
            measureLength(site.x - pinePosition.x, site.z - pinePosition.z) <
                lineRadius - woodLineMargin &&
            !isClearedSite(site, clearings)
        )
            sites.push(site);
    }
    return sites;
}

/** The nodes each gather step leads to. */
const standKinds = {
    [StepPlace.Wood]: NodeKind.MarkedTree,
    [StepPlace.Ore]: NodeKind.OreOutcrop,
} as const;

/** Whether `place` is the nearest stand of a kind. */
const isStandPlace = (
    place: StepPlace | undefined,
): place is keyof typeof standKinds =>
    place !== undefined && place in standKinds;

/** The stand `place`'s step holds, and its site: the held one, read alone
 *  while it holds, else the nearest, from a search round `from`. */
function readStand(
    world: World,
    place: keyof typeof standKinds,
    from: MapPoint,
    held: StandHold | null,
) {
    const kind = standKinds[place];
    const scatter = readPageScatter(world);
    if (!scatter) return null;
    const clearings = readHomeClearings(world);
    //  A held stand reads alone, so the search runs only as a hold lets go.
    const heldSite = held && findSite(scatter, held.siteId);
    if (heldSite) {
        const isGone =
            (place === StepPlace.Ore
                ? readMinedRocks(world).includes(heldSite.id)
                : isListedFelledTree(world, heldSite.id)) ||
            isClearedSite(heldSite, clearings);
        const hold = chooseStand({
            sites: [heldSite],
            felled: new Set(isGone ? [heldSite.id] : []),
            from,
            held,
            kind,
        });
        //  Kept, or just reached; a stand let go of searches again.
        const isKept =
            hold === held || (hold?.siteId === held.siteId && hold.isReached);
        if (hold && isKept) return { hold, site: heldSite };
    }
    const sites = listStands(scatter, from, kind, clearings);
    const felled =
        place === StepPlace.Ore
            ? readMinedRocks(world)
            : readFelledTrees(world);
    const hold = chooseStand({
        sites,
        felled: new Set(felled),
        from,
        held,
        kind,
    });
    const site = hold && findSite(scatter, hold.siteId);
    return hold && site ? { hold, site } : null;
}

/** Where the reader's group's home stands, or null. */
function readHomePoint(world: World): MapPoint | null {
    const group = findPlayerGroup(world, readReaderId(world));
    const home = group && findGroupHome(world, group);
    const light = home && readLanternLight(world, home);
    return light
        ? {
              x: Math.round(light.position.x),
              z: Math.round(light.position.z),
          }
        : null;
}

/** Whether the reader has no home standing and may plant one now, as
 *  the plant tool judges it: a group whose home packed, by its planter,
 *  or a player in no group. */
function hasLanternToPlant(world: World): boolean {
    const playerId = readReaderId(world);
    const group = findPlayerGroup(world, playerId);
    if (group && findGroupHome(world, group)) return false;
    //  The room's read of who plants a packed lantern, as the plant tool
    //  reads it.
    return (
        findHomeRefusal(
            world,
            playerId,
            readPackedPlanter(readLocalGroupView(world)),
        ) === null
    );
}

/** Writes the current step's place into `useObjectivePlace`: open ground
 *  for the planting, the home for a step at it, the held stand for the
 *  wood and the ore steps, and none for a step that names no place. Only
 *  a player with no home and a lantern to plant is shown open ground. The
 *  plant step leads for one whose home packed. One whose group has neither
 *  a home nor a packed view yet is shown it where the step names the home
 *  or no place. Writes only a change. */
export function refreshObjectivePlace(world: World): void {
    const state = useObjectivePlace.getState();
    const step = findCurrentStep(world);
    const character = readLocalCharacter(world);
    const position = character?.get(TransformTrait)?.position;
    let shown: ObjectivePlace | null = null;
    //  Held only while its step leads, so a later one chooses anew.
    let stand: StandHold | null = null;
    //  Open ground only for a player the plant tool would let plant, so a
    //  member never walks to it while the group's leader plants.
    const isPlot =
        (step?.place === StepPlace.Plot ||
            step?.place === undefined ||
            step.place === StepPlace.Home) &&
        hasLanternToPlant(world);
    if (isPlot && position) {
        const held = state.shown?.place === StepPlace.Plot ? state.shown : null;
        const spot = readPlantSpot(
            world,
            readReaderId(world),
            position,
            held,
            character,
        );
        if (spot) shown = placeAt(world, StepPlace.Plot, spot.x, spot.z);
    } else if (step?.place === StepPlace.Home) {
        const home = readHomePoint(world);
        if (home) shown = placeAt(world, StepPlace.Home, home.x, home.z);
    } else if (
        (step?.place === StepPlace.Camp ||
            step?.place === StepPlace.Fort ||
            step?.place === StepPlace.Pine) &&
        step.at
    ) {
        //  The site the step chose from the world's table.
        shown = placeAt(world, step.place, step.at.x, step.at.z);
    } else if (isStandPlace(step?.place) && position) {
        //  A stand held for another place's step is let go.
        const held = state.shown?.place === step.place ? state.stand : null;
        const read = readStand(world, step.place, position, held);
        stand = read?.hold ?? null;
        if (read) shown = placeAt(world, step.place, read.site.x, read.site.z);
    }
    const isSame =
        shown === state.shown ||
        (shown !== null &&
            state.shown !== null &&
            shown.place === state.shown.place &&
            shown.x === state.shown.x &&
            shown.z === state.shown.z);
    if (!isSame || stand !== state.stand)
        useObjectivePlace.setState({
            shown: isSame ? state.shown : shown,
            stand,
        });
}

/** A place's point, its mark lifted over the ground. */
function placeAt(
    world: World,
    place: StepPlace,
    x: number,
    z: number,
): ObjectivePlace {
    return {
        place,
        x,
        y: readGroundHeight(world, x, z) + placeLifts[place],
        z,
    };
}
