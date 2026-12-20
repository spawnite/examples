import { playSound, useEvent, type DeepReadonly } from "@spawnite/engine";
import {
    PiecePlacedEvent,
    PieceRemovedEvent,
    type PiecePlacedRecord,
} from "@spawnite/engine/building";
import { DoorSwappedEvent } from "./doorFit";
import { readPieceCentre, readPlacedRecord, type PlacedPiece } from "./layout";
import { HomePiece } from "./pieces";
import {
    homeSoundLimit,
    homeSoundReach,
    placeSound,
    takeDownSound,
} from "./hammerSounds";

//  A home piece placed or taken down sounds from where it stands, on every
//  page in reach: the events are the world's, so a neighbour hears it.

/** Plays `sound` from the middle of `placed`. */
function playAt(sound: string, placed: PlacedPiece | null) {
    if (!placed) return;
    const [x, y, z] = readPieceCentre(placed);
    playSound(sound, {
        position: [x, y + 0.5, z],
        ...homeSoundReach,
        pitch: [0.95, 1.05],
        concurrency: homeSoundLimit,
    });
}

/** The home piece a building event's `record` names, or null. */
function readEventPiece(record: DeepReadonly<PiecePlacedRecord>) {
    return readPlacedRecord({ ...record, piece: record.name });
}

/** Sounds each home piece a player places or takes down, a door fitted
 *  into its doorway or taken out of it among them. */
export function HomeSounds() {
    useEvent(PiecePlacedEvent, ({ record }) => {
        if (record.player) playAt(placeSound, readEventPiece(record));
    });
    useEvent(PieceRemovedEvent, ({ record }) => {
        if (record.player && !record.isStored)
            playAt(takeDownSound, readEventPiece(record));
    });
    useEvent(DoorSwappedEvent, ({ record }) => {
        playAt(record.isFitted ? placeSound : takeDownSound, {
            piece: HomePiece.Door,
            cell: [record.x, record.y, record.z],
            quarterTurns: record.quarterTurns,
        });
    });
    return null;
}
