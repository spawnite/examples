import { CooldownRim } from "@spawnite/ui";
import { paneRing, paneSize } from "../hud/paneLook";
import {
    Align,
    Justify,
    Button,
    ButtonVariant,
    CommandStatus,
    Gap,
    Icon,
    isKeyRepeat,
    Row,
    sendCommand,
    Stack,
    Text,
    TextField,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    commandRefusalLines,
    findCharacter,
    readLocalPlayer,
    readPlayerId,
    readUnixSeconds,
    type RefusalOf,
    type World,
} from "@spawnite/engine/core";
import {
    closeInventoryWindow,
    countItem,
    OpenStorageGrid,
    readItem,
} from "@spawnite/engine/inventory";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { readHealRow } from "../deep/heals";
import { readEmbers, readMaterials } from "../gathering/materials";
import { Material, materialNames, materials } from "../gathering/resources";
import { CraftPicture } from "./CraftPicture";
import { benchUnlocks, readCraftLevel, type BenchUnlock } from "./bench";
import type { BenchItem } from "./benchItem";
import {
    craftBatchesMost,
    craftOrdersMost,
    craftSeconds,
    madeAnywhere,
    multiplyCost,
    readCraftQueue,
    readCraftTimes,
} from "./craftQueue";
import { lanterns } from "./lanterns.plugin";
import { readySlots } from "../home/tableWork";
import { isGroupTableInSight } from "../home/groupTable";
import {
    readTableTier,
    tableRefusalLines,
    TableRefusal,
    tableTierLevels,
    tierNames,
    type TableTier,
} from "../home/table";
import {
    findOpenTable,
    findOrderTable,
    findTableAt,
    TableRead,
} from "../home/tables";
import { TableWorkTrait } from "../home/traits";
import {
    cancelCraftRefusalLines,
    craftRefusalLines,
    readCraftRefusalLine,
    readTableNextLine,
} from "./lines";

//  The inventory window's crafting, as Rust's crafting screen reads: a
//  search field that is always there, a short named list, and the selected
//  recipe's output, time, and each input's need and have, with fewer, more
//  or the most the bag affords and one Craft. The list leads with what the
//  player can make, and one line folds away what is locked.
//
//  In the field it makes what is made anywhere, on the player's own queue
//  under it. At an open crafting table it makes what needs one: MAKING
//  shows the table's orders, every member's, and READY what they made,
//  which waits there until a member takes it. A press on an order cancels
//  it for whoever placed it. The pane keeps one size whatever it shows, so
//  the bag beside it never moves.

/** A length in HUD units. */
const u = (units: number) => `calc(var(--hud-unit)*${units})`;

/** A list row's height in HUD units, open or locked: about eight rows
 *  show at a table, under the search and over the recipe, the queue and
 *  READY. */
const rowHeight = 32;

/** A row's picture's side in HUD units. */
const rowPicture = 24;

/** A queue cell's side in HUD units: every order the queue holds fits the
 *  pane's 440 in one row, so it never scrolls sideways. */
const queueCell = 48;

/** The queue cells the row shows: one for each order it holds. */
const queueShown = craftOrdersMost;

/** What a row needs before it can be made, worded for the player. */
interface Lock {
    /** The short words on the list's row. */
    short: string;
    /** The line where it is selected, with the next action. */
    line: string;
}

/** What the pane reads of the world: plain values, so a read that finds
 *  the same draws nothing. */
interface Snapshot {
    level: number;
    /** Whether a crafting table of the player's group is in sight, so a
     *  recipe away from one says to stand at it. */
    hasTable: boolean;
    /** Whether a table of the group is in reach but not open, so a recipe
     *  made there says to open it. */
    isTableNear: boolean;
    /** The crafting table open, its tier and why it makes nothing, or null
     *  where none is. */
    table: { tier: TableTier | null; refusal: TableRefusal | null } | null;
    held: Record<Material, number>;
    /** The embers carried and banked, each its own, which the inputs show
     *  apart. */
    embers: { carried: number; banked: number };
    /** How many of each gun and tool a refit trades the bag holds. */
    traded: Record<string, number>;
    /** The open table's orders, or the player's own queue's in the field,
     *  and which of them the player placed. */
    orders: { id: number; item: BenchItem; count: number; isOwn: boolean }[];
    isWaiting: boolean;
    headSeconds: number;
    totalSeconds: number;
}

/** Every gun and tool a refit trades. */
const tradedItems = [
    ...new Set(
        benchUnlocks.flatMap((unlock) =>
            unlock.trades ? [unlock.trades] : [],
        ),
    ),
];

const noMaterials = Object.fromEntries(
    materials.map((material) => [material, 0]),
) as Record<Material, number>;

function readSnapshot(world: World): Snapshot {
    const player = readLocalPlayer(world);
    const character = player ? findCharacter(world, player) : null;
    if (!player || !character)
        return {
            level: 0,
            hasTable: false,
            isTableNear: false,
            table: null,
            held: { ...noMaterials },
            embers: { carried: 0, banked: 0 },
            traded: {},
            orders: [],
            isWaiting: false,
            headSeconds: 0,
            totalSeconds: 0,
        };
    const open = findOpenTable(character);
    const work = open?.get(TableWorkTrait);
    const queue = work ?? readCraftQueue(character);
    const times = readCraftTimes(queue, readUnixSeconds(world));
    const ownId = readPlayerId(player);
    const own = new Set(
        (work?.orders ?? [])
            .filter(({ placedBy }) => placedBy === ownId)
            .map(({ id }) => id),
    );
    return {
        level: readCraftLevel(world, readPlayerId(player)),
        hasTable: isGroupTableInSight(world, player),
        isTableNear:
            !open && findTableAt(world, player, TableRead.Kept) !== null,
        table: open ? readTableFacts(world, player) : null,
        held: { ...readMaterials(world, player) },
        embers: readEmbers(world, player),
        traded: Object.fromEntries(
            tradedItems.map((item) => [item, countItem(character, item)]),
        ),
        orders: queue.orders.map(({ id, item, count }) => ({
            id,
            item,
            count,
            isOwn: !work || own.has(id),
        })),
        isWaiting: queue.isWaiting,
        //  Whole seconds, so the pane draws once a second.
        headSeconds: Math.ceil(times.headSeconds),
        totalSeconds: Math.ceil(times.totalSeconds),
    };
}

/** The open table as the pane reads it: plain values. */
function readTableFacts(
    world: World,
    player: NonNullable<ReturnType<typeof readLocalPlayer>>,
): Snapshot["table"] {
    const table = findOrderTable(world, player, TableRead.Kept);
    return table ? { tier: table.tier, refusal: table.refusal } : null;
}

/** The place a recipe is made, as a lock's short words name it: the
 *  group's table in sight, or a table. */
const tablePlace = "At your crafting table";
const noTablePlace = "Needs a crafting table";
/** The place's short words with the group's table in reach, not open: an
 *  order there is placed in the table's own pane. */
const openPlace = "Open your crafting table";
const openLine = "Press E at your crafting table to make it";
/** Whether a lock's short words name the place alone, with no level. */
const isPlaceWord = (short: string) =>
    short === tablePlace || short === noTablePlace || short === openPlace;

/** The short lock of a recipe at a table with no roof over it. */
const roofShort = "Needs a roof";
/** The short lock of a table whose night is over before it, or its roof,
 *  has returned. */
const returnShort = "When it returns";

/** Why the table in reach makes nothing now, or null where it makes its
 *  recipes or none stands in reach. */
function readTablePlaceLock(snapshot: Snapshot): Lock | null {
    const table = snapshot.table;
    if (!table) return null;
    switch (table.refusal) {
        case TableRefusal.Night:
            return {
                short: nightShort,
                line: tableRefusalLines[TableRefusal.Night],
            };
        case TableRefusal.NotBack:
            return {
                short: returnShort,
                line: tableRefusalLines[TableRefusal.NotBack],
            };
        case TableRefusal.NoCover:
            return {
                short: roofShort,
                line: tableRefusalLines[TableRefusal.NoCover],
            };
        default:
            return null;
    }
}

/** The table's tier `unlock` waits for, where the table in reach is below
 *  it, or null. */
function readTierLock(unlock: BenchUnlock, snapshot: Snapshot): Lock | null {
    const table = snapshot.table;
    const needs = readTableTier(unlock.level);
    if (!table || needs === null) return null;
    if ((table.tier ?? 0) >= needs) return null;
    return {
        short: `Table tier ${tierNames[needs]}`,
        line: `Your crafting table reaches tier ${tierNames[needs]} at lantern level ${tableTierLevels[needs]}`,
    };
}

/** What stops `unlock` from being made now. Away from the lantern the
 *  place leads, as the row says, and the line adds the level and the gun
 *  or tool it still waits for. At the lantern the level leads, then the
 *  gun or tool. */
function readLock(unlock: BenchUnlock, snapshot: Snapshot): Lock | null {
    const isAnywhere = madeAnywhere.has(unlock.item);
    const level = isAnywhere ? Math.max(snapshot.level, 1) : snapshot.level;
    const isLevelShort = unlock.level > level;
    const trade =
        unlock.trades && (snapshot.traded[unlock.trades] ?? 0) < 1
            ? readItem(unlock.trades).displayName
            : null;
    const placeLock = isAnywhere ? null : readTablePlaceLock(snapshot);
    if (placeLock) return placeLock;
    if (!isAnywhere && !snapshot.table) {
        //  Level 1 is every lantern's, so it goes unsaid.
        const needs = [
            ...(unlock.level > Math.max(level, 1)
                ? [`from level ${unlock.level}`]
                : []),
            ...(trade ? [`with the ${trade} in your bag`] : []),
        ];
        const place = snapshot.isTableNear
            ? openPlace
            : snapshot.hasTable
              ? tablePlace
              : noTablePlace;
        const next = snapshot.isTableNear
            ? openLine
            : readTableNextLine(snapshot.hasTable);
        return {
            short:
                unlock.level > Math.max(level, 1)
                    ? `${place} · Level ${unlock.level}`
                    : place,
            line:
                needs.length === 0
                    ? next
                    : snapshot.isTableNear || snapshot.hasTable
                      ? `${place}, ${needs.join(", ")}`
                      : `${next}, ${needs.join(", ")}`,
        };
    }
    if (isLevelShort)
        return {
            short: `Level ${unlock.level}`,
            line: `Needs lantern level ${unlock.level}: hold a night at your lantern to raise it`,
        };
    const tierLock = isAnywhere ? null : readTierLock(unlock, snapshot);
    if (tierLock) return tierLock;
    if (trade)
        return {
            short: `Needs the ${trade}`,
            line: `Needs the ${trade} in your bag: it is refit into this`,
        };
    return null;
}

/** The short lock of a recipe at a table its home's night shuts. */
const nightShort = "After the night";

/** Whether a lock waits for the place alone, which the list ranks just
 *  after what can be made. */
const isPlaceLock = (lock: Lock) =>
    lock.short === tablePlace ||
    lock.short === noTablePlace ||
    lock.short === openPlace ||
    lock.short === nightShort ||
    lock.short === roofShort ||
    lock.short === returnShort;

/** The recipes the pane lists: at an open table what needs one, since what
 *  is made anywhere runs on the player's own queue, and all of them in the
 *  field. */
const listRecipes = ({ table }: Pick<Snapshot, "table">) =>
    table
        ? benchUnlocks.filter(({ item }) => !madeAnywhere.has(item))
        : benchUnlocks;

/** The materials `unlock` takes, in the materials' order. */
const listInputs = (unlock: BenchUnlock) =>
    materials.filter((material) => (unlock.cost[material] ?? 0) > 0);

/** The most batches of `unlock` the purse and the bag afford: a refit's
 *  one at most, since it takes one gun or tool. */
function readMostBatches(unlock: BenchUnlock, held: Snapshot["held"]) {
    let most = unlock.trades ? 1 : craftBatchesMost;
    for (const material of listInputs(unlock))
        most = Math.min(
            most,
            Math.floor(held[material] / (unlock.cost[material] ?? 1)),
        );
    return most;
}

/** Whether one batch of `unlock` can be queued now: unlocked here, with
 *  its cost in the bag and room in the queue, as Craft checks. */
const isReady = (unlock: BenchUnlock, snapshot: Snapshot) =>
    readLock(unlock, snapshot) === null &&
    readMostBatches(unlock, snapshot.held) >= 1 &&
    snapshot.orders.length < craftOrdersMost;

/** Whether `unlock` matches `query`: its name, an input's or a traded
 *  item's. */
function isMatch(unlock: BenchUnlock, query: string) {
    if (query === "") return true;
    const names = [
        unlock.displayName,
        ...listInputs(unlock).map(
            (material) => materialNames[material].displayName,
        ),
        ...(unlock.trades ? [readItem(unlock.trades).displayName] : []),
    ];
    return names.some((name) => name.toLowerCase().includes(query));
}

/** "4 s" under a minute, else "1:20". */
function formatSeconds(seconds: number) {
    const whole = Math.max(Math.ceil(seconds), 0);
    if (whole < 60) return `${whole} s`;
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** What one batch of `unlock` does, where the data says: a heal's numbers,
 *  the gun or tool a refit trades, or a batch's size. */
function readEffectLine(unlock: BenchUnlock): string | null {
    const heal = readHealRow(unlock.item);
    if (heal)
        return `Heals ${heal.atOnce} at once and ${heal.overTime} over ${heal.overSeconds} s`;
    if (unlock.trades)
        return `Refit: trades your ${readItem(unlock.trades).displayName} for it`;
    if (unlock.count > 1) return `Makes ${unlock.count} a batch`;
    return null;
}

const craftLines: Readonly<
    Record<RefusalOf<typeof lanterns.commands.craft>, string>
> = { ...commandRefusalLines, ...craftRefusalLines };

const cancelLines: Readonly<
    Record<RefusalOf<typeof lanterns.commands.cancelCraft>, string>
> = { ...commandRefusalLines, ...cancelCraftRefusalLines };

const isBenchRefusal = (
    reason: string,
): reason is keyof typeof craftRefusalLines => reason in craftRefusalLines;

/** The HUD's text at `size` units in `color`. */
const type = (size: number, color = "var(--hud-ink)") => ({
    fontSize: u(size),
    lineHeight: 1.15,
    color,
});

const muted = "var(--hud-ink-muted)";
const harm = "var(--hud-harm-ink)";
const font = "font-(family-name:--hud-font) [text-shadow:none]";
const glyph = "size-[calc(var(--hud-unit)*16)] stroke-[1.5] [filter:none]";
/** A plate a step darker than the window's. */
const well =
    "rounded-[2px] border border-(--hud-edge) bg-[color-mix(in_srgb,var(--hud-plate),black_50%)]";

/** Whether `element` is `root` or inside it. */
const isWithin = (root: HTMLElement | null, element: Element | null) =>
    !!root && !!element && root.contains(element);

/** The pane's heading where crafting is all it shows, drawn as the bag's
 *  own headings: the name, a rule, and how many recipes are ready here.
 *  One height with the tab strip, so the window keeps its size. */
export function CraftingHeading() {
    return (
        <Row
            gap={Gap.None}
            className={`border-b border-transparent ${font}`}
            style={{ height: u(32), gap: u(8) }}
        >
            <Text as="h3" className={`hud-label ${font}`} style={type(14)}>
                Crafting
            </Text>
            <Text className="block h-px flex-1 bg-(--hud-edge)"> </Text>
            <CraftingPlace />
        </Row>
    );
}

/** Where the player crafts now, in a player's words, and whether it
 *  crafts there: a table in reach, by its tier or what it waits for, else
 *  the field, where a bandage and the pick are made. */
export function readCraftPlace(snapshot: Pick<Snapshot, "table">): {
    place: string;
    isLive: boolean;
    icon: "hammer" | null;
} {
    const { table } = snapshot;
    if (table && table.refusal === null)
        return {
            place:
                table.tier === null ? "Open" : `Tier ${tierNames[table.tier]}`,
            isLive: true,
            icon: "hammer",
        };
    if (table?.refusal === TableRefusal.NoCover)
        return {
            place: roofShort,
            isLive: false,
            icon: null,
        };
    if (table?.refusal === TableRefusal.NotBack)
        return {
            place: "Not back yet",
            isLive: false,
            icon: null,
        };
    if (table)
        return {
            place: "Shut for the night",
            isLive: false,
            icon: null,
        };
    return { place: "In the field", isLive: false, icon: null };
}

/** Where the player crafts now and how many recipes they can make there,
 *  in the accent with the place's glyph where it crafts. */
export function CraftingPlace() {
    const { ready, place, isLive, icon } = useWorldRead((world) => {
        const snapshot = readSnapshot(world);
        return {
            ready: listRecipes(snapshot).filter((unlock) =>
                isReady(unlock, snapshot),
            ).length,
            ...readCraftPlace(snapshot),
        };
    });
    return (
        <Row gap={Gap.None} className={font} style={{ gap: u(8) }}>
            {icon && (
                <Icon
                    name={icon}
                    className="size-[calc(var(--hud-unit)*14)] stroke-[1.75] text-(--hud-accent) [filter:none]"
                />
            )}
            <Text
                className={`hud-number ${font}`}
                style={type(13, isLive ? "var(--hud-accent)" : muted)}
            >
                {`${place} · ${ready} ready`}
            </Text>
        </Row>
    );
}

/** The facts the pane's selected recipe is read from. */
export interface SelectedFacts {
    /** The rows the list shows, in order. */
    shown: readonly BenchUnlock[];
    /** The player's pick by its item, or none before the pane's first. */
    picked: BenchItem | null;
    /** The first hour's recipe, which opens the pane. */
    lead?: BenchItem | null;
    isOpen: (unlock: BenchUnlock) => boolean;
}

/** The recipe the pane shows selected: the pick where the list shows it.
 *  Else the first hour's recipe as the pane opens, else the first row the
 *  player can make, else the first row. */
export function readSelected({
    shown,
    picked,
    lead,
    isOpen,
}: SelectedFacts): BenchUnlock | null {
    return (
        shown.find((unlock) => unlock.item === picked) ??
        (picked === null
            ? shown.find((unlock) => unlock.item === lead)
            : undefined) ??
        shown.find(isOpen) ??
        shown[0] ??
        null
    );
}

/** The crafting pane: search, list, the selected recipe and the queue,
 *  opened on `lead`, the first hour's recipe, where the list shows it.
 *  `ready` draws under the queue: an open table's READY slots, which the
 *  pane holding the open storage gives, drawn from the window's first frame
 *  so the storage never shows outside the pane. */
export function CraftingPane({
    lead,
    ready,
}: {
    lead?: BenchItem | null;
    ready?: ReactNode;
}) {
    const world = useWorld();
    const snapshot = useWorldRead(readSnapshot);
    const [query, setQuery] = useState("");
    const [picked, setPicked] = useState<BenchItem | null>(null);
    //  The batches picked, or the most the bag affords as it changes.
    const [amount, setAmount] = useState(1);
    const [isMost, setIsMost] = useState(false);
    const [line, setLine] = useState<string | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    //  Whole rows below the list's foot, read from its scroll.
    const [below, setBelow] = useState(0);
    const searchRef = useRef<HTMLInputElement>(null);
    const normal = query.trim().toLowerCase();
    const [isUnfolded, setIsUnfolded] = useState(false);
    const isAtTable = snapshot.table !== null;
    const matched = useMemo(
        () => listRecipes(snapshot).filter((unlock) => isMatch(unlock, normal)),
        [normal, snapshot],
    );
    //  What the player can make now leads, then what is open but short of
    //  materials, then what waits for the place alone, then what waits for
    //  a level or a gun, as Rust lists what it can craft first.
    const sorted = useMemo(() => {
        const rank = (unlock: BenchUnlock) => {
            const lock = readLock(unlock, snapshot);
            if (!lock) return isReady(unlock, snapshot) ? 0 : 1;
            return isPlaceLock(lock) ? 2 : 3;
        };
        return matched
            .map((unlock, at) => ({ unlock, at, rank: rank(unlock) }))
            .sort((a, b) => a.rank - b.rank || a.at - b.at)
            .map(({ unlock }) => unlock);
    }, [matched, snapshot]);
    //  The locked ones fold into one line, but for a search, which shows
    //  all it finds, and the first hour's recipe, which the card names.
    const open = sorted.filter(
        (unlock) => readLock(unlock, snapshot) === null || unlock.item === lead,
    );
    const lockedCount = normal === "" ? sorted.length - open.length : 0;
    //  The fold names the place only where the place alone locks them.
    const isPlaceOnly = sorted.every((unlock) => {
        const lock = open.includes(unlock) ? null : readLock(unlock, snapshot);
        const isGunOwed =
            !!unlock.trades && (snapshot.traded[unlock.trades] ?? 0) < 1;
        return lock === null || (isPlaceWord(lock.short) && !isGunOwed);
    });
    const shown = lockedCount > 0 && !isUnfolded ? open : sorted;
    const selected = readSelected({
        shown,
        picked,
        lead,
        isOpen: (unlock) => readLock(unlock, snapshot) === null,
    });
    //  The recipe the player sees selected is the one kept, by its item:
    //  the first shown, or the first open one once a search hides the pick.
    //  So a craft that reorders the list never moves the selection under
    //  the player, and a new recipe starts at one batch.
    useEffect(() => {
        if (!selected || selected.item === picked) return;
        if (picked !== null) {
            setAmount(1);
            setIsMost(false);
        }
        setPicked(selected.item);
    }, [picked, selected]);
    const lock = selected ? readLock(selected, snapshot) : null;
    const most = selected ? readMostBatches(selected, snapshot.held) : 0;
    //  A locked recipe and a refit show one batch. Otherwise the amount
    //  picked, never past the most the bag affords.
    const ceiling = Math.max(most, 1);
    const count =
        lock || selected?.trades
            ? 1
            : isMost
              ? ceiling
              : Math.min(amount, ceiling);
    const canStep = !!selected && !lock && !selected.trades;
    const step = (by: number) => {
        if (!canStep) return;
        setAmount(Math.min(Math.max(count + by, 1), ceiling));
        setIsMost(false);
    };
    const isQueueFull = snapshot.orders.length >= craftOrdersMost;
    const isShort = selected
        ? listInputs(selected).some(
              (material) =>
                  snapshot.held[material] <
                  (selected.cost[material] ?? 0) * count,
          )
        : true;
    const canCraft = !!selected && !lock && !isShort && !isQueueFull;

    const craft = () => {
        if (!selected || !canCraft) return;
        const made = selected;
        const batches = count;
        void sendCommand(world, lanterns.commands.craft, {
            item: made.item,
            count: batches,
        }).then((result) => {
            if (result.status === CommandStatus.Accepted) {
                //  The queue and the bag show what it took.
                setLine(null);
                return;
            }
            if (result.status !== CommandStatus.Refused) {
                setLine(
                    "No answer came: look at your queue before crafting again.",
                );
                return;
            }
            const player = readLocalPlayer(world);
            setLine(
                isBenchRefusal(result.reason)
                    ? `${readCraftRefusalLine(result.reason, {
                          cost: multiplyCost(made.cost, batches),
                          held: player ? readMaterials(world, player) : {},
                          level: made.level,
                          hasTable:
                              !!player && isGroupTableInSight(world, player),
                      })}.`
                    : craftLines[result.reason],
            );
        });
    };
    const cancel = (id: number) =>
        void sendCommand(
            world,
            isAtTable
                ? lanterns.commands.cancelTableCraft
                : lanterns.commands.cancelCraft,
            { order: id },
        ).then((result) =>
            setLine(
                result.status === CommandStatus.Refused
                    ? `${cancelLines[result.reason]}.`
                    : null,
            ),
        );
    const select = (unlock: BenchUnlock) => {
        if (unlock.item !== selected?.item) {
            setAmount(1);
            setIsMost(false);
        }
        setPicked(unlock.item);
        setLine(null);
    };

    //  Up and down move in the list and Enter crafts while the focus is in
    //  the search field or the list, as a game's list takes them; left and
    //  right step the amount from the list, where no caret takes them.
    //  Heard before the walk, which leaves a key the pane took as handled.
    const keysRef = useRef({ shown, selected, select, craft, step });
    keysRef.current = { shown, selected, select, craft, step };
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const focus = document.activeElement;
            if (
                focus !== searchRef.current &&
                !isWithin(listRef.current, focus)
            )
                return;
            const keys = keysRef.current;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (keys.shown.length === 0) return;
                const at = keys.selected
                    ? keys.shown.indexOf(keys.selected)
                    : -1;
                const step = event.key === "ArrowDown" ? 1 : -1;
                const next =
                    keys.shown[
                        Math.min(Math.max(at + step, 0), keys.shown.length - 1)
                    ];
                if (next) keys.select(next);
            } else if (
                (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
                focus !== searchRef.current
            ) {
                event.preventDefault();
                keys.step(event.key === "ArrowRight" ? 1 : -1);
            } else if (
                event.key === "Tab" &&
                !event.shiftKey &&
                focus === searchRef.current
            ) {
                //  ponytail: the window moves the focus on Tab from any
                //  field, as a form's does; a game's search closes on it as
                //  from play. An engine field option that keeps the window's
                //  keys lifts this.
                event.preventDefault();
                if (!isKeyRepeat(event)) closeInventoryWindow();
            } else if (event.key === "Enter" && !event.isComposing) {
                event.preventDefault();
                //  A held Enter crafts once, not once a repeat.
                if (!isKeyRepeat(event)) keys.craft();
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, []);
    //  Opened from play or from another tab, the focus goes to the selected
    //  row, so the arrows and Enter work at once while the letters still
    //  walk. A field the player types in keeps it. In a window that is still
    //  hidden, the window does it as it shows, from the row's autofocus.
    useEffect(() => {
        const focus = document.activeElement;
        if (
            focus instanceof HTMLInputElement ||
            focus instanceof HTMLTextAreaElement ||
            (focus instanceof HTMLElement && focus.isContentEditable)
        )
            return;
        listRef.current
            ?.querySelector<HTMLElement>('[aria-pressed="true"]')
            ?.focus({ preventScroll: true });
    }, []);

    //  The rows the well hides below, read again as it scrolls.
    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        const read = () => {
            const row = list.firstElementChild?.getBoundingClientRect().height;
            const rest = list.scrollHeight - list.scrollTop - list.clientHeight;
            setBelow(row ? Math.max(Math.round(rest / row), 0) : 0);
        };
        read();
        list.addEventListener("scroll", read, { passive: true });
        return () => list.removeEventListener("scroll", read);
    }, [shown.length, isAtTable]);

    return (
        <Stack
            aria-label="Crafting"
            role="region"
            gap={Gap.None}
            align={Align.Stretch}
            className={`flex-none ${font}`}
            //  The recipe list takes what the search, the recipe, the queue
            //  and READY leave of the pane's height.
            style={{
                width: u(paneSize.width),
                height: u(paneSize.height),
                gap: u(8),
            }}
        >
            <TextField
                ref={searchRef}
                label="Search recipes"
                placeholder="Search recipes"
                value={query}
                onChange={setQuery}
                spellCheck={false}
                autoComplete="off"
                className="flex-none rounded-[2px] border-(--hud-edge) bg-[color-mix(in_srgb,var(--hud-plate),black_30%)] leading-[1.15] text-(--hud-ink) [--text-field:calc(var(--hud-unit)*15)] placeholder:text-(--hud-ink-muted) focus:border-(--hud-accent)"
                style={{ height: u(38), padding: `0 ${u(12)}` }}
            />
            <Stack
                gap={Gap.None}
                align={Align.Stretch}
                className="relative min-h-0 flex-1"
            >
                <Stack
                    ref={listRef}
                    role="group"
                    aria-label="Recipes"
                    gap={Gap.None}
                    align={Align.Stretch}
                    //  A thin bar in the ink says more rows wait below.
                    className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-color:var(--hud-ink-muted)_transparent] [scrollbar-width:thin] ${well}`}
                >
                    {shown.length === 0 ? (
                        <Text
                            as="p"
                            className={`m-auto text-center ${font}`}
                            style={type(14, muted)}
                        >
                            {`No recipe matches "${query.trim()}"`}
                        </Text>
                    ) : (
                        shown.map((unlock) => (
                            <RecipeRow
                                key={unlock.item}
                                unlock={unlock}
                                lock={readLock(unlock, snapshot)}
                                isSelected={unlock.item === selected?.item}
                                onSelect={() => select(unlock)}
                            />
                        ))
                    )}
                    {lockedCount > 0 && (
                        <FoldRow
                            count={lockedCount}
                            isPlaceOnly={!isAtTable && isPlaceOnly}
                            isUnfolded={isUnfolded}
                            onToggle={() => setIsUnfolded(!isUnfolded)}
                        />
                    )}
                </Stack>
                {below > 0 && (
                    //  The rows past the well's foot, counted over a fade, so
                    //  a list that scrolls says so.
                    <Row
                        aria-hidden
                        gap={Gap.None}
                        className="pointer-events-none absolute inset-x-px bottom-px justify-center bg-[linear-gradient(to_top,color-mix(in_srgb,var(--hud-plate),black_55%)_35%,transparent)]"
                        style={{ height: u(34), paddingTop: u(12) }}
                    >
                        <Text
                            className={`hud-label ${font}`}
                            style={type(11, muted)}
                        >
                            {`${below} more below`}
                        </Text>
                    </Row>
                )}
            </Stack>
            <RecipeDetail
                unlock={selected}
                lock={lock}
                held={snapshot.held}
                embers={snapshot.embers}
                traded={snapshot.traded}
                count={count}
                isMost={isMost}
                most={most}
                canStep={canStep}
                isQueueFull={isQueueFull}
                isWaiting={snapshot.isWaiting}
                canCraft={canCraft}
                onStep={step}
                onMost={() => {
                    if (!canStep || most < 1) return;
                    setIsMost(true);
                }}
                onCraft={craft}
            />
            <QueueStrip snapshot={snapshot} line={line} onCancel={cancel} />
            {ready}
        </Stack>
    );
}

/** The list's last line: how many recipes are locked, which a press shows
 *  or folds away again. */
function FoldRow({
    count,
    isPlaceOnly,
    isUnfolded,
    onToggle,
}: {
    count: number;
    /** Whether only the place locks them, which the line then names. */
    isPlaceOnly: boolean;
    isUnfolded: boolean;
    onToggle: () => void;
}) {
    const line = isUnfolded
        ? "Hide the locked ones"
        : isPlaceOnly
          ? `${count} more at a crafting table`
          : `${count} more locked`;
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={line}
            onPress={onToggle}
            classNames={{ icon: "w-full" }}
            className="flex-none transform-none! justify-start rounded-none border-l-2 border-transparent outline-none focus-visible:ring-0 focus-visible:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_10%)] pointer-fine:hover:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_7%)]"
            style={{ height: u(rowHeight), padding: `0 ${u(10)}` }}
        >
            <Row gap={Gap.None} className="w-full" style={{ gap: u(10) }}>
                <Row
                    gap={Gap.None}
                    className="flex-none justify-center"
                    style={{ width: u(rowPicture) }}
                >
                    <Icon
                        name="lock"
                        className="size-[calc(var(--hud-unit)*12)] stroke-[1.75] text-(--hud-ink-muted) [filter:none]"
                    />
                </Row>
                <Text
                    className={`min-w-0 flex-1 truncate text-left ${font}`}
                    style={type(14, muted)}
                >
                    {line}
                </Text>
                <Icon
                    name={isUnfolded ? "arrow-big-up" : "arrow-big-down"}
                    className={`${glyph} flex-none text-(--hud-ink-muted)`}
                />
            </Row>
        </Button>
    );
}

/** One row of the list: the item's picture and name, and its time, or
 *  what it waits for. One height, locked or open. */
function RecipeRow({
    unlock,
    lock,
    isSelected,
    onSelect,
}: {
    unlock: BenchUnlock;
    lock: Lock | null;
    isSelected: boolean;
    onSelect: () => void;
}) {
    const name =
        unlock.count > 1
            ? `${unlock.displayName} ×${unlock.count}`
            : unlock.displayName;
    const ref = useRef<HTMLDivElement>(null);
    //  The selected row in view and, while the list holds the focus, the
    //  focused row, as a list a key moves through keeps both. It also
    //  carries the window's autofocus: the browser refuses focus while the
    //  window's frame stands hidden for its first frame, so the window
    //  focuses the marked row once it shows. Set by hand, since React's
    //  autoFocus writes no attribute.
    useEffect(() => {
        const row = ref.current;
        const button = row?.querySelector<HTMLElement>("button");
        if (!isSelected || !row || !button) return;
        button.setAttribute("autofocus", "");
        row.scrollIntoView?.({ block: "nearest" });
        if (row.parentElement?.contains(document.activeElement))
            button.focus({ preventScroll: true });
        return () => button.removeAttribute("autofocus");
    }, [isSelected]);
    return (
        <Stack
            ref={ref}
            gap={Gap.None}
            align={Align.Stretch}
            //  Clear of the fade at the list's foot.
            className="scroll-mb-[calc(var(--hud-unit)*28)]"
        >
            <Button
                variant={ButtonVariant.Plain}
                //  Never false: Button halves a row it reads as off.
                pressed={isSelected || undefined}
                label={`${name}${lock ? `, ${lock.short}` : ""}`}
                onPress={onSelect}
                //  The face spans the row, so the time or the lock sits at
                //  its right edge. A row lights on a hover and never grows,
                //  which would widen the list past its scroller.
                classNames={{ icon: "w-full" }}
                className={`flex-none transform-none! justify-start rounded-none border-l-2 outline-none focus-visible:ring-0 focus-visible:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_10%)] ${
                    isSelected
                        ? "border-(--hud-accent) bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_14%)]"
                        : "border-transparent pointer-fine:hover:bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_7%)]"
                }`}
                style={{ height: u(rowHeight), padding: `0 ${u(10)}` }}
            >
                <Row gap={Gap.None} className="w-full" style={{ gap: u(10) }}>
                    <Row
                        gap={Gap.None}
                        className={`flex-none justify-center ${lock ? "opacity-60" : ""}`}
                        style={{
                            width: u(rowPicture),
                            height: u(rowPicture),
                        }}
                    >
                        <CraftPicture
                            item={unlock.item}
                            flat={unlock.icon}
                            glyphClassName={`${glyph} text-(--hud-ink)`}
                            pictureClassName="size-full"
                        />
                    </Row>
                    <Text
                        className={`min-w-0 flex-1 truncate text-left font-medium ${font}`}
                        style={type(15, lock ? muted : "var(--hud-ink)")}
                    >
                        {name}
                    </Text>
                    {lock ? (
                        <Row
                            gap={Gap.None}
                            className="flex-none"
                            style={{ gap: u(4) }}
                        >
                            <Icon
                                name="lock"
                                className="size-[calc(var(--hud-unit)*12)] stroke-[1.75] text-(--hud-ink-muted) [filter:none]"
                            />
                            <Text
                                className={`hud-label ${font}`}
                                style={type(13, muted)}
                            >
                                {lock.short}
                            </Text>
                        </Row>
                    ) : (
                        <Text
                            className={`hud-number flex-none ${font}`}
                            style={type(13, muted)}
                        >
                            {formatSeconds(craftSeconds[unlock.item])}
                        </Text>
                    )}
                </Row>
            </Button>
        </Stack>
    );
}

/** One input's line: its picture and name, the need for the amount and
 *  what the player holds, red where it is short. */
function NeedRow({
    item,
    icon,
    name,
    need,
    have,
    split,
}: {
    item: string;
    icon: string;
    name: string;
    need: number;
    have: number;
    /** Embers' have, carried and banked, shown under their total. */
    split?: { carried: number; banked: number };
}) {
    const row = (
        <Row
            role="row"
            aria-label={name}
            gap={Gap.None}
            style={{ height: u(22), gap: u(8) }}
        >
            <Row
                gap={Gap.None}
                className="flex-none justify-center"
                style={{ width: u(20), height: u(20) }}
            >
                <CraftPicture
                    item={item}
                    flat={icon}
                    glyphClassName={`${glyph} text-(--hud-ink-muted)`}
                    pictureClassName="size-full"
                />
            </Row>
            <Text className={`flex-1 ${font}`} style={type(14)}>
                {name}
            </Text>
            <Text
                className={`hud-number text-right ${font}`}
                style={{ ...type(14), width: u(56) }}
            >
                {need}
            </Text>
            <Text
                className={`hud-number text-right ${font}`}
                style={{
                    ...type(14, have < need ? harm : muted),
                    width: u(56),
                }}
            >
                {have}
            </Text>
        </Row>
    );
    if (!split) return row;
    //  All the player has stands in the column, and how it splits reads
    //  small on a row under it, so the two counts never stand in for the
    //  need.
    return (
        <>
            {row}
            <Row
                role="row"
                aria-label={`${name} carried and banked`}
                gap={Gap.None}
                justify={Justify.End}
                style={{ height: u(16) }}
            >
                <Text className={`hud-number ${font}`} style={type(12, muted)}>
                    {`${split.carried} carried · ${split.banked} banked`}
                </Text>
            </Row>
        </>
    );
}

/** The selected recipe: its output, time and what it does, each input's
 *  need and have, the amount, and Craft, or what it waits for. */
function RecipeDetail({
    unlock,
    lock,
    held,
    embers,
    traded: tradedHeld,
    count,
    isMost,
    most,
    canStep,
    isQueueFull,
    isWaiting,
    canCraft,
    onStep,
    onMost,
    onCraft,
}: {
    unlock: BenchUnlock | null;
    lock: Lock | null;
    held: Snapshot["held"];
    embers: Snapshot["embers"];
    traded: Snapshot["traded"];
    count: number;
    isMost: boolean;
    most: number;
    canStep: boolean;
    isQueueFull: boolean;
    isWaiting: boolean;
    canCraft: boolean;
    onStep: (by: number) => void;
    onMost: () => void;
    onCraft: () => void;
}) {
    const seconds = unlock ? craftSeconds[unlock.item] : 0;
    const traded = unlock?.trades ? readItem(unlock.trades) : null;
    const effect = unlock ? readEffectLine(unlock) : null;
    return (
        <Stack
            role="region"
            aria-label="Recipe"
            gap={Gap.None}
            align={Align.Stretch}
            className={`flex-none ${well}`}
            style={{ height: u(246), padding: u(12), gap: u(8) }}
        >
            {unlock && (
                <>
                    <Row gap={Gap.None} style={{ gap: u(12) }}>
                        <Row
                            gap={Gap.None}
                            className={`flex-none justify-center rounded-[2px] border border-(--hud-edge) bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_8%)] ${lock ? "opacity-70" : ""}`}
                            style={{
                                width: u(52),
                                height: u(52),
                                padding: u(4),
                            }}
                        >
                            <CraftPicture
                                item={unlock.item}
                                flat={unlock.icon}
                                glyphClassName={`${glyph} text-(--hud-ink)`}
                                pictureClassName="size-full"
                            />
                        </Row>
                        <Stack
                            gap={Gap.None}
                            align={Align.Start}
                            className="min-w-0 flex-1"
                            style={{ gap: u(3) }}
                        >
                            <Text
                                className={`hud-label truncate ${font}`}
                                style={type(18)}
                            >
                                {unlock.count * count > 1
                                    ? `${unlock.displayName} ×${unlock.count * count}`
                                    : unlock.displayName}
                            </Text>
                            <Text className={font} style={type(13, muted)}>
                                {madeAnywhere.has(unlock.item)
                                    ? "Made anywhere"
                                    : "Made at your crafting table"}
                            </Text>
                            <Text
                                className={`truncate ${font}`}
                                style={{ ...type(13), height: u(15) }}
                            >
                                {effect ?? ""}
                            </Text>
                        </Stack>
                        <Row
                            gap={Gap.None}
                            className="flex-none self-start"
                            style={{ gap: u(5) }}
                        >
                            <Icon
                                name="timer"
                                className={`${glyph} text-(--hud-ink-muted)`}
                            />
                            <Text
                                className={`hud-number ${font}`}
                                style={type(15)}
                            >
                                {formatSeconds(seconds * count)}
                            </Text>
                        </Row>
                    </Row>
                    <Stack
                        role="table"
                        aria-label="Needs"
                        gap={Gap.None}
                        align={Align.Stretch}
                        //  Three inputs and the embers' split, whichever
                        //  recipe is picked, so the list above never moves.
                        style={{ height: u(104), gap: u(2) }}
                    >
                        <Row gap={Gap.None} style={{ gap: u(8) }}>
                            <Text
                                className={`hud-label flex-1 ${font}`}
                                style={type(12, muted)}
                            >
                                Takes
                            </Text>
                            <Text
                                className={`hud-label text-right ${font}`}
                                style={{ ...type(12, muted), width: u(56) }}
                            >
                                Need
                            </Text>
                            <Text
                                className={`hud-label text-right ${font}`}
                                style={{ ...type(12, muted), width: u(56) }}
                            >
                                Have
                            </Text>
                        </Row>
                        {listInputs(unlock).map((material) => (
                            <NeedRow
                                key={material}
                                item={material}
                                icon={materialNames[material].icon}
                                name={materialNames[material].displayName}
                                need={(unlock.cost[material] ?? 0) * count}
                                have={held[material]}
                                {...(material === Material.Ember && {
                                    split: embers,
                                })}
                            />
                        ))}
                        {unlock.trades && traded && (
                            <NeedRow
                                item={unlock.trades}
                                icon={traded.icon ?? "hammer"}
                                name={`The ${traded.displayName}, refit`}
                                need={1}
                                have={tradedHeld[unlock.trades] ?? 0}
                            />
                        )}
                    </Stack>
                    <Row
                        gap={Gap.None}
                        className="mt-auto"
                        style={{ gap: u(8), height: u(38) }}
                    >
                        {lock ? (
                            <Row
                                gap={Gap.None}
                                className="h-full flex-1 rounded-[2px] border border-[color-mix(in_srgb,var(--hud-accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--hud-accent)_8%,transparent)]"
                                style={{ gap: u(8), padding: `0 ${u(10)}` }}
                            >
                                <Icon
                                    name="lock"
                                    className={`${glyph} flex-none text-(--hud-accent)`}
                                />
                                <Text
                                    className={`truncate ${font}`}
                                    style={type(14)}
                                >
                                    {lock.line}
                                </Text>
                            </Row>
                        ) : (
                            <>
                                <AmountStepper
                                    count={count}
                                    isMost={isMost}
                                    most={most}
                                    canStep={canStep}
                                    onStep={onStep}
                                    onMost={onMost}
                                />
                                <Button
                                    variant={ButtonVariant.Plain}
                                    disabled={!canCraft}
                                    label={`Craft ${count} ${unlock.displayName}`}
                                    onPress={onCraft}
                                    //  Quieter while the queue waits on a
                                    //  full bag: it still queues, behind.
                                    className={`ml-auto h-full rounded-[2px] border ${
                                        !canCraft
                                            ? "border-transparent bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-ink)_10%)] text-(--hud-ink-muted)"
                                            : isWaiting
                                              ? "border-(--hud-accent) bg-transparent text-(--hud-accent) pointer-fine:hover:bg-[color-mix(in_srgb,var(--hud-accent)_14%,transparent)]"
                                              : "border-transparent bg-(--hud-accent) text-(--hud-accent-ink) pointer-fine:hover:bg-(--hud-accent-hot)"
                                    }`}
                                    style={{ padding: `0 ${u(14)}` }}
                                >
                                    <Row gap={Gap.None} style={{ gap: u(8) }}>
                                        <Text
                                            className={`rounded-[2px] border border-current opacity-70 ${font}`}
                                            style={{
                                                ...type(10, "inherit"),
                                                padding: `${u(1)} ${u(4)}`,
                                            }}
                                        >
                                            Enter
                                        </Text>
                                        <Text
                                            className={`hud-label ${font}`}
                                            style={type(16, "inherit")}
                                        >
                                            {isQueueFull
                                                ? "Queue full"
                                                : "Craft"}
                                        </Text>
                                    </Row>
                                </Button>
                            </>
                        )}
                    </Row>
                </>
            )}
        </Stack>
    );
}

/** The amount as Rust's quick craft steps it: fewer, the count, more, and
 *  the most the bag affords at a press. A refit and a locked row stay at
 *  one. */
function AmountStepper({
    count,
    isMost,
    most,
    canStep,
    onStep,
    onMost,
}: {
    count: number;
    isMost: boolean;
    most: number;
    canStep: boolean;
    onStep: (by: number) => void;
    onMost: () => void;
}) {
    const ceiling = Math.max(most, 1);
    const box =
        "h-full justify-center rounded-[2px] border disabled:opacity-35";
    const plain = `${box} border-(--hud-edge) text-(--hud-ink) pointer-fine:hover:border-(--hud-ink-muted)`;
    return (
        <Row
            role="group"
            aria-label="Amount"
            gap={Gap.None}
            className="h-full"
            style={{ gap: u(4) }}
        >
            <Button
                variant={ButtonVariant.Plain}
                label="Fewer"
                disabled={!canStep || count <= 1}
                onPress={() => onStep(-1)}
                className={plain}
                style={{ width: u(34) }}
            >
                <Text className={font} style={type(18, "inherit")}>
                    −
                </Text>
            </Button>
            <Row
                role="status"
                aria-label="Amount"
                gap={Gap.None}
                className="h-full justify-center rounded-[2px] bg-[color-mix(in_srgb,var(--hud-plate),black_40%)]"
                style={{ width: u(44) }}
            >
                <Text className={`hud-number ${font}`} style={type(16)}>
                    {count}
                </Text>
            </Row>
            <Button
                variant={ButtonVariant.Plain}
                label="More"
                disabled={!canStep || count >= ceiling}
                onPress={() => onStep(1)}
                className={plain}
                style={{ width: u(34) }}
            >
                <Icon
                    name="plus"
                    className="size-[calc(var(--hud-unit)*14)] stroke-2 [filter:none]"
                />
            </Button>
            <Button
                variant={ButtonVariant.Plain}
                pressed={(canStep && isMost) || undefined}
                label={`Max ${most}`}
                disabled={!canStep || most < 1}
                onPress={onMost}
                className={`${box} ${
                    canStep && isMost
                        ? "border-(--hud-accent) text-(--hud-accent)"
                        : "border-(--hud-edge) text-(--hud-ink) pointer-fine:hover:border-(--hud-ink-muted)"
                }`}
                style={{ padding: `0 ${u(8)}` }}
            >
                <Text
                    className={`hud-label ${font}`}
                    style={type(12, "inherit")}
                >
                    {canStep ? `Max ${most}` : "Max"}
                </Text>
            </Button>
        </Row>
    );
}

/** The queue: a cell an order, the head's time and fill on its cell, and a
 *  press on a cell cancels its order. Under it, the pane's one line: a
 *  refusal, the full bag, or how to cancel. */
function QueueStrip({
    snapshot,
    line,
    onCancel,
}: {
    snapshot: Snapshot;
    line: string | null;
    onCancel: (id: number) => void;
}) {
    const { orders, isWaiting, headSeconds, totalSeconds } = snapshot;
    const isAtTable = snapshot.table !== null;
    const name = isAtTable ? "Making" : "Queue";
    const full = isAtTable ? "No room" : "Bag full";
    const hint =
        line ??
        (isWaiting
            ? isAtTable
                ? "No room at the table: take what is ready and it goes on"
                : "Bag full: make room and the queue goes on"
            : orders.some(({ isOwn }) => isOwn)
              ? "Click your order to cancel it: what it took comes back"
              : "");
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className="flex-none"
            style={{ gap: u(6) }}
        >
            <Row gap={Gap.None} style={{ gap: u(8) }}>
                <Text className={`hud-label ${font}`} style={type(13)}>
                    {name}
                </Text>
                <Text className="block h-px flex-1 bg-(--hud-edge)"> </Text>
                <Text
                    className={`hud-number ${font}`}
                    style={type(13, isWaiting ? harm : muted)}
                >
                    {isWaiting
                        ? full
                        : orders.length > 0
                          ? `${orders.length} of ${craftOrdersMost} · ${formatSeconds(totalSeconds)} in all`
                          : `0 of ${craftOrdersMost}`}
                </Text>
            </Row>
            <Row
                role="list"
                aria-label={name}
                gap={Gap.None}
                align={Align.Start}
                style={{ gap: u(6), minHeight: u(queueCell) }}
            >
                {Array.from(
                    { length: Math.max(orders.length, queueShown) },
                    (_, at) => {
                        const order = orders[at];
                        if (!order)
                            return (
                                <Stack
                                    key={`empty-${at}`}
                                    gap={Gap.None}
                                    //  An open place, drawn as the bag's empty
                                    //  cell.
                                    className="flex-none rounded-[2px] border border-(--hud-edge) bg-[color-mix(in_srgb,var(--hud-plate)_45%,transparent)]"
                                    style={{
                                        width: u(queueCell),
                                        height: u(queueCell),
                                    }}
                                >
                                    {null}
                                </Stack>
                            );
                        return (
                            <QueueCell
                                key={order.id}
                                order={order}
                                isHead={at === 0}
                                isWaiting={isWaiting}
                                headSeconds={headSeconds}
                                onCancel={onCancel}
                            />
                        );
                    },
                )}
            </Row>
            <Text
                as="p"
                aria-label="Craft line"
                className={`truncate ${font}`}
                style={{
                    ...type(12, line || isWaiting ? harm : muted),
                    height: u(14),
                }}
            >
                {hint}
            </Text>
        </Stack>
    );
}

/** One order's cell: its picture and count, the head's time as a badge
 *  over its fill, as Rust marks its running craft, and a press cancels
 *  it. */
function QueueCell({
    order,
    isHead,
    isWaiting,
    headSeconds,
    onCancel,
}: {
    order: Snapshot["orders"][number];
    isHead: boolean;
    isWaiting: boolean;
    headSeconds: number;
    onCancel: (id: number) => void;
}) {
    const unlock = benchUnlocks.find((row) => row.item === order.item);
    const name = unlock?.displayName ?? order.item;
    const batch = craftSeconds[order.item];
    return (
        <Stack
            role="listitem"
            aria-label={`${order.count} ${name}`}
            gap={Gap.None}
            className="flex-none"
            style={{ width: u(queueCell) }}
        >
            <Button
                variant={ButtonVariant.Plain}
                label={order.isOwn ? `Cancel ${name}` : name}
                disabled={!order.isOwn}
                onPress={() => onCancel(order.id)}
                //  Another member's order reads as clearly: it only takes no
                //  press.
                className={`group relative overflow-hidden rounded-[2px] border disabled:opacity-100 bg-[color-mix(in_srgb,var(--hud-plate),black_20%)] ${
                    isHead
                        ? isWaiting
                            ? "border-(--hud-harm-ink)"
                            : "border-(--hud-accent)"
                        : "border-(--hud-edge)"
                }`}
                style={{ width: u(queueCell), height: u(queueCell) }}
            >
                {/*  The head's rim fills round its cell as it is made, as
                     a hotbar cell's cooldown sweeps, and runs on its own
                     between the pane's reads. */}
                {isHead && !isWaiting && (
                    <CooldownRim
                        cooldown={{
                            seconds: batch,
                            remainingSeconds: Math.min(headSeconds, batch),
                        }}
                        className={paneRing}
                    />
                )}
                <Row
                    gap={Gap.None}
                    className="relative justify-center"
                    style={{ width: u(42), height: u(42) }}
                >
                    <CraftPicture
                        item={order.item}
                        flat={unlock?.icon ?? "hammer"}
                        glyphClassName={`${glyph} text-(--hud-ink)`}
                        pictureClassName="size-full"
                    />
                </Row>
                {isHead && (
                    <Text
                        className={`hud-number absolute top-0 left-0 rounded-br-[2px] ${font} ${
                            isWaiting
                                ? "bg-(--hud-harm-ink)"
                                : "bg-(--hud-accent)"
                        } text-(--hud-accent-ink)`}
                        style={{
                            ...type(11, "inherit"),
                            padding: `${u(1)} ${u(3)}`,
                        }}
                    >
                        {isWaiting ? "Full" : formatSeconds(headSeconds)}
                    </Text>
                )}
                <Text
                    className={`hud-number absolute right-[calc(var(--hud-unit)*3)] bottom-[calc(var(--hud-unit)*1)] ${font}`}
                    style={type(12)}
                >
                    {`×${order.count}`}
                </Text>
                {order.isOwn && (
                    <>
                        <Icon
                            name="x"
                            className="absolute top-[calc(var(--hud-unit)*2)] right-[calc(var(--hud-unit)*2)] size-[calc(var(--hud-unit)*10)] stroke-[2.5] text-(--hud-ink-muted) [filter:none]"
                        />
                        <Row
                            gap={Gap.None}
                            className="absolute inset-0 hidden justify-center bg-[rgb(0_0_0/60%)] group-hover:flex group-focus-visible:flex"
                        >
                            <Icon
                                name="x"
                                className={`${glyph} text-(--hud-ink)`}
                            />
                        </Row>
                    </>
                )}
            </Button>
        </Stack>
    );
}

/** An open table's READY slots, which `CraftingPane` takes as `ready`. */
export function ReadySlots() {
    return <OpenStorageGrid columns={readySlots} title="Ready at the table" />;
}
