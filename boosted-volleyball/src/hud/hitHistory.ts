import { useEvent, useWorld } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { useSyncExternalStore } from "react";
import { BallHitEvent } from "../ball/hits";
import { readAppliedTuning, readTuningRevision } from "../tuning/tuning";
import {
    describeHit,
    HitResponse,
    readResponseAt,
    type HitWords,
    type ReadoutHit,
} from "./HitReadout";

//  The hits the Drills panel lists: collected from the court's own screen,
//  which stands while any devtools panel is open, so a hit made with the
//  Tuning panel open is there when Drills opens. Each keeps its words and
//  the tuning revision as they were when it came.

/** One hit as the history keeps it. */
export interface KeptHit {
    words: HitWords;
    revision: number;
    /** Its place in the world's hits, for a row's key. */
    count: number;
}

/** Hits the history keeps. */
const keptHits = 10;

const histories = new WeakMap<World, readonly KeptHit[]>();
const listeners = new Set<() => void>();
const none: readonly KeptHit[] = [];

/** Keeps `hit` first in `world`'s history, with the revision it came
 *  under, in the words of the response that made it. */
export function recordHit(
    world: World,
    hit: ReadoutHit,
    revision: number,
    response: HitResponse | null = HitResponse.Collision,
) {
    const kept = histories.get(world) ?? none;
    histories.set(
        world,
        [
            {
                words: describeHit(hit, response),
                revision,
                count: (kept[0]?.count ?? 0) + 1,
            },
            ...kept,
        ].slice(0, keptHits),
    );
    for (const listener of listeners) listener();
}

/** `world`'s last hits, newest first. */
export function readHitHistory(world: World): readonly KeptHit[] {
    return histories.get(world) ?? none;
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** The world's last hits, newest first, as the history changes. */
export function useHitHistory() {
    const world = useWorld();
    return useSyncExternalStore(subscribe, () => readHitHistory(world));
}

/** Collects every car's hits into the world's history: the room's word,
 *  with the room's tuning revision at the hit. */
export function HitHistoryCollector() {
    const world = useWorld();
    useEvent(BallHitEvent, ({ record }) =>
        recordHit(
            world,
            { ...record },
            record.tuningRevision,
            readResponseAt(
                record,
                readAppliedTuning(world),
                readTuningRevision(world).revision,
            ),
        ),
    );
    return null;
}
