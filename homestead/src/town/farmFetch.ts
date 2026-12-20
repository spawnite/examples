import {
    core,
    findCharacter,
    openPlayerRecord,
    OpenPlayerRecordRefusal,
    PlayerRecordCommitOutcome,
    type Entity,
    type OpenedPlayerRecord,
    type World,
} from "@spawnite/engine";
import { inventory } from "@spawnite/engine/inventory";
import {
    DoorRefusal,
    packTownLoad,
    readTravellingStock,
    townTrips,
} from "../farm/townDoor";
import type { TradeStock } from "./trade";

//  The town's fetch from the farm, as the town fetch design draws it: the
//  town's page opens the farm's bag, wallet and trip note in a world of
//  their own, beside its seat, sends the pick through the door's core in
//  one commit, and lets the record go. The town bag takes the load as it
//  takes the door's.

/** The saves a fetch opens: the bag, the wallet and the trip note. */
const fetchSaves = [inventory.saves.bag, core.saves.wallet, townTrips];

/** The farm a fetch opened: its record, the entity its bag is on, and
 *  what can travel. */
export interface OpenedFarm {
    record: OpenedPlayerRecord;
    character: Entity;
    stock: TradeStock;
}

/** What `openFarm` takes. */
export interface OpenFarmOptions {
    /** Take the farm from a tab that holds it, once the player said yes. */
    takeOver?: boolean;
    signal?: AbortSignal;
}

/** Opens the local player's farm for a fetch, or answers why not. */
export async function openFarm(
    world: World,
    { takeOver = false, signal }: OpenFarmOptions = {},
): Promise<OpenedFarm | OpenPlayerRecordRefusal> {
    const opened = await openPlayerRecord(world, {
        saves: fetchSaves,
        takeOver,
        signal,
    });
    if (!opened.isOpen) return opened.refusal;
    const { record } = opened;
    //  A record that never stored a bag keeps no `main`: its coins are on
    //  the player, and nothing else can travel.
    const character =
        findCharacter(record.world, record.player) ?? record.player;
    return {
        record,
        character,
        stock: readTravellingStock(record.world, character),
    };
}

/** How a fetch's commit went: the platform's outcome, and the door's
 *  refusal where it sent nothing. */
export interface FetchResult {
    outcome: PlayerRecordCommitOutcome;
    refusal: DoorRefusal | null;
    /** The send's id, which the town bag's take of it carries. */
    id: string;
}

/** The prefix of a fetch's send id, beside the door's `door-`. */
export const fetchIdPrefix = "fetch-";

/** Sends `pick` from `farm` to the town bag in one commit. The caller
 *  closes the farm after, whatever the answer. */
export async function fetchFromFarm(
    farm: OpenedFarm,
    pick: TradeStock,
): Promise<FetchResult> {
    const id = `${fetchIdPrefix}${crypto.randomUUID()}`;
    const { world, player } = farm.record;
    //  `packTownLoad` checks the pick before its debit, so a debit that
    //  comes up short is a bug, and the commit rejects with it.
    const sent = await farm.record.commit((writer) =>
        packTownLoad(writer, {
            world,
            player,
            character: farm.character,
            pick,
            id,
        }),
    );
    return { outcome: sent.outcome, refusal: sent.result, id };
}
