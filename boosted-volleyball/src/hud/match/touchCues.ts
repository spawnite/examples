import { useFrame } from "@react-three/fiber";
import { useEvent, useWorld } from "@spawnite/engine";
import {
    readGameSeconds,
    readSecondsSince,
    type World,
} from "@spawnite/engine/core";
import { useRef, useState } from "react";
import { readLocalCar } from "../../car/car";
import {
    findMatchEntity,
    RefereeTrait,
    TouchCountedEvent,
} from "../../rules/match";
import { readRefereeRules } from "../../rules/referee";
import { Side } from "../../rules/sides";
import { readTuning } from "../../tuning/tuning";
import { readLocalMatch } from "./localMatch";
import {
    advanceFlashQueue,
    hearFlashTouch,
    isNewLockout,
    readTouchCue,
    type FlashCue,
    type FlashQueue,
    type PipRow,
} from "./matchMarks";
import { playTouchThird } from "./touchSounds";

//  The match HUD's cues from the referee's counted touches: one event a
//  touch, in order, so a page that receives several room updates at once
//  still cues each touch once. The pips themselves come from state.

/** The room's clock as the match's newest state stands on it, in game
 *  seconds, or null with no match: what a cue's age and the quiet after
 *  the player's own touch are measured on, never the page's own clock,
 *  which runs ahead of the room's. */
export function readRefereeSeconds(world: World): number | null {
    const match = findMatchEntity(world);
    return match ? readSecondsSince(match, RefereeTrait, 0) : null;
}

/** A side's empty flash queue. */
function emptyQueue(): FlashQueue {
    return {
        cues: [],
        startedAt: null,
        lastTouchAt: -Infinity,
        isInterrupted: false,
    };
}

/** Each side's flashing full row, from the side's final touches, each in
 *  its turn. The local side's also plays the third touch's sound. A cue
 *  older than the age limit plays neither, so a page that catches up
 *  late, or joins after it, shows the pips alone. A flash ends on game
 *  time, and early once the side touches again. */
export function useFinalTouchFlashes(): Partial<Record<Side, PipRow>> {
    const world = useWorld();
    const queues = useRef<Record<Side, FlashQueue>>({
        [Side.Orange]: emptyQueue(),
        [Side.Blue]: emptyQueue(),
    }).current;
    const shown = useRef<Partial<Record<Side, FlashCue>>>({});
    const [heads, setHeads] = useState<Partial<Record<Side, PipRow>>>({});
    useEvent(TouchCountedEvent, ({ record }) => {
        const match = findMatchEntity(world);
        if (!match) return;
        const row = readTouchCue(record, {
            ageSeconds: readSecondsSince(match, RefereeTrait, record.atSeconds),
            touchesPerSide: readRefereeRules(readTuning(world)).touchesPerSide,
        });
        //  The local side as the world holds it now: a prop can lag the
        //  stream that brought the touch.
        const isLocal = record.side === readLocalMatch(world)?.side;
        queues[record.side] = hearFlashTouch(
            queues[record.side],
            record,
            row,
            isLocal,
        );
    });
    useFrame(() => {
        const now = readGameSeconds(world);
        const next: Partial<Record<Side, FlashCue>> = {};
        let isChanged = false;
        for (const side of [Side.Orange, Side.Blue]) {
            queues[side] = advanceFlashQueue(queues[side], now);
            const head = queues[side].cues[0];
            if (head) next[side] = head;
            if (head === shown.current[side]) continue;
            isChanged = true;
            //  Each cue's sound with its own flash.
            if (head?.isLocal) playTouchThird();
        }
        if (!isChanged) return;
        shown.current = next;
        const rows: Partial<Record<Side, PipRow>> = {};
        for (const [side, cue] of Object.entries(next) as [Side, FlashCue][])
            rows[side] = cue.row;
        setHeads(rows);
    });
    return heads;
}

/** The counted touches that start the local player's lockout, in game
 *  seconds on the room's clock: the player's own last, and the side's last
 *  final touch by a teammate that found the player free. A block counts no
 *  touch, and practice counts none, so neither moves them. */
export interface LockoutTouches {
    ownTouchAt: number;
    sideFinalAt: number;
}

/** The local player's lockout touches, kept as the events arrive. */
export function useLockoutTouches(): LockoutTouches {
    const world = useWorld();
    const touches = useRef<LockoutTouches>({
        ownTouchAt: -Infinity,
        sideFinalAt: -Infinity,
    }).current;
    //  The side's last counted touch, which tells a teammate's final touch
    //  that extends the player's lockout from one that starts a new one.
    const previous = useRef<{ isOwn: boolean; count: number } | null>(null);
    useEvent(TouchCountedEvent, ({ record }) => {
        const car = readLocalCar(world);
        const isOwn = car !== undefined && record.car === car;
        if (isOwn)
            touches.ownTouchAt = Math.max(touches.ownTouchAt, record.atSeconds);
        if (record.side !== readLocalMatch(world)?.side) return;
        if (record.isFinal && !isOwn && isNewLockout(previous.current, record))
            touches.sideFinalAt = Math.max(
                touches.sideFinalAt,
                record.atSeconds,
            );
        previous.current = { isOwn, count: record.count };
    });
    return touches;
}
