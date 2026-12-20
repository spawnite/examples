import { useFrame } from "@react-three/fiber";
import { useWorld } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { useMemo } from "react";
import { readLampShare, readNightClock } from "./clock";
import { readDrawnClockSeconds, type ClockSeconds } from "./clockSeconds";
import { readFirstDusks, readLampShareAt, type FirstDusk } from "./firstDusk";

//  The sieges as a page's views read them each frame: the bells' columns,
//  one walk of the siege records a frame however many views stand, at the
//  page's drawn clock so a column moves every frame. None on a frame with
//  no view mounted.

/** A world's reads of its sieges this frame, each kept for the frame. */
interface FrameSieges {
    dusks: FirstDusk[];
    /** The clocks the columns were read at. */
    now: ClockSeconds;
    isDuskRead: boolean;
    /** The world's lamp share this frame, or NaN before its first read. */
    lampShare: number;
}

const frames = new WeakMap<World, FrameSieges>();

function readFrameSieges(world: World) {
    let held = frames.get(world);
    if (!held) {
        held = {
            dusks: [],
            now: { game: 0, unix: 0 },
            isDuskRead: false,
            lampShare: Number.NaN,
        };
        frames.set(world, held);
    }
    return held;
}

/** What a view's frame callback at the default priority reads of the
 *  sieges, after the frame's step. */
export interface FrameSiegesResult {
    /** The first bells' columns, for `readLampShareAt`. */
    readFirstDusks: () => readonly FirstDusk[];
    /** A lamp's share of its thrown light at `x`, `z`, as
     *  `readLampShareAt` reads it: the world's one share of the frame,
     *  read once for every lamp, unless a first bell's column stands. */
    readLampShareAt: (x: number, z: number) => number;
}

/** The sieges this frame, shared by every view on the world. The first
 *  read of a frame walks the sieges and the rest reuse its answer, which
 *  is the walk's, since only the step writes the world and it runs first
 *  at the default priority. Each view marks the reads stale before the
 *  step, as the engine's idle motions mark their timeline. */
export function useFrameSieges(): FrameSiegesResult {
    const world = useWorld();
    useFrame(() => {
        const held = readFrameSieges(world);
        held.isDuskRead = false;
        held.lampShare = Number.NaN;
    }, -1);
    return useMemo(() => {
        const readDusks = () => {
            const held = readFrameSieges(world);
            if (!held.isDuskRead) {
                readFirstDusks(
                    world,
                    held.dusks,
                    readDrawnClockSeconds(world, held.now),
                );
                held.isDuskRead = true;
            }
            return held.dusks;
        };
        return {
            readFirstDusks: readDusks,
            readLampShareAt: (x, z) => {
                const dusks = readDusks();
                if (dusks.length > 0)
                    return readLampShareAt(world, x, z, dusks);
                const held = readFrameSieges(world);
                if (Number.isNaN(held.lampShare))
                    held.lampShare = readLampShare(readNightClock(world));
                return held.lampShare;
            },
        };
    }, [world]);
}
