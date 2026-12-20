import {
    addOrSetTrait,
    createAdded,
    createChanged,
    createQuery,
    createRemoved,
    cosine,
    Or,
    defineTargetRule,
    defineTrait,
    Reach,
    transact,
    defineEvent,
    definePrefab,
    destroy,
    emitEvent,
    defineSave,
    findCharacterPlayer,
    InteractedEvent,
    InteractTrait,
    isWithinInteractReach,
    readEach,
    readEvents,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    createSeededRandom,
    hash32,
    random,
    setTrait,
    sine,
    spawn,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type SetupWriter,
    type World,
    isEvery,
    onTraitAdd,
    onTraitChange,
    onTraitRemove,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { z } from "@spawnite/schema";
import { readHomeLevel } from "../group/group";
import { readGroundHeight } from "../night/ground";
import { readYieldCount } from "../pvp/yields";
import {
    cacheChestLift,
    isCacheTaken,
    PvpCacheTrait,
    readCacheTakenAt,
    readCacheWindowStart,
    writeCacheTakenAt,
} from "./cache";
import {
    readOpenerRing,
    rollPay,
    sitePay,
    type PaidRoll,
    type PaidStack,
    PayTier,
    type PayRing,
    type PayRow,
} from "./pay";
import {
    ChestRefusal,
    findLandmarkRecord,
    judgeCacheOpening,
    judgeCampChestOpening,
    LandmarkTrait,
    type LandmarkRecord,
} from "./record";
import {
    isGuardianSite,
    placeInYard,
    readLandmarkSites,
    SiteKind,
    type ClearChestSite,
    type GuardianSite,
    type PvpCacheSite,
} from "./sites";
import { LandmarkChestView } from "./LandmarkChestView";
import { faceAlong } from "./yardFit";

//  A site's chest on the room, which takes E and puts what its row of the
//  pay table rolls straight into the opener's bag, as Hunt's and Deep
//  Rock's crates do, with no window to take from. A camp's chest stands
//  from its clear to its guards' return, and a fort's and the Heart's from
//  its guardian's fall to its return. Each opens once for each player the
//  fight credited, a roll of the opener's own. The PvP zone's cache always
//  stands and is shared: the first opener of its half hour takes it.

/** Metres from a landmark's chest a body presses E on it within: the
 *  home chest's 3 m. */
export const landmarkChestReach = 3;

/** Whether the chest of landmark `id` holds something for the player
 *  behind `character`, as the room last judged it for that player: a
 *  share of a clear's chest, or, for the zone's cache, this half hour's
 *  standing untaken. The room's rule judges a press itself. */
export function isChestOffered(world: World, character: Entity, id: string) {
    if (isCacheId(world, id))
        return !isCacheTaken(readCacheTakenAt(world), readUnixSeconds(world));
    return (
        findCharacterPlayer(world, character)
            ?.get(CampChestOffersTrait)
            ?.sites.includes(id) ?? false
    );
}

/** Whether `id` names the zone's cache among `world`'s sites. */
function isCacheId(world: World, id: string) {
    return readLandmarkSites(world).some(
        (site) => site.id === id && site.kind === SiteKind.PvpCache,
    );
}

/** Who may press a landmark's chest: a player it holds something for. */
export const landmarkChestOpener = defineTargetRule(
    "landmarkChestOpener",
    (world, chest, candidate) =>
        isChestOffered(
            world,
            candidate,
            chest.get(LandmarkChestTrait)?.site ?? "",
        ),
);

/** On a landmark's chest, every page's: which landmark it is, so a page
 *  that holds no record still knows its chest. */
export const LandmarkChestTrait = defineTrait("landmarkChest", {
    site: "",
});

/** The cache chest's site, used to repair its page mark when that is lost. */
const SharedChestTrait = defineTrait(
    "sharedChest",
    { site: "" },
    { reach: Reach.Authority },
);

/** The zone's cache: its press and its look. A page holds it
 *  within the room's interest radius, as any prop. The map, the compass
 *  and the tracker read the landmark's site, and its record reaches the
 *  room alone. */
export const landmarkChestPrefab = definePrefab("landmarkChest", {
    traits: [
        SharedChestTrait,
        LandmarkChestTrait,
        InteractTrait({
            prompt: "Search the chest",
            radius: landmarkChestReach,
            targets: [landmarkChestOpener],
        }),
    ],
    view: LandmarkChestView,
});

/** What a site's chest told its opener: the stacks it gave and how its
 *  roll reads, or why it gave nothing and when it opens again. */
export interface ChestAnswer {
    stacks: readonly PaidStack[];
    tier: PayTier | "";
    refusal: ChestRefusal | "";
    opensAtSeconds: number;
}

/** A site chest's answer, emitted to its opener alone. */
export const ChestAnsweredEvent = defineEvent<ChestAnswer>(
    "landmarkChestAnswered",
    { stacks: [], tier: "", refusal: "", opensAtSeconds: 0 },
);

const chests = createQuery(SharedChestTrait, TransformTrait);
const records = createQuery(LandmarkTrait);

/** The chest of the landmark `id` in `world`, or null. */
export function findLandmarkChest(world: World, id: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, chests, ([record], chest) => {
        if (record.site === id) found = chest;
    });
    if (found) return found;
    const legacy = findLandmarkRecord(world, id);
    return legacy?.has(TransformTrait) ? legacy : null;
}

//  Each world the chests system keeps, and whether a write it reads came
//  since its last pass. A world with none, such as a room's continue in a
//  fresh world, takes a pass on its first step.
const keepings = new WeakMap<World, { isChanged: boolean }>();

//  A pose a write added, set or took off a landmark: koota's tracker filters by
//  the landmark as the write lands, where a listener would run for every
//  pose the world writes.
const Changed = createChanged();
const Removed = createRemoved();
const Added = createAdded();
const poseWatch = createQuery(
    Or(Added(TransformTrait), Changed(TransformTrait), Removed(TransformTrait)),
    SharedChestTrait,
);

//  Whether the pose watch heard a write this step, set by `notePose`.
let isPoseWritten = false;
const notePose = () => {
    isPoseWritten = true;
};

/** Has the chests system hear each write to what it reads in `world`: a
 *  chest's record, its landmark and the cache's mark, each added, set or
 *  taken off, a destroy and a checkpoint's restore among them, and a
 *  clear chest's record, which a load brings back naming no landmark. A plugin's
 *  setup calls it and returns what it answers, which stops the listeners. */
export function watchLandmarkChests(
    world: World,
    writer: SetupWriter,
): () => void {
    //  A world set up again, as after its reset, takes a pass on its
    //  first step, whatever its last setup kept.
    keepings.delete(world);
    const note = () => {
        const keeping = keepings.get(world);
        if (keeping) keeping.isChanged = true;
    };
    const stops = [
        SharedChestTrait,
        LandmarkChestTrait,
        PvpCacheTrait,
        CampChestTrait,
        LandmarkTrait,
    ].flatMap((trait) => [
        onTraitAdd(writer, trait, note),
        onTraitChange(world, trait, note),
        onTraitRemove(world, trait, note),
    ]);
    return () => {
        for (const stop of stops) stop();
    };
}

//  ponytail: a write that moves a chest in place, such as `teleport`,
//  reaches neither a listener nor koota's tracker, and nothing but this
//  system moves a chest; the engine's change versions would let the
//  watch hear it.
/** Stands the cache's chest as `standLandmarkChests` does, on a world's
 *  first step and after a write to what it reads, so a step where it
 *  stands visits no site and no landmark, and drops each daily chest an
 *  older save brought back. */
export function keepLandmarkChests(
    step: AuthoritativeStep,
    { caches: sites, isFallOver }: Pick<ChestSites, "caches" | "isFallOver">,
) {
    const world = step.world;
    isPoseWritten = false;
    //  Read every step, so its window empties.
    readEach(world, poseWatch, notePose);
    const keeping = keepings.get(world);
    if (keeping && !keeping.isChanged && !isPoseWritten) return;
    standLandmarkChests(step, sites);
    nameClearChests(step, isFallOver);
    dropDailyChests(step, sites);
    //  Its own writes reach the listeners once the system returns, so a
    //  pass that wrote takes one more, which writes nothing.
    keepings.set(world, { isChanged: false });
}

//  Each chest site `standLandmarkChests` visited in this process: each
//  visit walks every landmark entity.
let chestSiteVisits = 0;

/** How many chest sites `standLandmarkChests` has visited in this process,
 *  for a test of what a still step costs. */
export function readChestSiteVisits() {
    return chestSiteVisits;
}

/** Stands each of `sites`' chests the world does not hold yet, such as on
 *  a new world, at its spot on the ground; one a restart brought back
 *  stays, its record whole, and moves to its spot if it stood elsewhere. */
export function standLandmarkChests(
    step: AuthoritativeStep,
    sites: readonly PvpCacheSite[],
) {
    for (const site of sites) {
        chestSiteVisits++;
        const recordHolder = findLandmarkRecord(step.world, site.id);
        const record = recordHolder?.get(LandmarkTrait);
        const takenAt = record?.openings.at(-1)?.atSeconds ?? -1;
        let kept = findLandmarkChest(step.world, site.id);
        if (
            !recordHolder ||
            recordHolder.has(TransformTrait) ||
            recordHolder.has(InteractTrait)
        ) {
            spawn(step, {
                traits: [
                    LandmarkTrait(
                        record
                            ? copyRecord(record)
                            : {
                                  id: site.id,
                                  openings: [],
                                  windowSeconds: -1,
                                  seed: 0,
                                  cacheGuardFalls: [],
                              },
                    ),
                ],
            });
            // A saved V2 chest can still carry its record on the prop.
            if (recordHolder) {
                if (kept === recordHolder) kept = null;
                destroy(step, recordHolder);
            }
        }
        if (readCacheTakenAt(step.world) !== takenAt)
            writeCacheTakenAt(step, takenAt);
        //  A chest a restart brought back names its landmark again.
        if (kept && kept.get(LandmarkChestTrait)?.site !== site.id)
            addOrSetTrait(step, kept, LandmarkChestTrait, { site: site.id });
        const at = placeInYard(site, site.chest);
        const y = readGroundHeight(step.world, at.x, at.z) + cacheChestLift;
        if (kept) {
            //  An older save can put the chest on the ground below its plinth.
            const from = kept.get(TransformTrait)?.position;
            if (
                from &&
                Math.hypot(from.x - at.x, from.y - y, from.z - at.z) > 0.05
            )
                teleport(step, kept, {
                    position: {
                        x: at.x,
                        y,
                        z: at.z,
                    },
                });
            continue;
        }
        spawn(step, landmarkChestPrefab, {
            position: [at.x, y, at.z],
            traits: [
                SharedChestTrait({ site: site.id }),
                LandmarkChestTrait({ site: site.id }),
            ],
        });
    }
}

/** Names each fort's and the Heart's chest a restart brought back after
 *  its site again, so its press and its look find it. Drops a camp's,
 *  whose guards a restart stands again, so its clear is over, one past
 *  its guardian's return, and one that names no site. A chest a restart
 *  brought back names no landmark yet. A fort's moves to its spot. */
function nameClearChests(step: AuthoritativeStep, isFallOver: IsFallOver) {
    const restored: [Entity, string][] = [];
    readEach(step.world, campChests, ([chest], entity) => {
        if (!chest.site || entity.get(LandmarkChestTrait)?.site !== chest.site)
            restored.push([entity, chest.site]);
    });
    for (const [entity, id] of restored) {
        const site = readLandmarkSites(step.world).find(
            (each) => each.id === id,
        );
        if (!site || !isGuardianSite(site) || isFallOver(step.world, site)) {
            destroy(step, entity);
            continue;
        }
        addOrSetTrait(step, entity, LandmarkChestTrait, { site: id });
        //  At its site's spot now, wherever an earlier build stood it, so
        //  its share is read where it is opened.
        const at = placeInYard(site, site.chest);
        const halfYaw = readChestYaw(site) / 2;
        teleport(step, entity, {
            position: {
                x: at.x,
                y: readGroundHeight(step.world, at.x, at.z),
                z: at.z,
            },
            rotation: { x: 0, y: sine(halfYaw), z: 0, w: cosine(halfYaw) },
        });
    }
}

/** Destroys each saved chest that is not one of `sites`' caches: a fort's,
 *  the Heart's or a working's daily chest, which a world saved before its
 *  daily lock went brings back with its record. */
function dropDailyChests(
    step: AuthoritativeStep,
    sites: readonly PvpCacheSite[],
) {
    const dropped: Entity[] = [];
    readEach(step.world, records, ([record], holder) => {
        if (!sites.some((site) => site.id === record.id)) dropped.push(holder);
    });
    for (const chest of dropped) destroy(step, chest);
}

/** What an answer says where it gave nothing or what it gave. */
const emptyAnswer: ChestAnswer = {
    stacks: [],
    tier: "",
    refusal: "",
    opensAtSeconds: 0,
};

/** Answers each press on a site's chest this step: the rule judges it,
 *  what it gives goes in the opener's bag whole or not at all, and the
 *  opener alone hears the answer. The cache's first opener in a step
 *  takes it, and every later one that step reads the record that take
 *  wrote. */
export function openLandmarkChests(
    step: AuthoritativeStep,
    { caches, clearSites, isFallOver }: ChestSites,
) {
    for (const { entity, record: press } of readEvents(step, InteractedEvent)) {
        const by = press.by;
        if (!entity?.isAlive() || !by) continue;
        if (entity.has(CampChestTrait)) {
            openCampChest(step, {
                chest: entity,
                by,
                sites: clearSites,
                isFallOver,
            });
            continue;
        }
        if (entity.has(SharedChestTrait))
            openCache(step, { chest: entity, by, sites: caches });
    }
}

/** Answers one press on the zone's cache: the first opener of its half
 *  hour takes its sum and its three draws, rolled from the seed its record
 *  keeps for the half hour, through the opener's level's table. A full bag
 *  is refused and leaves the same prize, and the zone never scales it. */
function openCache(
    step: AuthoritativeStep,
    { chest, by, sites }: ChestPress<PvpCacheSite>,
) {
    const site = sites.find(
        (each) => each.id === chest.get(SharedChestTrait)?.site,
    );
    if (!site || !isWithinInteractReach(step.world, chest, by)) return;
    const holder = findLandmarkRecord(step.world, site.id);
    const record = holder?.get(LandmarkTrait);
    const player = findCharacterPlayer(step.world, by);
    if (!holder || !record || !player) return;
    const tell = (answer: Partial<ChestAnswer>) =>
        emitEvent(
            step,
            ChestAnsweredEvent,
            { ...emptyAnswer, ...answer },
            { entity: chest, to: player },
        );
    const playerId = readPlayerId(player);
    const nowSeconds = readUnixSeconds(step);
    const judged = judgeCacheOpening(record, { player: playerId, nowSeconds });
    if ("refusal" in judged) {
        tell(judged);
        return;
    }
    //  The half hour's seed is drawn once and kept, outside the take, so a
    //  refused claim and a restart read the same draws.
    const windowSeconds = readCacheWindowStart(nowSeconds);
    let seed = record.seed;
    if (record.windowSeconds !== windowSeconds) {
        seed = Math.floor(random(step) * 2 ** 32);
        setTrait(step, holder, LandmarkTrait, {
            ...copyRecord(record),
            windowSeconds,
            seed,
        });
    }
    const level = readHomeLevel(step.world, playerId);
    const { stacks, tier } = rollPay(
        sitePay.cache,
        { ring: readOpenerRing(level), level },
        createSeededRandom(seed),
    );
    const isTaken = transact(step, () => {
        giveAll(step, by, stacks);
        setTrait(step, holder, LandmarkTrait, {
            ...copyRecord(judged.record),
            windowSeconds,
            seed,
        });
        writeCacheTakenAt(step, nowSeconds);
        countCacheClaim(step, player);
    }).isApplied;
    tell(isTaken ? { stacks, tier } : { refusal: ChestRefusal.BagFull });
}

/** Puts every stack of `stacks` in `by`'s bag, or throws where one does
 *  not fit whole, which a transaction around it rolls back. */
function giveAll(
    step: AuthoritativeStep,
    by: Entity,
    stacks: readonly { item: string; count: number }[],
) {
    for (const stack of stacks)
        if (addItem(step, by, stack) < stack.count) throw new Error("bag-full");
}

/** A record's copy, its lists fresh, as a trait's write keeps it. */
function copyRecord(record: LandmarkRecord): LandmarkRecord {
    return {
        ...record,
        openings: record.openings.map((each) => ({ ...each })),
        ...(record.cacheGuardFalls && {
            cacheGuardFalls: [...record.cacheGuardFalls],
        }),
    };
}

/** On a player, the room's and that player's page alone: how many times
 *  the player took the zone's cache in this world, counted at each claim
 *  toward the zone's earned looks. */
export const CacheClaimsTrait = defineTrait(
    "cacheClaims",
    { count: 0 },
    { reach: Reach.Owner, types: { count: "uint16" } },
);

/** Counts one claim of the cache on `player`. */
function countCacheClaim(step: AuthoritativeStep, player: Entity) {
    const count = (player.get(CacheClaimsTrait)?.count ?? 0) + 1;
    addOrSetTrait(step, player, CacheClaimsTrait, { count });
}

/** The player's cache claims in the player's record in each world. The
 *  game lists it on `defineGame`'s `playerSaves`. */
export const cacheClaimsSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: 1,
    schema: z.object({ count: z.int().check(z.nonnegative()) }),
    read: ({ player }) => ({
        count: player.get(CacheClaimsTrait)?.count ?? 0,
    }),
    restore: ({ writer, player }, saved) => {
        if (saved.count > 0)
            addOrSetTrait(writer, player, CacheClaimsTrait, saved);
    },
});

/** On a camp's or a fort's chest, the room's alone: its site, who its
 *  fight credited, who took a share this clear, and the seed each
 *  opener's roll is drawn from, so a refused press leaves the same prize.
 *  Saved, so a restart keeps a fort's and the Heart's shares until its
 *  guardian is due back, and drops a camp's, whose guards it stands
 *  again. */
export const CampChestTrait = defineTrait(
    "clearChest",
    () => ({
        site: "",
        credited: [] as string[],
        opened: [] as string[],
        seed: 0,
    }),
    { reach: Reach.Authority, types: { seed: "uint32" } },
);

/** Whether the fall a fort's or the Heart's chest stands for is over: the
 *  guardian's own rule (`guardian.ts`), passed in since that module
 *  stands these chests. */
export type IsFallOver = (world: World, site: GuardianSite) => boolean;

/** One press on a chest: who pressed it and the sites it may belong to. */
interface ChestPress<Site> {
    chest: Entity;
    by: Entity;
    sites: readonly Site[];
}

/** The sites the chest systems serve, and the fall rule they read. */
export interface ChestSites {
    caches: readonly PvpCacheSite[];
    clearSites: readonly ClearChestSite[];
    isFallOver: IsFallOver;
}

/** Each standing camp's and fort's chest in the world's. The game lists
 *  it on `defineGame`'s `worldSaves`, under `clearChests`. */
export const clearChestSave = defineSave({
    scopes: ["world"],
    each: CampChestTrait,
    version: 1,
});

/** On a player, the room's and that player's page alone: the camp and
 *  fort chests that hold a share for the player, so the page draws the
 *  rest open and offers no press on them. */
export const CampChestOffersTrait = defineTrait(
    "clearChestOffers",
    () => ({ sites: [] as string[] }),
    { reach: Reach.Owner },
);

/** A camp's or a fort's chest: its fight's record, its press and the
 *  landmark chest's look. */
export const campChestPrefab = definePrefab("clearChest", {
    traits: [
        CampChestTrait,
        LandmarkChestTrait,
        InteractTrait({
            prompt: "Search the chest",
            radius: landmarkChestReach,
            targets: [landmarkChestOpener],
        }),
    ],
    view: LandmarkChestView,
});

const campChests = createQuery(CampChestTrait);

/** The standing chest of the camp or fort `id`, or null. */
export function findCampChest(world: World, id: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, campChests, ([chest], entity) => {
        if (chest.site === id) found = entity;
    });
    return found;
}

/** A fort's strongbox and the Heart's chest face the gate before and
 *  after the guardian falls; the Heart's opens out of the hollow's mouth. */
export function readChestYaw(site: ClearChestSite) {
    return site.kind === SiteKind.WatchFort || site.kind === SiteKind.Heart
        ? faceAlong(site.gateBearing)
        : 0;
}

/** Stands `site`'s chest at its spot for its clear, holding a share for
 *  each of `credited`, with a seed from the room's stream, and tells each
 *  credited player's page. */
export function standCampChest(
    step: AuthoritativeStep,
    site: ClearChestSite,
    credited: readonly string[],
) {
    const kept = findCampChest(step.world, site.id);
    if (kept) destroy(step, kept);
    const at = placeInYard(site, site.chest);
    spawn(step, campChestPrefab, {
        position: [at.x, readGroundHeight(step.world, at.x, at.z), at.z],
        rotation: [0, readChestYaw(site), 0],
        traits: [
            CampChestTrait({
                site: site.id,
                credited: [...credited],
                opened: [],
                seed: Math.floor(random(step) * 2 ** 32),
            }),
            LandmarkChestTrait({ site: site.id }),
        ],
    });
    keepCampOffers(step);
}

/** Takes away the chest of the camp or fort `id` at its guards' or its
 *  guardian's return, its shares untaken or not. */
export function removeCampChest(step: AuthoritativeStep, id: string) {
    const chest = findCampChest(step.world, id);
    if (!chest) return;
    destroy(step, chest);
    keepCampOffers(step);
}

/** Seconds between two passes of `keepChestOffers`. */
const offerSeconds = 1;

/** Keeps on each online player the clear chests that hold a share for the
 *  player, once a second, so a player who joins or rejoins draws them as
 *  the room judges them. */
export function keepChestOffers(step: AuthoritativeStep) {
    if (isEvery(step, offerSeconds)) keepCampOffers(step);
}

/** Keeps on each online player the camp and fort chests that hold a share
 *  for the player, from the chests' records, written on a change. */
function keepCampOffers(step: AuthoritativeStep) {
    const standing: {
        site: string;
        credited: readonly string[];
        opened: readonly string[];
    }[] = [];
    readEach(step.world, campChests, ([chest], entity) => {
        if (entity.isAlive())
            standing.push({
                site: chest.site,
                credited: [...chest.credited],
                opened: [...chest.opened],
            });
    });
    for (const player of readPlayers(step.world)) {
        const playerId = readPlayerId(player);
        const sites = standing
            .filter(
                (chest) =>
                    chest.credited.includes(playerId) &&
                    !chest.opened.includes(playerId),
            )
            .map((chest) => chest.site);
        const kept = player.get(CampChestOffersTrait)?.sites;
        if (
            kept &&
            kept.length === sites.length &&
            kept.every((each, index) => each === sites[index])
        )
            continue;
        if (!kept && sites.length === 0) continue;
        addOrSetTrait(step, player, CampChestOffersTrait, { sites });
    }
}

/** The row of the pay table `site`'s chest pays by: a camp's by its ring,
 *  a fort's and the Heart's as a fort of its ring. */
function readClearRow(site: ClearChestSite): PayRow {
    const ring = site.band as PayRing;
    return site.kind === SiteKind.BurntCamp
        ? sitePay.camp[ring]
        : sitePay.fort[ring];
}

/** What `playerId` takes from the clear chest of `site` whose seed is
 *  `seed`: the row rolled from the seed and the player's id, then each
 *  material scaled where the chest stands in the PvP zone, from the same
 *  stream, so a refused press rolls the same again. */
export function readCampChestShare(
    world: World,
    site: ClearChestSite,
    seed: number,
    playerId: string,
): PaidRoll {
    const draw = createSeededRandom(hash32(`${seed}:${playerId}`));
    const level = readHomeLevel(world, playerId);
    const rolled = rollPay(
        readClearRow(site),
        { ring: site.band, level },
        draw,
    );
    const at = placeInYard(site, site.chest);
    return {
        tier: rolled.tier,
        stacks: rolled.stacks.map(({ item, count }) => ({
            item,
            count: readYieldCount(at, item, count, draw()),
        })),
    };
}

/** Answers one press on a camp's or a fort's chest: a credited player who
 *  has not taken a share this clear takes the player's own roll, which
 *  goes into the bag whole or not at all. The opener alone hears the
 *  answer. */
function openCampChest(
    step: AuthoritativeStep,
    {
        chest,
        by,
        sites,
        isFallOver,
    }: ChestPress<ClearChestSite> & Pick<ChestSites, "isFallOver">,
) {
    const record = chest.get(CampChestTrait);
    if (!record) return;
    const site = sites.find((each) => each.id === record.site);
    //  A press can land before this pass of the guardians takes it away.
    if (site && isGuardianSite(site) && isFallOver(step.world, site)) {
        removeCampChest(step, record.site);
        return;
    }
    if (!isWithinInteractReach(step.world, chest, by)) return;
    const player = findCharacterPlayer(step.world, by);
    if (!site || !player) return;
    const tell = (answer: Partial<ChestAnswer>) =>
        emitEvent(
            step,
            ChestAnsweredEvent,
            { ...emptyAnswer, ...answer },
            { entity: chest, to: player },
        );
    const playerId = readPlayerId(player);
    const judged = judgeCampChestOpening(record, playerId);
    if ("refusal" in judged) {
        tell({ refusal: judged.refusal });
        return;
    }
    const { stacks, tier } = readCampChestShare(
        step.world,
        site,
        record.seed,
        playerId,
    );
    const isTaken = transact(step, () => {
        giveAll(step, by, stacks);
        setTrait(step, chest, CampChestTrait, {
            site: record.site,
            credited: [...record.credited],
            opened: judged.opened,
            seed: record.seed,
        });
    }).isApplied;
    if (!isTaken) {
        tell({ refusal: ChestRefusal.BagFull });
        return;
    }
    keepCampOffers(step);
    tell({ stacks, tier });
}
