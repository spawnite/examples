import { Refusal, type DeclaredRefusalOf } from "@spawnite/engine/core";
import { BenchRefusal } from "./bench";
import { tableRefusalLines, TableRefusal } from "../home/table";
import { CancelCraftRefusal, craftOrdersMost } from "./craftQueue";
import { LanternRefusal, type PlantRefusal } from "./claims";
import { FeedRefusal, topLevel } from "./lantern";
import { downedLine } from "../deep/downed";
import type { night } from "../night/night.plugin";
import { PutRefusal, TakeRefusal } from "../night/setup";
import { materialNames } from "../gathering/kinds";
import { Material, type Materials } from "../gathering/resources";

//  The line a HUD shows for each refusal of the lanterns' and the night's
//  commands: one table a command, which a page spreads over the engine's
//  own lines.

/** A line for each refusal of a planting. */
export const plantRefusalLines: Record<PlantRefusal | Refusal.Downed, string> =
    {
        [LanternRefusal.OutsideLine]:
            "Too near the line: the Deep lies past it",
        [LanternRefusal.MapEdge]: "Too near the edge of the world",
        [LanternRefusal.InPlaza]: "Too near the Pine: the plaza is everyone's",
        [LanternRefusal.NearRoad]: "Too near a road",
        [LanternRefusal.NearArrival]: "Too near where newcomers arrive",
        [LanternRefusal.OthersLand]: "Too near another group's land",
        [LanternRefusal.HomeExists]:
            "Your group keeps its home: a group plants one lantern",
        [LanternRefusal.LeaderHere]:
            "Your leader is here: the leader plants your group's lantern",
        [LanternRefusal.Marked]: "Not while you carry the combat mark",
        [LanternRefusal.NoGround]: "No ground there",
        [LanternRefusal.Steep]: "The ground is too steep",
        [LanternRefusal.InWater]: "Plant it on dry ground",
        [Refusal.OutOfRange]: "Too far away: walk closer",
        [Refusal.Downed]: downedLine,
    };

/** A line for each refusal of a night's start. */
export const startRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.start>,
    string
> = {
    "not-now": "The night just ended: start again in a moment",
    "already-rung":
        "This night can start at nightfall: the home held one today",
    "at-top": `This home is already at level ${topLevel}. Replay this level`,
    resting: "The bell rests after the lost night",
    "not-open": "Hold this night at the difficulty before to open that one",
    "no-lantern": "The lantern is dark: feed it first",
    "too-far": "Start it from inside the ring",
    "not-yours": "Only this home's members start its night",
    fought: "This home's night is being fought",
    changed: "The night was changed: look again before you start it",
    short: "The lantern holds too little to start",
    "no-spark": "The lantern needs a spark to rise",
    downed: "Nobody starts a night while knocked out",
    "first-bandages": "First, make 2 bandages: Crafting makes them anywhere",
    waiting: "Your home waits its turn: start when a place is held for it",
    "no-room":
        "The room is too full for this night. Try again while it is your turn.",
};

/** A line for each refusal of something put into the lantern. */
export const putRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.putIn>,
    string
> = {
    "not-now": "Nothing goes in while the night is fought",
    "not-yours": "Only this home's members put things in its lantern",
    [PutRefusal.TooFar]: "Put it in from inside the ring",
    [PutRefusal.Full]: "Eight stand in the ring already",
    [PutRefusal.NotNeeded]: "The lantern needs no more of it",
    [PutRefusal.TooFew]: "You have none to put in",
    downed: downedLine,
};

/** A line for each refusal of something taken back from the lantern. */
export const takeRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.takeBack>,
    string
> = {
    "not-now": "Nothing comes out while the night is fought",
    "not-yours": "Only this home's members take things from its lantern",
    [TakeRefusal.TooFar]: "Take it back from inside the ring",
    [TakeRefusal.NoneIn]: "You have none of it in the lantern",
    [TakeRefusal.BagFull]: "Your bag has no room for it",
    downed: downedLine,
};

/** A line for each refusal of a night picked. */
export const pickRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.pickNight>,
    string
> = {
    "not-now": "The night is fought: it stays as it is",
    "not-yours": "Only this home's members set up its night",
    "not-open": "Hold this night at the difficulty before to open that one",
    downed: downedLine,
};

/** A line for each refusal of an ask to join a night. */
export const enrolRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.enrol>,
    string
> = {
    "not-now": "This night has started: nobody joins it now",
    "too-far": "Ask to join from inside a home's circle",
    closed: "This home's night is closed to helpers",
    removed: "This home took you off its card for this night",
    full: "This night's list is full: eight fight it",
    "first-night":
        "This home fights its first night alone: ask from its second",
    downed: downedLine,
};

/** A line for each refusal of a helper's removal from the night. */
export const dismissRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.dismiss>,
    string
> = {
    "not-now": "Helpers come off the night only before it starts",
    "not-yours": "Only this home's members take a helper off its card",
    "not-a-helper": "That player is not on this home's card",
    downed: downedLine,
};

/** A line for each refusal of a night opened or closed. */
export const openNightRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.openNight>,
    string
> = {
    "not-now": "The night has started: it stays as it was",
    "not-yours": "Only this home's members open or close its night",
    downed: downedLine,
};

/** A line for each refusal of a stop to a ring's wait. */
export const stopWaitingRefusalLines: Record<
    DeclaredRefusalOf<typeof night.commands.stopWaiting>,
    string
> = {
    "no-wait": "Your home is not waiting: its night has started or gone",
    "not-yours": "Only this home's members stop its wait",
    downed: downedLine,
};

/** A line for each refusal at the bench. */
export const craftRefusalLines: Record<BenchRefusal | Refusal.Downed, string> =
    {
        [BenchRefusal.Locked]: "Your lanterns have not reached its level",
        [BenchRefusal.NoBench]:
            "Make it at a crafting table under your home's roof",
        [BenchRefusal.HomeGone]: tableRefusalLines[TableRefusal.Night],
        [BenchRefusal.TableNoCover]: tableRefusalLines[TableRefusal.NoCover],
        [BenchRefusal.TableNotBack]: tableRefusalLines[TableRefusal.NotBack],
        [BenchRefusal.TableTier]:
            "Your crafting table grows with your lantern: raise it to make this",
        [BenchRefusal.QueueFull]: `Your queue holds ${craftOrdersMost} crafts: wait for one or cancel one`,
        [BenchRefusal.OneAtATime]: "A refit is made one at a time",
        [BenchRefusal.NotEnough]: "You hold too little to make it",
        [BenchRefusal.NoGunToRefit]: "Your bag holds no gun to refit",
        [BenchRefusal.NoToolToRefit]:
            "Your bag holds no tool to refit: it takes the tier before it",
        [Refusal.Downed]: downedLine,
    };

/** A line for each refusal of a cancel. */
export const cancelCraftRefusalLines: Record<
    CancelCraftRefusal | Refusal.Downed,
    string
> = {
    [CancelCraftRefusal.NoOrder]: "It is made already",
    [CancelCraftRefusal.NotYours]: "Only whoever ordered it cancels it",
    [CancelCraftRefusal.BagFull]:
        "Your bag has no room for its materials: make room, then cancel it",
    [Refusal.Downed]: downedLine,
};

/** A line for each refusal of a feed. */
export const feedRefusalLines: Record<FeedRefusal | Refusal.Downed, string> = {
    [FeedRefusal.NoLantern]: "Feed it at your lantern, in its light",
    [FeedRefusal.NoEmbers]: "You have no embers, carried or banked",
    [FeedRefusal.Full]: "Its tank is full",
    [FeedRefusal.NightCalled]:
        "Its tank stands still through the night: feed it after the night ends",
    [Refusal.Downed]: downedLine,
};

/** A wait as a refusal line says it: seconds under a minute, else whole
 *  minutes, rounded up. */
export function formatWait(seconds: number): string {
    if (seconds < 60) return `${Math.max(Math.ceil(seconds), 1)} s`;
    return `${Math.ceil(seconds / 60)} min`;
}

/** What `cost` lacks beyond `held`, as a line's words, such as "3 more
 *  ember and 8 more wood"; empty where nothing is missing. */
function formatMissing(cost: Materials, held: Materials) {
    const missing = Object.values(Material).flatMap((material) => {
        const short = (cost[material] ?? 0) - (held[material] ?? 0);
        return short > 0
            ? [
                  `${short} more ${materialNames[material].displayName.toLowerCase()}`,
              ]
            : [];
    });
    if (missing.length < 2) return missing.join("");
    return `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;
}

/** What a craft's refusal line reads beside its reason: the row's cost
 *  and level, what the bag holds, and whether the player's group has a
 *  crafting table, so a craft away from one names the next action. */
export interface CraftRefusalContext {
    cost: Materials;
    held: Materials;
    level: number;
    /** Whether a crafting table of the player's group is in sight. */
    hasTable?: boolean;
}

/** The next action for a recipe made only at a table, away from one:
 *  stand at the group's table in sight, else make it at a table under
 *  the home's roof, which says neither that one stands nor that none
 *  does, and rules out another group's. */
export function readTableNextLine(hasTable: boolean): string {
    return hasTable
        ? "Stand at your crafting table to make it"
        : craftRefusalLines[BenchRefusal.NoBench];
}

/** A craft's refusal line, naming what is missing and the next action:
 *  the materials the bag lacks, the level the row opens at, or the table
 *  to build or stand at; every other reason its table line. */
export function readCraftRefusalLine(
    reason: keyof typeof craftRefusalLines,
    { cost, held, level, hasTable = false }: CraftRefusalContext,
): string {
    if (reason === BenchRefusal.NoBench) return readTableNextLine(hasTable);
    if (reason === BenchRefusal.NotEnough) {
        const missing = formatMissing(cost, held);
        if (missing) return `Needs ${missing}: gather them, then make it`;
    }
    if (reason === BenchRefusal.Locked)
        return `Opens at level ${level}: raise your lantern, then make it`;
    return craftRefusalLines[reason];
}
