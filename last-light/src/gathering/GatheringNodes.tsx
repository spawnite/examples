import { memo, useCallback, useEffect, useMemo } from "react";
import { type Ray, type Vector3Like } from "three";
import {
    addOrSetTrait,
    createQuery,
    GroundTrait,
    Hud,
    isAuthoritative,
    readEach,
    readSecondsSince,
    Slot,
    TransformTrait,
    removeTrait,
    useAuthorityEffect,
    useCharacter,
    useEntityRef,
    useHeadless,
    useLoadingHold,
    useQueryFirst,
    useTrait,
    isWithinInteractReach,
    useWorld,
    useWorldRead,
    Views,
    type Entity as EntityHandle,
    type World,
    requireHeightfieldSurface,
} from "@spawnite/engine";
import "./ChunkView";
import {
    GatherRefusal,
    GatherTrait,
    readOwnRefusalNote,
    readPastReachRefusal,
    shownRefusals,
} from "./gather";
import type { Tool } from "./tool";
import { readWantedTool } from "../woodsman/toolCarry";
import { aimReach, measureAim } from "./aim";
import { findAimedSmallGrowth } from "./smallGrowth";
import {
    GatherTrees,
    placeGatherTree,
    type FelledState,
    type GatherTree,
} from "./GatherTrees";
import { NodeResponses } from "./NodeResponses";
import { TakeResponses } from "./TakeResponses";
import { SwingClick, type AimedSwing } from "./SwingClick";
import { SwingNodePrompt } from "./SwingNodePrompt";
import { promptRadius } from "./nodeEntities";
import {
    fellable,
    findNodeEntity,
    GatherNodeTrait,
    NodeStatesTrait,
    isListedFelledTree,
    isListedSpent,
    readFelledTrees,
} from "./nodes";
import { readBarkRadius, placeSite, type PlacedSite } from "./forestSites";
import { isChoppedTrunk, isStruckStone, isWithinSwingReach } from "./bite";
import { measureHullAim } from "./stoneFace";
import { isStrikeInReach } from "./strike";
import {
    collectSitesNear,
    keepPageScatter,
    createNodeScatter,
    findSite,
    GatherSitesTrait,
    isSiteAimable,
    type HandPlacedSite,
    type NodeScatter,
} from "./scatter";
import { MineralRocks, type RockSite } from "./MineralRocks";
import { readAimPose } from "./rockPoses";
import { setFelledCanopy, type FelledTree } from "../forest/forestCanopy";
import { readNodeMotion } from "./motion";
import { StashChest } from "./StashChest";
import { stashChestPositions } from "./stash";
import { NodeKind, nodeHealth } from "./resources";
import { MaterialFeed } from "../hud/MaterialFeed";
import { fileSites, isClearedOn, listClearedSites } from "./clearing";
import { useClearings } from "./useClearings";
import { Notice } from "../hud/Notice";
import { useForestSites } from "./sitesWorker";
import { readStandModel } from "../forest/standTrees";

//  The gathering in a scene: the scatter of every node the map's rules
//  place, the same list on the room and every page, registered for the
//  room's step to make node entities from near a player, and what a page
//  draws of it: each node's look within sight of the player's character,
//  from its site, whole unless the node's entity says otherwise.

export interface GatheringNodesProps {
    /** Nodes a scene places by hand beside the map's own, each on the
     *  ground under it, such as a playtest's tree by the spawn; a marked
     *  tree's `tree` gives the spruce the gathering draws there. */
    sites?: readonly HandPlacedSite[];
}

/** Metres from the player's character within which a page aims at a
 *  node, as the room holds its Interact, and draws its look. */
const drawRange = 45;

/** Where the player's own character stands, or none. */
function readOwn(own: ReturnType<typeof useCharacter>) {
    const at = own?.get(TransformTrait)?.position;
    return at ? [{ x: at.x, z: at.z }] : [];
}

//  Scratch for a page's reads of what stands near.
const nearScratch = new Set<number>();

/** The sites of `scatter` within `range` of `from`, by index, in order. */
function listNear(
    scatter: NodeScatter,
    from: readonly { x: number; z: number }[],
    range: number,
): number[] {
    return [...collectSitesNear(scatter, from, range, nearScratch)].sort(
        (a, b) => a - b,
    );
}

/** A node entity as a page holds it: its site, the entity and what it
 *  has left. */
interface StandingNode {
    site: string;
    entity: EntityHandle;
    health: number;
    dawnsLeft: number;
}

const nodeEntities = createQuery(GatherNodeTrait);

/** Every node entity `world` holds: on the room those near a player, on a
 *  page those the room sent it. */
function listStandingNodes(world: World): StandingNode[] {
    const standing: StandingNode[] = [];
    readEach(world, nodeEntities, ([node], entity) => {
        standing.push({
            site: node.siteId,
            entity,
            health: node.health,
            dawnsLeft: node.dawnsLeft,
        });
    });
    return standing;
}

/** Every felled or struck tree's state by its site: on a world that runs
 *  the rules, from the struck nodes, standing or not, so a tree nobody is
 *  near keeps its stump and loses its solid; on a page, from the entities
 *  the room sent it and those it heard a hit on, and past them from the
 *  ledger of felled marked trees, so a stump stands at any distance. */
export function listFelled(world: World): readonly FelledEntry[] {
    if (isAuthoritative(world)) {
        const felled: FelledEntry[] = [];
        for (const [site, state] of world.get(NodeStatesTrait)?.nodes ?? [])
            if (fellable.has(state.kind))
                felled.push({
                    site,
                    state: {
                        entity: findNodeEntity(world, site) ?? null,
                        health: state.health,
                    },
                });
        return felled;
    }
    const sites = readFelledTrees(world);
    const held = new Set<string>();
    const struck: FelledEntry[] = [];
    readEach(world, nodeEntities, ([node], entity) => {
        if (!fellable.has(node.kind)) return;
        if (isListedFelledTree(world, node.siteId)) held.add(node.siteId);
        //  A whole one too that this page last heard a standing hit on, as
        //  the player's own drawn strike, so its shaking copy draws the blow
        //  before the room's health reaches the page, and not one it last drew
        //  falling, which a dawn has made whole again.
        if (
            node.health < nodeHealth ||
            node.dawnsLeft > 0 ||
            (readNodeMotion(world, entity)?.felledAtSeconds ?? 0) < 0
        )
            struck.push({
                site: node.siteId,
                state: { entity, health: node.health },
            });
    });
    const last = pageFelled.get(world);
    if (
        last?.sites === sites &&
        last.held.size === held.size &&
        [...held].every((site) => last.held.has(site)) &&
        sameFelledEntries(last.struck, struck)
    )
        return last.list;
    //  A node the page holds says its own state, and its fall.
    const list = [...struck];
    for (const site of sites)
        if (!held.has(site))
            list.push({ site, state: { entity: null, health: 0 } });
    // Keep the subscriber's answer when only the ledger's representation
    // changed. Otherwise it keeps the old list after a by-value compare
    // and has to compare the two lists again on every quiet read.
    const snapshot =
        last && sameFelledEntries(last.list, list) ? last.list : list;
    pageFelled.set(world, { sites, held, struck, list: snapshot });
    return snapshot;
}

type FelledEntry = { site: string; state: FelledState };

function sameFelledEntries(
    before: readonly FelledEntry[],
    after: readonly FelledEntry[],
) {
    return (
        before.length === after.length &&
        after.every(({ site, state }, index) => {
            const previous = before[index];
            return (
                previous.site === site &&
                previous.state.entity === state.entity &&
                previous.state.health === state.health
            );
        })
    );
}

// The ledger covers the valley. Rebuild the page's list only when the
// ledger or the struck trees the page can see change.
const pageFelled = new WeakMap<
    World,
    {
        sites: readonly string[];
        held: ReadonlySet<string>;
        struck: readonly FelledEntry[];
        list: readonly FelledEntry[];
    }
>();

/** What `FelledCanopy` reads: the trees no longer whole by their site's
 *  key, and the scatter that places each site. */
export interface FelledCanopyProps {
    felled: ReadonlyMap<string, FelledState>;
    scatter: NodeScatter;
    /** The small trees homes' lands cleared, whose crowns leave it too. */
    cleared?: ReadonlySet<string>;
}

/** Hands the page's canopy the stand's felled marked trees, whose crowns
 *  leave its cover, its top and the lake's crowns until the dawn makes them
 *  whole, on the commit the fall or the dawn reaches the page. A view's: a
 *  room draws no canopy. */
export function FelledCanopy({ felled, scatter, cleared }: FelledCanopyProps) {
    const trees = useMemo(() => {
        const down: FelledTree[] = [];
        for (const [id, state] of felled) {
            if (state.health > 0 || cleared?.has(id)) continue;
            const site = findSite(scatter, id);
            if (site?.kind === NodeKind.MarkedTree)
                down.push({ x: site.x, z: site.z });
        }
        for (const id of cleared ?? []) {
            const site = findSite(scatter, id);
            if (site) down.push({ x: site.x, z: site.z });
        }
        return down;
    }, [felled, scatter, cleared]);
    useEffect(() => setFelledCanopy(trees), [trees]);
    return null;
}

//  One empty list for every render: a fresh `[]` each render would list
//  the map's sites again on each.
const noExtraSites: NonNullable<GatheringNodesProps["sites"]> = [];
const noListedSites: readonly PlacedSite[] = [];

/** Whether a click takes `site` as its target, `node` its entity where
 *  the room sent one, for `from`: a whole node within the reach the room
 *  judges from the Interact it holds, a trunk only where the blade meets
 *  its bark, and a stone only where the pick's point meets its face, as
 *  their prompts show. A site the room has sent no node for yet, as just
 *  after a teleport, is whole unless a ledger lists it spent, and a
 *  target only well inside the room's reach, so it never shadows a
 *  reachable node. A small tree a home's land cleared is none, though
 *  its node stands until the room's next pass. */
export function isSwingTarget(
    world: World,
    site: PlacedSite,
    node: EntityHandle | undefined,
    from: EntityHandle,
) {
    const at = from.get(TransformTrait)?.position;
    if (!at) return false;
    const isWhole = node
        ? (node.get(GatherNodeTrait)?.health ?? 0) > 0 &&
          isWithinInteractReach(world, node, from)
        : isSiteAimable(at, site) && !isListedSpent(world, site.id);
    if (!isWhole || isClearedOn(world, site)) return false;
    if (isChoppedTrunk(site.kind))
        return isWithinSwingReach(at, site, readBarkRadius(site));
    if (isStruckStone(site.kind))
        return isStrikeInReach(
            site,
            node?.get(GatherNodeTrait)?.health ?? nodeHealth,
            at,
        );
    return true;
}

/** The site of `node`, the interaction's choice, where a click through
 *  `from` swings at it as at an aimed node: whole and in the tool's
 *  reach; null otherwise, so the click swings at nothing. */
export function readChosenSite(
    world: World,
    scatter: NodeScatter,
    node: EntityHandle,
    from: EntityHandle,
) {
    const id = node.get(GatherNodeTrait)?.siteId;
    const site = id === undefined ? undefined : findSite(scatter, id);
    return site && isSwingTarget(world, site, node, from) ? site : null;
}

/** Every node of the forest-edge map, and `sites`: the scatter the room's
 *  step makes node entities from, and on a page each node's look in
 *  sight and the crosshair's aim. */
export function GatheringNodes({
    sites: extra = noExtraSites,
}: GatheringNodesProps) {
    const groundSurface = useTrait(
        useQueryFirst(GroundTrait),
        GroundTrait,
    )?.surface;
    //  The forest stands on a heightfield, whose size the biome spans.
    const surface = groundSurface && requireHeightfieldSurface(groundSurface);
    const isHeadless = useHeadless();
    const world = useWorld();
    const own = useCharacter();
    const listed = useForestSites(surface);
    useLoadingHold(
        "the forest's gathering sites",
        !!surface && listed === undefined,
    );
    const placed = useMemo(
        () =>
            surface
                ? extra.map((site) =>
                      placeSite(site, (x, z) => surface.readHeightAt({ x, z })),
                  )
                : noListedSites,
        [surface, extra],
    );
    const sites = useMemo(
        () => (listed === undefined ? noListedSites : [...listed, ...placed]),
        [listed, placed],
    );
    const scatter = useMemo(() => createNodeScatter(sites), [sites]);
    //  For a page's reads of the scatter, such as the objective's stand
    //  of wood, which the room's trait never reaches.
    useEffect(() => keepPageScatter(world, scatter), [world, scatter]);
    //  Where outcomes are decided, the world's own record of the scene's
    //  gathering, which the step builds the same scatter from.
    useAuthorityEffect(
        (authority) => {
            addOrSetTrait(authority, world, GatherSitesTrait, {
                sites: [...extra],
            });
            return () => removeTrait(authority, world, GatherSitesTrait);
        },
        [world, extra],
    );
    //  Every tree of the gathering: the marked trees and the Deep's trunk
    //  nodes, each a model of the stand.
    const trees = useMemo(() => {
        if (!surface) return [];
        const readHeight = (x: number, z: number) =>
            surface.readHeightAt({ x, z });
        return sites.flatMap((site): GatherTree[] => {
            const tree = placeGatherTree(site, readHeight);
            return tree ? [tree] : [];
        });
    }, [sites, surface]);
    //  The small trees each home's land clears, and those that shrink
    //  when this page sees a new planting.
    const held = useClearings();
    const filed = useMemo(() => fileSites(sites), [sites]);
    const cleared = useMemo(
        () => listClearedSites(filed, held.clearings),
        [filed, held],
    );
    const freshClearing = useMemo(
        () =>
            isHeadless
                ? undefined
                : { ...held, ids: listClearedSites(filed, held.fresh) },
        [filed, held, isHeadless],
    );
    const felledList = useWorldRead(listFelled);
    const felled = useMemo(
        () => new Map(felledList.map(({ site, state }) => [site, state])),
        [felledList],
    );
    const drawn = useWorldRead((world) =>
        isHeadless ? [] : listNear(scatter, readOwn(own), drawRange),
    );
    const standingList = useWorldRead((world) =>
        isHeadless ? [] : listStandingNodes(world),
    );
    const standing = useMemo(
        () => new Map(standingList.map((node) => [node.site, node])),
        [standingList],
    );
    //  Every ore and sulfur rock, whole as cover on a home's land, which
    //  takes no pick until the land is packed.
    //  The rock sites, listed once for the map's sites, then marked for
    //  each change of the cleared ones: a planting reads the rocks alone.
    const rockSites = useMemo(
        (): RockSite[] =>
            sites.flatMap(({ id, rock }) => (rock ? [{ id, rock }] : [])),
        [sites],
    );
    const rocks = useMemo(
        (): RockSite[] =>
            rockSites.map((site) => ({
                ...site,
                isCover: cleared.has(site.id),
            })),
        [rockSites, cleared],
    );
    const rockHealths = useMemo(
        () =>
            new Map(
                standingList
                    .filter(({ site }) => findSite(scatter, site)?.rock)
                    .map(({ site, health }) => [site, health]),
            ),
        [standingList, scatter],
    );
    const findAimed = useCallback(
        (ray: Ray, from: EntityHandle) => {
            let best: AimedSwing = null;
            let nearest = aimReach;
            const at = from.get(TransformTrait)?.position;
            if (!at) return null;
            //  A young tree or the stub in front of a trunk takes the
            //  axe's click, which swings at the air and is refused at its
            //  strike.
            const growth = findAimedSmallGrowth(world, ray, from);
            if (growth) {
                nearest = growth.along;
                best = { growth: growth.spot };
            }
            aimCandidates.length = 0;
            for (const index of listNear(scatter, [at], promptRadius)) {
                const site = scatter.sites[index];
                if (cleared.has(site.id)) continue;
                const node = standing.get(site.id)?.entity;
                //  A node that takes no swing never shadows a whole one
                //  behind it.
                if (isSwingTarget(world, site, node, from))
                    aimCandidates.push(site);
            }
            const aimed = findAimedSite(aimCandidates, ray, {
                readHealth: (siteId) =>
                    standing.get(siteId)?.health ?? nodeHealth,
                // The scatter already indexes the sites. Read the model
                // radius only for candidates a click can aim at.
                readTreeRadius: (siteId) => {
                    const site = findSite(scatter, siteId);
                    return site?.tree
                        ? readStandModel({ ...site.tree, x: site.x, z: site.z })
                              .radius
                        : undefined;
                },
                reach: nearest,
            });
            return aimed ?? best;
        },
        [scatter, standing, world, cleared],
    );
    //  What a click at the air tells the player of the stone the
    //  crosshair meets past the pick's reach.
    const readClickPastReach = useCallback(
        (ray: Ray, from: EntityHandle) => {
            const at = from.get(TransformTrait)?.position;
            if (!at) return null;
            nearStones.length = 0;
            for (const index of listNear(scatter, [at], promptRadius)) {
                const site = scatter.sites[index];
                if (!cleared.has(site.id) && standing.has(site.id))
                    nearStones.push(site);
            }
            return readPastReachNote(
                nearStones,
                ray,
                at,
                readWantedTool(from) ?? undefined,
                (siteId) => standing.get(siteId)?.health ?? 0,
            );
        },
        [scatter, standing, cleared],
    );
    const findChosenSite = useCallback(
        (node: EntityHandle, from: EntityHandle) =>
            readChosenSite(world, scatter, node, from),
        [scatter, world],
    );
    return (
        <>
            <GatherTrees
                trees={trees}
                states={felled}
                cleared={cleared}
                freshClearing={freshClearing}
            />
            {surface &&
                Object.entries(stashChestPositions).map(([at, { x, z }]) => (
                    <StashChest
                        key={`stash-chest-${at}`}
                        place={at as keyof typeof stashChestPositions}
                        position={[x, surface.readHeightAt({ x, z }), z]}
                    />
                ))}
            <Views>
                <FelledCanopy
                    felled={felled}
                    scatter={scatter}
                    cleared={cleared}
                />
                {drawn.map((index) => {
                    const site = scatter.sites[index];
                    if (cleared.has(site.id)) return null;
                    const node = standing.get(site.id);
                    return node ? (
                        <SiteLook
                            key={site.id}
                            site={site}
                            entity={node.entity}
                        />
                    ) : null;
                })}
                <MineralRocks sites={rocks} healths={rockHealths} />
                <GatherReadout />
                <NodeResponses />
                <TakeResponses />
                <SwingClick
                    findAimed={findAimed}
                    findChosenSite={findChosenSite}
                    readPastReachNote={readClickPastReach}
                />
            </Views>
        </>
    );
}

/** A node's view at its site where the room sent its entity, memoized, so
 *  a walk that moves a node in or out of sight draws that node again and
 *  leaves the others be: the engine reads the entity drawn from it, so the
 *  prompt of the Interact the room gives the node stands on it, as any
 *  view's does, and the engine draws no view of its own for the node while
 *  it shows. A swing node's prompt is the game's own (`SwingNodePrompt`).
 *  Its look is drawn apart: a tree's by `GatherTrees`, at every distance,
 *  with its blaze, its fall and its stump, and a rock's by
 *  `MineralRocks`, in its stage. */
export const SiteLook = memo(function SiteLook({
    site,
    entity,
}: {
    site: PlacedSite;
    entity: EntityHandle;
}) {
    return (
        <group ref={useEntityRef(entity)} position={[site.x, site.y, site.z]}>
            <SwingNodePrompt site={site} entity={entity} />
        </group>
    );
});

//  The sites a click may swing at, gathered for each aim.
const aimCandidates: PlacedSite[] = [];
//  The stones near a click, and those of them past its reach.
const nearStones: PlacedSite[] = [];
const pastReach: PlacedSite[] = [];

/** The refusal a click at the air shows, with `tool` in hand and the feet
 *  at `feet`: for the stone of `stones` with health left that the
 *  crosshair's `ray` meets past the pick's reach, the reach where `tool`
 *  mines it and the right tool otherwise; null where it meets none. */
export function readPastReachNote(
    stones: Iterable<PlacedSite>,
    ray: Ray,
    feet: Vector3Like,
    tool: Tool | undefined,
    readHealth: (siteId: string) => number,
): GatherRefusal | null {
    pastReach.length = 0;
    for (const site of stones) {
        const health = readHealth(site.id);
        if (
            isStruckStone(site.kind) &&
            health > 0 &&
            !isStrikeInReach(site, health, feet)
        )
            pastReach.push(site);
    }
    const far = findAimedSite(pastReach, ray, { readHealth });
    return far ? readPastReachRefusal(tool, far.kind) : null;
}

/** What `findAimedSite` reads of each site, and how far it aims. */
export interface AimOptions {
    /** The health left at a site, whose aim pose a rock's hull stands in. */
    readHealth: (siteId: string) => number;
    /** A marked tree's trunk radius at a site, where the page knows it. */
    readTreeRadius?: (siteId: string) => number | undefined;
    /** Metres along the ray it aims within. */
    reach?: number;
}

/** The site of `candidates` the crosshair's `ray` meets first, or null: a
 *  rock by its aim pose's hull, never smaller than the half-mined block,
 *  and a tree by its trunk. */
export function findAimedSite(
    candidates: Iterable<PlacedSite>,
    ray: Ray,
    { readHealth, readTreeRadius, reach = aimReach }: AimOptions,
): PlacedSite | null {
    let best: PlacedSite | null = null;
    let nearest = reach;
    for (const site of candidates) {
        const along = site.rock
            ? measureHullAim(readAimPose(site.rock, readHealth(site.id)), ray)
            : measureAim(
                  ray,
                  site,
                  readAimRadius(site, readTreeRadius?.(site.id)),
              );
        if (along < nearest) {
            nearest = along;
            best = site;
        }
    }
    return best;
}

/** Metres from a tree's axis the crosshair's ray meets it within. */
function readAimRadius(site: PlacedSite, treeRadius: number | undefined) {
    switch (site.kind) {
        case NodeKind.MarkedTree:
            return treeRadius ?? 0.55;
        case NodeKind.Heartwood:
            return 0.9;
        default:
            return 0.5;
    }
}

/** Seconds a refusal stays on the player's readout. */
const refusalSeconds = 2;

/** The line the readout shows for each refusal it shows. */
export const refusalLines: Record<ShownRefusal, string> = {
    [GatherRefusal.SmallGrowth]: "Too small to fell",
    [GatherRefusal.OutOfReach]: "Too far: move closer",
    [GatherRefusal.NoTool]: "Take the right tool in hand",
    [GatherRefusal.WrongTool]:
        "The axe fells trees, the pick mines ore and sulfur",
    [GatherRefusal.Spent]: "Spent until dawn",
    [GatherRefusal.BagFull]: "Your bag is full",
    [GatherRefusal.Dropped]: "Your bag is full: the rest drops to the ground",
};

/** A refusal a readout may show, and seconds since it came. */
export interface RefusalNote {
    refusal: GatherRefusal;
    ageSeconds: number;
}

/** The refusal the readout shows of `notes`, the page's own and the
 *  room's: the newest shown one younger than `refusalSeconds`, or null. */
export function chooseShownRefusal(
    notes: readonly (RefusalNote | null)[],
): ShownRefusal | null {
    let newest: RefusalNote | null = null;
    for (const note of notes)
        if (
            note &&
            isShownRefusal(note.refusal) &&
            note.ageSeconds < refusalSeconds &&
            (!newest || note.ageSeconds < newest.ageSeconds)
        )
            newest = note;
    return newest && isShownRefusal(newest.refusal) ? newest.refusal : null;
}

/** The player's own gather: the last refusal and what each take put in
 *  the bag. No bar: a swing is one click, and the tree's shake, its
 *  chips and its knock say each hit landed. */
function GatherReadout() {
    const character = useCharacter() ?? null;
    const gather = useTrait(character, GatherTrait);
    const refusal = useWorldRead((world) =>
        //  The newest of the page's own answer, such as small growth's,
        //  and the room's, each aged on its own clock.
        character
            ? chooseShownRefusal([
                  readOwnRefusalNote(world, character),
                  gather?.refusal && gather.refusedAtSeconds !== null
                      ? {
                            refusal: gather.refusal,
                            ageSeconds: readSecondsSince(
                                character,
                                GatherTrait,
                                gather.refusedAtSeconds,
                            ),
                        }
                      : null,
              ])
            : null,
    );
    return (
        <Hud>
            <MaterialFeed />
            {refusal && (
                <Notice slot={Slot.Bottom}>{refusalLines[refusal]}</Notice>
            )}
        </Hud>
    );
}

type ShownRefusal = (typeof shownRefusals)[number];

function isShownRefusal(refusal: GatherRefusal): refusal is ShownRefusal {
    return (shownRefusals as readonly GatherRefusal[]).includes(refusal);
}
