import {
    createSaveSession,
    SaveHost,
    SaveRecordPart,
    type GameDescriptor,
} from "@spawnite/engine/core";
import type { WritableWorld } from "@spawnite/engine/testing";
import { type SaveRecord } from "@spawnite/schema";

//  A world's record as a room that holds the world keeps it, measured
//  apart from the player's records, as in the game.

/** What `openWorldRecord` takes beside the world and its record. */
export interface WorldRecordOptions {
    /** The game whose saves the session keeps; the world's own by default. */
    game?: GameDescriptor;
    /** The account the session reads and restores for. */
    account?: string;
}

/** The world's record of `world`, loaded from `saved` or as a new one, and
 *  a read of it as a checkpoint stores it. */
export function openWorldRecord(
    world: WritableWorld,
    saved: unknown = null,
    { game, account = "ada" }: WorldRecordOptions = {},
) {
    const session = createSaveSession(world, {
        game,
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.World,
        account: () => ({ id: account }),
    });
    const loaded = session.load(saved);
    if (!loaded.ok) throw new Error(loaded.message);
    /** A room's read leaves the per-entity records out and cuts them
     *  itself, and its store keeps them spliced into the record's `each`. */
    const read = (): SaveRecord => {
        const taken = session.read();
        if (!taken?.ok) throw new Error("The world's record did not read.");
        const record = { ...taken.record };
        const section = session.each?.readSection();
        if (isProblem(section)) throw new Error(section.message);
        if (section !== undefined) record.each = section;
        return JSON.parse(JSON.stringify(record)) as SaveRecord;
    };
    return { read };
}

/** Whether a cut of the per-entity records failed, as its problem says. */
function isProblem(value: unknown): value is { message: string } {
    return (
        typeof value === "object" &&
        value !== null &&
        "owner" in value &&
        typeof (value as { message?: unknown }).message === "string"
    );
}
