import {
    box,
    CoreLayers,
    createQuery,
    defineCommand,
    definePlugin,
    definePrefab,
    defineSystem,
    entity,
    integer,
    number,
    oneOf,
    pageAction,
    Phase,
    readPlayerId,
    readEach,
    findCharacter,
    anchorIfPresent,
    TransformTrait,
    readUnixSeconds,
    Refusal,
    Relevance,
    spawn,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    addFuel,
    FeedRefusal,
    findGroupLanternAround,
    LanternTrait,
    readTankSeconds,
} from "./lantern";
import { judgePlanting, LanternRefusal } from "./claims";
import { findPlayerGroup, GroupLogKind, GroupTrait } from "../group/group";
import { addGroupLog } from "../group/membership";
import { inventory } from "@spawnite/engine/inventory";
import {
    dropOrphanedPacks,
    keepCrates,
    openPressedCrates,
    packDryHomes,
    packHome,
    PackRefusal,
    PackTrigger,
    standCrate,
} from "./pack";
import { packForRoom, packHomesForRoom } from "./roomPack";
import { findGroupHome } from "./lantern";
import { findOrFoundGroup } from "../group/membership";
import {
    BenchItem,
    BenchRefusal,
    findCraftRefusal,
    readBenchUnlock,
    readCost,
} from "./bench";
import {
    addCraftOrder,
    cancelCraftOrder,
    CancelCraftRefusal,
    craftBatchesMost,
    craftOrdersMost,
    craftQueueSave,
    madeAnywhere,
    runCraftQueues,
} from "./craftQueue";
import { findOrderTable, TableRead } from "../home/tables";
import { addTableOrder, cancelTableOrder } from "../home/tableWork";
import {
    paidFields,
    readMaterials,
    takeMaterials,
} from "../gathering/materials";
import { Material } from "../gathering/resources";
import { readStandingCommands } from "../deep/downed";
import { refuseWhileHealing, HealRefusal } from "../deep/heals";
import { SiegeTrait } from "../night/siege";
import { behaviours } from "@spawnite/engine/behaviours";
import { LanternsView } from "./LanternsView";
import { answerLanternPresses, keepLanternPrompts } from "./lanternOpen";
import { LanternView } from "./LanternView";

//  The lanterns: a player plants one with a command the room answers, the
//  ghost on the player's page judged by the same function first, as the
//  engine's building() does. A player in no group founds a group of one by
//  planting its home, and a group's leader plants its home again once its
//  land returned. A new home comes at the group's level with a full tank.
//  A group plants one lantern: a second is refused while its home stands.

/** One lantern on the ground: a post with its lamp, which every page holds
 *  wherever its player stands, since the night and the claim map read
 *  every light. Its body stops characters and is never cover: the
 *  defender stands beside it while the night's creatures ring it, so a
 *  shot or a sight line past it passes. */
export const lanternPrefab = definePrefab("lantern", {
    traits: [LanternTrait],
    view: LanternView,
    relevance: Relevance.Always,
    collider: {
        shape: box({ size: [0.4, 2, 0.4] }),
        offset: [0, 1, 0],
        collisionLayer: CoreLayers.noCover,
    },
});

/** Metres the plant command's point may reach from the map's middle. */
const mostMetres = 2_000;

/** Why a planting is refused: the plant command's, and the playtest's plant. */
export const plantRefusals = [
    LanternRefusal.OutsideLine,
    LanternRefusal.MapEdge,
    LanternRefusal.InPlaza,
    LanternRefusal.NearRoad,
    LanternRefusal.NearArrival,
    LanternRefusal.OthersLand,
    LanternRefusal.HomeExists,
    LanternRefusal.LeaderHere,
    LanternRefusal.Marked,
    LanternRefusal.NoGround,
    LanternRefusal.Steep,
    LanternRefusal.InWater,
    Refusal.OutOfRange,
    Refusal.Downed,
    HealRefusal.Using,
] as const;

/** Plants `player`'s home lantern on the ground at `x`, `z`, as the room
 *  does for the plant command: judged, then spawned full at its group's
 *  level. A player in no group founds a group of one with its home.
 *  Answers the lantern, or the refusal. */
export function plantLantern(
    step: AuthoritativeStep,
    player: PlayerEntity,
    x: number,
    z: number,
): { lantern: Entity } | { refusal: (typeof plantRefusals)[number] } {
    const judged = judgePlanting(step.world, { player, x, z });
    if (judged.refusal !== null) return { refusal: judged.refusal };
    const planter = readPlayerId(player);
    const nowSeconds = readUnixSeconds(step);
    //  A player in no group who left a home of one goes back to it, so its
    //  packed lantern is what they plant.
    const group = findOrFoundGroup(step, player, nowSeconds);
    const lantern = spawnLantern(step, {
        group,
        planter,
        position: [x, judged.y, z],
        nowSeconds,
    });
    standCrate(
        step,
        group,
        lantern,
        findCharacter(step.world, player)?.get(TransformTrait)?.position ??
            null,
    );
    addGroupLog(step, group, {
        atSeconds: nowSeconds,
        kind: GroupLogKind.HomePlanted,
        player: planter,
        by: planter,
    });
    return { lantern };
}

const packRefusals = [
    PackRefusal.NoHome,
    PackRefusal.Lit,
    PackRefusal.NightCalled,
    PackRefusal.MemberDowned,
    PackRefusal.UnreadableHome,
    Refusal.Downed,
] as const;

function takePacks(step: AuthoritativeStep) {
    for (const command of readStandingCommands(step, lanterns.commands.pack)) {
        const player = readPlayerId(command.player);
        const group = findPlayerGroup(step.world, player);
        const home = group && findGroupHome(step.world, group);
        const packed = home
            ? packHome(step, home, PackTrigger.ByHand, player)
            : { refusal: PackRefusal.NoHome };
        if ("refusal" in packed) {
            //  The presence guards bind the room's own packs alone.
            command.refuse(packed.refusal as (typeof packRefusals)[number]);
        } else command.accept();
    }
}

/** What `spawnLantern` takes. */
export interface SpawnLanternOptions {
    group: Entity;
    /** The planter's id; empty for a fixture a scene places. */
    planter: string;
    /** Where its foot stands. */
    position: readonly [number, number, number];
    /** Unix seconds now: its tank comes full from here. */
    nowSeconds: number;
}

/** Spawns `group`'s lantern full at the group's level: the one spawn every
 *  planting, fixture and test makes. */
export function spawnLantern(
    writer: Authority,
    { group, planter, position, nowSeconds }: SpawnLanternOptions,
): Entity {
    const level = group.get(GroupTrait)?.level;
    if (level === undefined)
        throw new Error("spawnLantern: the group entity holds no group.");
    return spawn(writer, lanternPrefab, {
        position: [...position],
        traits: [
            LanternTrait({
                group,
                emptyAtSeconds: nowSeconds + readTankSeconds(level),
                planter,
            }),
        ],
    });
}

//  The groups whose home a plant this step put down, so a second plant
//  of the same packed lantern in the step is refused as its home.
//  Scratch, emptied each step.
const plantedHomes = new Set<Entity>();

function takePlantCommands(step: AuthoritativeStep) {
    plantedHomes.clear();
    for (const command of readStandingCommands(step, lanterns.commands.plant)) {
        const planter = findCharacter(step.world, command.player);
        if (refuseWhileHealing(command, planter)) continue;
        const { x, z } = command.payload;
        const group = findPlayerGroup(step.world, readPlayerId(command.player));
        if (group && plantedHomes.has(group)) {
            command.refuse(LanternRefusal.HomeExists);
            continue;
        }
        const homeless = group !== null && !findGroupHome(step.world, group);
        const result = plantLantern(step, command.player, x, z);
        if ("refusal" in result) command.refuse(result.refusal);
        else {
            if (homeless) plantedHomes.add(group);
            command.accept({ lantern: result.lantern });
            //  In the planting's step, so a newcomer finds ground.
            packForRoom(step);
        }
    }
    plantedHomes.clear();
}

const craftRefusals = [
    BenchRefusal.Locked,
    BenchRefusal.NoBench,
    BenchRefusal.HomeGone,
    BenchRefusal.TableNoCover,
    BenchRefusal.TableNotBack,
    BenchRefusal.TableTier,
    BenchRefusal.QueueFull,
    BenchRefusal.OneAtATime,
    BenchRefusal.NotEnough,
    BenchRefusal.NoGunToRefit,
    BenchRefusal.NoToolToRefit,
    Refusal.Downed,
] as const;

/** Queues each craft a player asks for, its inputs taken now: what is made
 *  anywhere on the player's own queue, as `craftQueue.ts` runs it, and the
 *  rest at the crafting table, where it waits to be taken, as
 *  `home/tableWork.ts` does. */
function takeCrafts(step: AuthoritativeStep) {
    for (const command of readStandingCommands(step, lanterns.commands.craft)) {
        const { item, count } = command.payload;
        const refusal = findCraftRefusal(
            step.world,
            command.player,
            item,
            count,
        );
        if (refusal) {
            command.refuse(refusal);
            continue;
        }
        const { count: made, trades } = readBenchUnlock(item);
        const order = {
            item,
            count,
            made,
            cost: readCost(item),
            ...(trades && { trades }),
        };
        const table = madeAnywhere.has(item)
            ? null
            : findOrderTable(step.world, command.player, TableRead.Fresh);
        const isQueued = table
            ? addTableOrder(step, command.player, table.entity, order)
            : addCraftOrder(step, command.player, order);
        if (isQueued) command.accept(isQueued);
        else command.refuse(BenchRefusal.NotEnough);
    }
}

const cancelCraftRefusals = [
    CancelCraftRefusal.NoOrder,
    CancelCraftRefusal.BagFull,
    CancelCraftRefusal.NotYours,
    Refusal.Downed,
] as const;

function takeCraftCancels(step: AuthoritativeStep) {
    for (const command of readStandingCommands(step, [
        lanterns.commands.cancelCraft,
        lanterns.commands.cancelTableCraft,
    ])) {
        const { order } = command.payload;
        const refusal =
            command.key === "cancelTableCraft"
                ? cancelTableOrder(step, command.player, order)
                : cancelCraftOrder(step, command.player, order);
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
}

const feedRefusals = [
    FeedRefusal.NoLantern,
    FeedRefusal.NoEmbers,
    FeedRefusal.Full,
    FeedRefusal.NightCalled,
    Refusal.Downed,
] as const;

const sieges = createQuery(SiegeTrait);

/** Whether a night is called at `lantern` and not settled yet, on the
 *  room or a page: its tank's clock stands from the bell to the night's
 *  end, so a feed waits for the end. */
export function isWardNightCalled(world: World, lantern: Entity) {
    let isCalled = false;
    readEach(world, sieges, ([siege]) => {
        if (siege.lantern === lantern && !siege.isSettled) isCalled = true;
    });
    return isCalled;
}

/** The most embers a feed names: more than any tank takes. */
const mostFeedEmbers = 64;

function takeFeeds(step: AuthoritativeStep) {
    for (const command of readStandingCommands(step, lanterns.commands.feed)) {
        const lantern = findGroupLanternAround(step.world, command.player);
        const offered = command.payload.lantern;
        if (!lantern || (offered && lantern.entity !== offered)) {
            command.refuse(FeedRefusal.NoLantern);
            continue;
        }
        if (isWardNightCalled(step.world, lantern.entity)) {
            command.refuse(FeedRefusal.NightCalled);
            continue;
        }
        const held = readMaterials(step.world, command.player)[Material.Ember];
        if (held === 0) {
            command.refuse(FeedRefusal.NoEmbers);
            continue;
        }
        const taken = addFuel(
            step,
            lantern.entity,
            Math.min(held, command.payload.embers),
            readUnixSeconds(step),
        );
        if (taken === 0) command.refuse(FeedRefusal.Full);
        else {
            const paid = takeMaterials(step, command.player, {
                [Material.Ember]: taken,
            });
            command.accept(paid || { carried: 0, banked: taken });
        }
    }
}

/** Last Light's lanterns: planting, judged on the page for the ghost and
 *  on the room for the command; the lantern's look; the plant tool. */
export const lanterns = definePlugin(() => ({
    name: "lanterns",
    description:
        "Lanterns a player plants anywhere inside the line, each holding its land, its light, its level and its fuel.",
    requires: [inventory],
    commands: {
        /** Queues `count` batches of `item`, taking every batch's inputs
         *  now: on the player's own queue where it is made anywhere, else
         *  at the crafting table the player has open or stands at. */
        craft: defineCommand(
            { item: oneOf(BenchItem), count: integer(1, craftBatchesMost) },
            {
                refusals: craftRefusals,
                returns: paidFields,
                perSecond: 4,
                burst: 4,
            },
        ),
        /** Takes the order of id `order` off the player's queue and gives
         *  back the inputs of every batch it had not made. */
        cancelCraft: defineCommand(
            { order: integer(1, 2 ** 31 - 1) },
            { refusals: cancelCraftRefusals, perSecond: 4, burst: 4 },
        ),
        /** The same for an order the player placed at the crafting table
         *  they have open. */
        cancelTableCraft: defineCommand(
            { order: integer(1, 2 ** 31 - 1) },
            { refusals: cancelCraftRefusals, perSecond: 4, burst: 4 },
        ),
        /** Feeds `embers` the player carries or banked, the carried first,
         *  or as many as its tank takes, to
         *  the nearest lantern of the group the player stands in the light
         *  of: never more than the page offered, nor another lantern than
         *  the one it named. A bench's bot names none. */
        feed: defineCommand(
            {
                lantern: entity({ optional: true }),
                embers: integer(1, mostFeedEmbers),
            },
            {
                refusals: feedRefusals,
                returns: paidFields,
                perSecond: 2,
                burst: 2,
            },
        ),
        plant: defineCommand(
            {
                x: number(-mostMetres, mostMetres),
                z: number(-mostMetres, mostMetres),
            },
            {
                refusals: plantRefusals,
                returns: { lantern: entity() },
                perSecond: 2,
                burst: 2,
            },
        ),
        /** Packs the player's group's dry home into its lantern, as a
         *  member asks from the lantern's window. */
        pack: defineCommand(
            {},
            { refusals: packRefusals, perSecond: 2, burst: 2 },
        ),
    },
    actions: {
        plant: pageAction({
            keys: ["KeyL"],
            touch: { label: "Plant" },
            description: "Takes the lantern out to plant it, or puts it away.",
        }),
        place: pageAction({
            //  No key: a left click places, as building()'s place does, and
            //  Enter stays the text chat's.
            keys: [],
            touch: { label: "Place" },
            description: "Plants the lantern where its ghost stands.",
        }),
        open: pageAction({
            //  A keyboard opens it with the interact key, as a chest.
            keys: [],
            touch: { label: "Lantern" },
            description:
                "Opens the lantern in reach: its night, its fuel and its bench.",
        }),
        map: pageAction({
            keys: ["KeyM"],
            touch: { label: "Map" },
            description:
                "Opens the valley's map: the forest's edge, the Deep's depths, every lantern's light and land, the roads and the lanterns under attack.",
        }),
        ladder: pageAction({
            keys: ["KeyU"],
            description:
                "Opens the lantern's 12 levels: what each asks and what it gives.",
        }),
        cancel: pageAction({
            keys: ["KeyX"],
            touch: { label: "Cancel" },
            description: "Puts the lantern away without planting it.",
        }),
    },
    systems: [
        defineSystem({
            name: "takePlants",
            phase: Phase.Rules,
            description:
                "Plants each lantern a player asks for where the ground, the reach and the other lands allow.",
            answers: ["plant"],
            run: takePlantCommands,
        }),
        defineSystem({
            name: "takePacks",
            phase: Phase.Rules,
            description:
                "Packs each dry home a member asks for into its lantern, with every piece's materials and every chest's and the kiln's items.",
            answers: ["pack"],
            run: takePacks,
        }),
        defineSystem({
            name: "packDryHomes",
            phase: Phase.Rules,
            description:
                "Packs each dry home 10 min after its last member's clean exit or 15 min after a disconnect, the later governing.",
            run: packDryHomes,
        }),
        defineSystem({
            name: "packHomesForRoom",
            phase: Phase.Rules,
            description:
                "Packs one absent home every 10 s, in the order dry first, then lit by lowest level and longest absent, while the valley has fewer than 15 free surveyed spots. With none free, the homes that hold one spot together pack as one.",
            run: packHomesForRoom,
        }),
        defineSystem({
            name: "keepCrates",
            phase: Phase.Rules,
            description:
                "Gives each crate beside a home planted from a packed lantern its take-only storage, keeps what it holds, and takes an empty one away.",
            run: keepCrates,
        }),
        defineSystem({
            name: "openCrates",
            phase: Phase.Rules,
            after: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Opens each crate a member of its group pressed E on, in the inventory window.",
            run: openPressedCrates,
        }),
        defineSystem({
            name: "keepLanternPrompts",
            phase: Phase.Rules,
            description:
                "Stands each group's lantern's Interact while no night is fought at it, so the interact key opens its window.",
            run: keepLanternPrompts,
        }),
        defineSystem({
            name: "openLanterns",
            phase: Phase.Rules,
            after: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Tells each member who pressed E on a lantern of the group to open its window.",
            run: answerLanternPresses,
        }),
        defineSystem({
            name: "dropOrphanedPacks",
            phase: Phase.Rules,
            description:
                "Takes away each packed lantern and crate whose group ended.",
            run: dropOrphanedPacks,
        }),
        defineSystem({
            name: "takeCrafts",
            phase: Phase.Rules,
            description:
                "Queues each craft a player asks for, a basic anywhere and the rest at a lantern of the group whose level unlocks it, taking its inputs.",
            answers: ["craft"],
            run: takeCrafts,
        }),
        defineSystem({
            name: "takeCraftCancels",
            phase: Phase.Rules,
            description:
                "Takes each order a player cancels off their craft queue, or off the crafting table they have open, and gives back the inputs of every batch it had not made.",
            answers: ["cancelCraft", "cancelTableCraft"],
            run: takeCraftCancels,
        }),
        defineSystem({
            name: "runCraftQueues",
            phase: Phase.Rules,
            description: `Gives each player the batches of their craft queue whose time has passed, one order of up to ${craftOrdersMost} at a time, a batch the bag has no room for waiting at its head.`,
            run: runCraftQueues,
        }),
        defineSystem({
            name: "takeFeeds",
            phase: Phase.Rules,
            description:
                "Feeds each player's embers to the lantern of the group they stand in the light of, as many as its tank takes.",
            answers: ["feed"],
            run: takeFeeds,
        }),
    ],
    saves: { craftQueue: craftQueueSave },
    component: LanternsView,
}));
