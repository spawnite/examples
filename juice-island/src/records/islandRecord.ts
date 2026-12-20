import {
    addOrSetTrait,
    createQuery,
    defineSave,
    defineTrait,
    editList,
    findEntity,
    list,
    PlayerTrait,
    readHeldWorld,
    readPlayerId,
    readTrait,
    readUnixSeconds,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type JoinStep,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { createListTrimStep } from "./listSteps";

//  Who did what on the island: the log of purchases, moves and first sales the menu
//  shows and every page toasts, each crew member's bottles loaded, and the
//  stamps a player carries home from each island where the player helped
//  load a boat.

/** What a log line records. */
export enum IslandAction {
    /** A tree planted in a socket; its thing is the fruit. */
    Planted = "planted",
    /** A press upgrade; its thing is the upgrade. */
    Bought = "bought",
    /** A new piece set down; its thing is the piece. */
    Placed = "placed",
    /** A placed or stored piece set down somewhere else. */
    Moved = "moved",
    /** A placed piece put in the island's storage; its thing is the
     *  piece. */
    Stored = "stored",
    /** An islander hired; its thing is the job. */
    Hired = "hired",
    /** A job trained; its thing is the job and the training, as
     *  `bottler:speed`. */
    Trained = "trained",
    /** A press set to a recipe; its thing is the press's index and the
     *  recipe, as `0:citrus-twist`. */
    SetRecipe = "set-recipe",
    /** The crew's choice of the next boat's offer; its thing is the
     *  offer. */
    ChoseOffer = "chose-offer",
    /** A stage of the beach pavilion built; its thing is the project and
     *  the stages built before it, as `pavilion:0` for the first. */
    Built = "built",
    /** The first sale of a bottle, which fills its slot in the bottle
     *  book; its thing is the slot. */
    FirstSold = "first-sold",
    /** The island's first golden fruit picked; its thing is the fruit. */
    PickedGolden = "picked-golden",
    /** A dock task finished, which adds a star; its thing is the task's row. */
    Finished = "finished",
    /** A dock task chosen from the board; its thing is the task's row. */
    Chose = "chose",
    /** A tide of finds laid on the mangrove trail; its thing is the tide. */
    TideLaid = "tide-laid",
    /** A find taken on the mangrove trail; its thing is the find. */
    Found = "found",
    /** A find brought home: a cutting planted or filed, or a page filed;
     *  its thing is the find. */
    BroughtHome = "brought-home",
    /** A recipe the trail's pages taught; its thing is the recipe. */
    Learned = "learned",
    /** A fair's mark landed; its thing is the mark. */
    FairMark = "fair-mark",
    /** A fair opened on the island, its crew's hired islanders; its thing
     *  is the fair's theme id. */
    FairOpened = "fair-opened",
    /** A name on a plaque hidden as the crew; its thing is the plaque's
     *  fair number. */
    HidPlaqueName = "hid-plaque-name",
    /** A seller's name in the bottle book cleared to the crew; its thing
     *  is the slot. */
    ClearedBookName = "cleared-book-name",
    /** The brand changed; its thing is what changed: `name`, or the
     *  label or the signature juice, as `label:lagoon`. */
    Branded = "branded",
    /** An "Upgrade island" bought; its thing is the level reached. */
    Leveled = "leveled",
}

export interface IslandLogEntry {
    /** Counts up from the island's first entry, so a page tells an entry
     *  it has not shown from one it has. */
    id: number;
    action: IslandAction;
    /** What the action took: a fruit, an upgrade, a piece or a job. */
    thing: string;
    playerId: string;
    /** The player's name as it was then, kept after the player leaves. */
    name: string;
    atSeconds: number;
}

/** The log keeps the last fifty purchases, moves and first sales. */
export const islandLogLength = 50;

export const IslandLogTrait = defineTrait("islandLog", {
    entries: list(
        (): IslandLogEntry => ({
            id: 0,
            action: IslandAction.Planted,
            thing: "",
            playerId: "",
            name: "",
            atSeconds: 0,
        }),
        islandLogLength,
    ),
});

export interface Contribution {
    playerId: string;
    name: string;
    /** Bottles the player loaded at this island's dock, ever. */
    bottles: number;
    /** Bottles the player gave the beach pavilion's stages, ever. */
    given: number;
}

/** The most crew members whose bottles the island keeps. */
export const mostContributors = 256;

export const ContributionsTrait = defineTrait("islandContributions", {
    crew: list(
        (): Contribution => ({ playerId: "", name: "", bottles: 0, given: 0 }),
        mostContributors,
    ),
});

/** Version 2 cuts a stored log to its most, keeping the newest, which
 *  version 1 kept as a plain array. Version 3 names a hired worker
 *  `worker`, which version 2 named `hand`. */
export const islandLogSaves = defineSave({
    scopes: ["world"],
    each: IslandLogTrait,
    version: 3,
    migrations: {
        2: (saved: { entries?: unknown[] }) => ({
            ...saved,
            ...(Array.isArray(saved.entries) && {
                entries: saved.entries.slice(-50),
            }),
        }),
        3: (saved: { entries?: Partial<IslandLogEntry>[] }) => ({
            ...saved,
            ...(Array.isArray(saved.entries) && {
                entries: saved.entries.map((entry) =>
                    entry.action === IslandAction.Hired &&
                    entry.thing === "hand"
                        ? { ...entry, thing: "worker" }
                        : entry,
                ),
            }),
        }),
    },
});
/** Version 2 counts what each member gave the beach pavilion. Version 3
 *  cuts a stored crew to its most, which version 2 kept as a plain
 *  array. */
export const contributionSaves = defineSave({
    scopes: ["world"],
    each: ContributionsTrait,
    version: 3,
    migrations: {
        2: (saved: { crew: Omit<Contribution, "given">[] }) => ({
            crew: saved.crew.map((each) => ({ ...each, given: 0 })),
        }),
        3: createListTrimStep({ crew: 256 }),
    },
});

//  One entity, island-record, holds both.
const recordQuery = createQuery(IslandLogTrait, ContributionsTrait);

type Writer = Authority | AuthoritativeStep;

/** The entity that holds the island's log and its bottles, or undefined
 *  before the island mounts. */
export function findIslandRecord(world: World) {
    return findEntity(world, recordQuery);
}

/** The island's log, newest last. */
export function readIslandLog(world: World): readonly IslandLogEntry[] {
    const log = findIslandRecord(world);
    return (log && readTrait(log, IslandLogTrait)?.entries) ?? [];
}

/** Each crew member's bottles, by the member's player id. */
export function readContributions(world: World): readonly Contribution[] {
    const record = findIslandRecord(world);
    return (record && readTrait(record, ContributionsTrait)?.crew) ?? [];
}

interface LogOptions {
    /** Null for the crew's hired islanders. */
    player: PlayerEntity | null;
    action: IslandAction;
    thing: string;
    /** Replaces the last line instead, when it is the same player's same
     *  action within these seconds, so a run of renames is one line. */
    foldSeconds?: number;
}

/** Adds a line to the log, dropping the oldest past fifty. */
export function writeIslandLog(
    writer: Writer,
    world: World,
    { player, action, thing, foldSeconds }: LogOptions,
) {
    const log = findIslandRecord(world);
    if (!log)
        throw new Error("islandRecord.ts: the island has no log to write.");
    const entries = editList(writer, log, IslandLogTrait.fields.entries);
    const last = entries.items.at(-1);
    const entry: IslandLogEntry = {
        id: (last?.id ?? -1) + 1,
        action,
        thing,
        playerId: player ? readPlayerId(player) : "",
        name: (player && readTrait(player, PlayerTrait)?.name) ?? "",
        atSeconds: readUnixSeconds(world),
    };
    const isFolded =
        foldSeconds !== undefined &&
        last !== undefined &&
        last.action === action &&
        last.playerId === entry.playerId &&
        entry.atSeconds - last.atSeconds < foldSeconds;
    if (isFolded) {
        entries.set(entries.length - 1, { ...entry, id: last.id });
        return;
    }
    if (entries.length >= islandLogLength) entries.remove(0);
    entries.push(entry);
}

/** What a player added: bottles loaded or sold, and bottles given the
 *  pavilion. */
export type ContributionCounts = Partial<
    Pick<Contribution, "bottles" | "given">
>;

/** Adds `counts` to what `player` did on this island. */
export function addContribution(
    writer: Writer,
    world: World,
    player: PlayerEntity,
    { bottles = 0, given = 0 }: ContributionCounts,
) {
    const record = findIslandRecord(world);
    if (!record)
        throw new Error(
            "islandRecord.ts: the island has no record of bottles to write.",
        );
    const crew = editList(writer, record, ContributionsTrait.fields.crew);
    const playerId = readPlayerId(player);
    const name = readTrait(player, PlayerTrait)?.name ?? "";
    const index = crew.items.findIndex((each) => each.playerId === playerId);
    const kept = crew.items[index];
    if (kept) {
        crew.set(index, {
            playerId,
            name,
            bottles: kept.bottles + bottles,
            given: kept.given + given,
        });
        return;
    }
    //  ponytail: a full record forgets the one who loaded least before it
    //  takes a newcomer, so the save stays bounded; a record per player in
    //  the island if a public island ever outgrows 256 helpers. One who
    //  gave the pavilion is never forgotten: its stages take few enough
    //  bottles that its givers never fill the record.
    if (crew.length >= mostContributors) {
        let least = -1;
        crew.items.forEach((each, at) => {
            if (
                each.given === 0 &&
                (least < 0 || each.bottles < crew.items[least].bottles)
            )
                least = at;
        });
        if (least < 0) return;
        crew.remove(least);
    }
    crew.push({ playerId, name, bottles, given });
}

export interface Stamp {
    /** The island's world id, one stamp each. */
    world: string;
    name: string;
    atSeconds: number;
}

/** The longest island name a stamp keeps. */
export const stampNameLength = 64;

/** The most stamps the player's record keeps. */
export const mostStamps = 200;

/** The player's passport: a stamp for each island where the player
 *  helped load a boat, kept in the player's game-wide record so the
 *  passport travels with the player. */
export const StampsTrait = defineTrait("islandStamps", {
    stamps: list(
        (): Stamp => ({ world: "", name: "", atSeconds: 0 }),
        mostStamps,
    ),
});

export function readStamps(player: Entity): Stamp[] {
    return (readTrait(player, StampsTrait)?.stamps ?? []).map(
        ({ world, name, atSeconds }) => ({ world, name, atSeconds }),
    );
}

export function writeStamps(
    writer: Writer | JoinStep,
    player: Entity,
    stamps: Stamp[],
) {
    addOrSetTrait(writer, player, StampsTrait, { stamps });
}

/** Stamps `player`'s passport with the island the room holds, the first
 *  time the player loads a boat there. A room that holds no
 *  world stamps nothing. */
export function stampPassport(writer: Writer, world: World, player: Entity) {
    const held = readHeldWorld(world);
    if (!held) return;
    const stamps = readStamps(player);
    if (stamps.some((stamp) => stamp.world === held.id)) return;
    //  ponytail: a full passport takes no more stamps, so the player's
    //  record stays bounded; a second page of the passport if a player
    //  passes 200.
    if (stamps.length >= mostStamps) return;
    const stamp = {
        world: held.id,
        name: held.name.slice(0, stampNameLength),
        atSeconds: readUnixSeconds(world),
    };
    if (player.has(StampsTrait))
        editList(writer, player, StampsTrait.fields.stamps).push(stamp);
    else writeStamps(writer, player, [stamp]);
}
