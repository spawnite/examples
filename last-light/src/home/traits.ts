import {
    defineTrait,
    Faction,
    list,
    Reach,
    type Entity,
    type TargetFilter,
} from "@spawnite/engine/core";
import type { ItemStack } from "@spawnite/engine/inventory";
import { arrival } from "../night/arrival";
import type { BenchItem } from "../lantern/benchItem";
import { TableTier } from "./table";

//  The home's own traits that the world keeps, with no import of the
//  home's other files, so the pieces, the saves and the chest each read
//  them in any order.

/** Stacks a chest holds. */
export const chestSlots = 12;

/** The copy of a chest's stacks the world's record keeps, a slot each,
 *  empty or one stack, as its storage holds them: the room's alone, since
 *  the engine's `StorageTrait` reaches the chest's openers. */
export const ChestTrait = defineTrait(
    "homeChest",
    () => ({
        stacks: new Array<ItemStack | null>(chestSlots).fill(null),
    }),
    { reach: Reach.Authority },
);

/** The most inputs a kiln's queue holds, an estimate the economy run
 *  reads (M-34). */
export const kilnQueueLength = 30;

/** What a kiln burns, by the item name the bag holds its first input
 *  under: each names one recipe, iron's by its ore. */
export enum KilnInput {
    Wood = "timber",
    Ore = "ore",
    Heartwood = "heartwood",
}

/** The most inputs a kiln burns at once: the large kiln's three. */
export const kilnLanesMost = 3;

/** A kiln's queue: its inputs in the order they start, the Unix second
 *  the first of them began, and for a kiln of more than one lane the
 *  seconds after it each other input burning began, so what is done is
 *  read from the clock, as a lantern's tank is. Every page holding the
 *  kiln reads it, so its view glows while it burns, as Rust's furnace
 *  shows its fire. */
export const KilnTrait = defineTrait(
    "homeKiln",
    {
        queue: list((): KilnInput => KilnInput.Wood, kilnQueueLength),
        /** Unix seconds the queue's first input began; 0 while empty. */
        startedAtSeconds: 0,
        /** Seconds after `startedAtSeconds` each input after the first
         *  that burns began, in the queue's order: none in a kiln of one
         *  lane. */
        laneOffsetsSeconds: list(0, kilnLanesMost - 1),
        /** Inputs it burns at once: 1 for the small kiln, 3 for the
         *  large. Its prefab's, never saved. */
        lanes: 1,
    },
    { types: { startedAtSeconds: "float64", lanes: "uint8" } },
);

/** On a player: the iron the kilns their group may open burn or hold,
 *  wherever they stand. The player's page alone reads it, since a page
 *  reads a kiln's stacks only while its player has it open. */
export const KilnIronTrait = defineTrait(
    "homeKilnIron",
    { count: 0 },
    { reach: Reach.Owner, types: { count: "uint32" } },
);

/** What the world's record keeps of a kiln, the room's alone: the copy of
 *  its stacks, as `ChestTrait` keeps a chest's, what it made and nobody
 *  took yet, and a copy of `KilnTrait`'s queue, so one save holds a kiln
 *  whole and its restore sets the queue every page reads. */
export const KilnRecordTrait = defineTrait(
    "homeKilnRecord",
    () => ({
        stacks: [] as (ItemStack | null)[],
        queue: [] as KilnInput[],
        startedAtSeconds: 0,
        /** `KilnTrait`'s `laneOffsetsSeconds`: none in a record kept
         *  before the large kiln. */
        laneOffsetsSeconds: [] as number[],
        /** Unix seconds a night's sweep took the kiln at, whose burn waits
         *  from then until the kiln stands again: 0 while it burns. Saved,
         *  so a restart that finds the sweep gone gives its queue the time
         *  back. */
        heldAtSeconds: 0,
    }),
    {
        reach: Reach.Authority,
        types: { startedAtSeconds: "float64", heldAtSeconds: "float64" },
    },
);

/** One order at a crafting table, as every page reads it: `count` batches
 *  of `item` still to make, `made` a batch. */
export interface TableOrder {
    /** The table's own number for it, which a cancel names. */
    id: number;
    item: BenchItem;
    count: number;
    made: number;
    /** The account that placed it, which alone cancels it. */
    placedBy: string;
    /** Unix seconds the head's batch began, 0 behind the head. */
    startedAtSeconds: number;
}

/** A crafting table's work, as every page holding the table reads it: what
 *  it makes, in order, and what stands ready on it, for its prompt. The
 *  room writes it from `TableRecordTrait` and the table's storage. */
export const TableWorkTrait = defineTrait(
    "homeTableWork",
    (): {
        orders: readonly TableOrder[];
        /** Whether the head's batch is done and waits for room. */
        isWaiting: boolean;
        ready: readonly { item: string; count: number }[];
    } => ({ orders: [], isWaiting: false, ready: [] }),
);

/** On a player: their own orders at their group's crafting tables and
 *  what stands ready there, wherever they stand, for the first hour's card.
 *  The player's page alone reads it, since a page reads a table only while
 *  the table is in its interest. */
export const TableCraftsTrait = defineTrait(
    "homeTableCrafts",
    (): {
        /** Each order the player placed, with what one batch took. */
        orders: readonly {
            item: string;
            count: number;
            made: number;
            cost: Readonly<Record<string, number>>;
        }[];
        ready: readonly { item: string; count: number }[];
    } => ({ orders: [], ready: [] }),
    { reach: Reach.Owner },
);

/** An order as the room keeps it: with what it took, for a cancel. Its
 *  item is a string, since a record may name one the bench no longer
 *  makes. */
export interface KeptTableOrder extends Omit<TableOrder, "item"> {
    item: string;
    /** What one batch took, by material. */
    cost: Record<string, number>;
    /** The order's embers the bag paid, which a cancel gives back to the
     *  bag first. */
    carried: number;
    /** The gun or tool a refit took, or null. */
    traded: string | null;
}

/** What the world keeps of a crafting table: the stacks that wait on it,
 *  a copy of its storage's, and its orders. The room's alone. */
export const TableRecordTrait = defineTrait(
    "homeTableRecord",
    () => ({
        stacks: [] as (ItemStack | null)[],
        orders: [] as KeptTableOrder[],
        /** The id the next order takes. */
        nextId: 1,
        /** Unix seconds a night's sweep took the table at, whose work waits
         *  from then until it stands again: 0 while it works. */
        heldAtSeconds: 0,
    }),
    {
        reach: Reach.Authority,
        types: { nextId: "uint32", heldAtSeconds: "float64" },
    },
);

/** On a piece a night's sweep has taken for the night: it draws nothing,
 *  meets nothing and takes no press, and this keeps what its press and
 *  its creatures' aim were, so its return puts them back. The room's
 *  alone. */
export const HomeGoneTrait = defineTrait(
    "homeGone",
    {
        /** Its Interact's prompt, reach and who may press it, where it had
         *  one. */
        hadInteract: false,
        prompt: "",
        radius: 0,
        targets: (): TargetFilter => "controlled-characters",
        /** Its side for the creatures' aim, where it had one. */
        hadTargetable: false,
        faction: Faction.Friendly,
        /** Whether it was a wall, where a night's route stops short. */
        hadWall: false,
    },
    { reach: Reach.Authority, anyKind: ["targets"] },
);

/** On a gone piece the room keeps gone after its sweep has passed, since
 *  a character stands where it would return. Every page holds it, so the
 *  piece draws gone until it returns, whatever the sweep's edge reads. */
export const HomeHeldTrait = defineTrait("homeHeld");

/** On a chest or kiln whose storage currently holds at least one item
 *  stack. Replicated so a page's take-down read can refuse "Empty it first"
 *  before the click even when the station is not open. Never saved; synced
 *  by `settleChests` and `settleKilns`. */
export const HomeLoadedTrait = defineTrait("homeLoaded");

/** Seconds after the bell the edge sets out from the lantern, once the
 *  night's ground has spread and its wall stands, and the seconds it takes
 *  to the column's reach: the home's beat of the night's arrival. The edge
 *  runs back over the column's own draw back. */
export const homeFadeAfterSeconds = arrival.home.from;
export const homeFadeSeconds = arrival.home.to - arrival.home.from;

/** One night's sweep, on an entity of its own, so a siege that goes at its
 *  day never cuts the sweep back short. Every page holds it, since its
 *  pages draw the home's dissolve from it. */
export const HomeFadeTrait = defineTrait(
    "homeFade",
    {
        /** The siege whose bell started it, and its lantern, whose
         *  pieces alone it takes. */
        siege: null as Entity | null,
        lantern: null as Entity | null,
        /** The lantern's foot, where the edge starts. */
        x: 0,
        y: 0,
        z: 0,
        /** Metres the edge reaches: the column's. */
        radius: 0,
        /** Unix seconds the edge set out at, and ran back from, -1 while
         *  the night runs: the night's end, the stamp its column draws
         *  back from. */
        outAtSeconds: 0,
        backAtSeconds: -1,
        /** Seconds the edge takes to run back: the column's draw back, as
         *  `readBackSeconds` reads it. */
        backForSeconds: homeFadeSeconds,
    },
    {
        entities: ["siege", "lantern"],
        types: {
            outAtSeconds: "float64",
            backAtSeconds: "float64",
            backForSeconds: "float64",
        },
    },
);

/** One saved part of a sleeping piece: the record its save keeps, at the
 *  save's version when it slept. */
export interface DormantPart {
    readonly version: number;
    readonly record: Readonly<Record<string, unknown>>;
}

/** One sleeping piece. */
export interface DormantPiece {
    /** Stable within its home, including after another entry stands. */
    readonly id: number;
    /** The piece's name, which is its prefab's. */
    readonly piece: string;
    /** Position, rotation as a quaternion, and scale: ten numbers. */
    readonly pose: readonly number[];
    /** Each part the piece held, by its key in `homeSaves`. */
    readonly parts: Readonly<Record<string, DormantPart>>;
}

/** A sleeping home: its lantern, when it first slept, and an entry for
 *  each piece still asleep, in the order they slept. The room's alone. */
export const DormantHomeTrait = defineTrait(
    "dormantHome",
    () => ({
        lantern: null as Entity | null,
        sleptAtSeconds: 0,
        pieces: [] as DormantPiece[],
        nextPieceId: 0,
        waits: [] as DormantWait[],
        finishedWaits: emptyWaitCounts(),
    }),
    {
        reach: Reach.Authority,
        entities: ["lantern"],
        types: { sleptAtSeconds: "float64", nextPieceId: "uint32" },
    },
);

/** The pressure pass remains open across a room restart. */
export const SleepPassTrait = defineTrait(
    "homeSleepPass",
    { isOpen: false },
    { reach: Reach.Authority },
);

/** Why a sleeping home's pieces still wait to stand once a member is
 *  back, as the room last read it. */
export enum ReturnWait {
    /** Still standing a batch a step, or no member is back. */
    None = "",
    /** The valley has no room past the seats' reserve. */
    Room = "room",
    /** The home already has its maximum number of standing pieces. */
    HomeFull = "home-full",
    /** A body or a piece stands in a waiting piece's space. */
    InTheWay = "in-the-way",
    /** Nothing holds a waiting piece up, such as a support taken down. */
    Unheld = "unheld",
    /** The saved record could not be read. */
    Unreadable = "unreadable",
}

export type WaitKind = Exclude<
    ReturnWait,
    ReturnWait.None | ReturnWait.Unreadable
>;

export type DormantWaitCounts = Record<WaitKind, number>;

/** Counts for pieces that have returned. Only waiting entries need IDs. */
export function emptyWaitCounts(): DormantWaitCounts {
    return { room: 0, "home-full": 0, "in-the-way": 0, unheld: 0 };
}

/** A piece that waited during this wake, even if it has since stood. */
export interface DormantWait {
    readonly pieceId: number;
    readonly reason: WaitKind;
}

/** On a lantern whose home has pieces asleep: how many wait to return,
 *  and why. The room writes it as it changes and saves nothing of it. */
export const HomeReturnTrait = defineTrait(
    "homeReturn",
    () => ({ waiting: 0, reason: ReturnWait.None as ReturnWait }),
    { types: { waiting: "uint16" } },
);

/** On a gable roof: the player id that picks its shakes' colour, kept by the
 *  room from its linked lantern's planter or, where unlinked or empty, the
 *  piece's `placedBy`. Replicated to every page so a roof draws from its own
 *  entity alone without following `LanternPieceTrait` to another entity. Never
 *  saved, derived on restore from `PieceTrait`, `LanternPieceTrait` and
 *  `LanternTrait`. */
export const RoofOwnerTrait = defineTrait("homeRoofOwner", { owner: "" });

/** On a crafting table: the tier that picks its model, kept by the room from
 *  its home lantern's level (defaulting to tier I when unlinked or below tier
 *  I). Replicated to every page so a table draws from its own entity alone
 *  without querying lanterns. Never saved, derived on restore from `PieceTrait`
 *  and `LanternTrait`. */
export const TableTierTrait = defineTrait("homeTableTier", {
    tier: TableTier.One,
});
