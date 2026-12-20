import type { SoundHandle, SoundInstance } from "@spawnite/engine";
import { readBoosterVolume } from "./cues";
import { ThrusterEdge } from "./engine";

//  A car's boost and lift each hold their last start or tail. The next edge
//  stops it, waiting on its file or sounding, so a start whose file decodes
//  late never lands after the tail that followed it. A sounding start cut by
//  its tail fades over the engine's 10 ms under the tail's own onset. The old
//  play stops before the new one is asked for, since a loaded file takes its
//  voice at the call: at the group's two voices a car's new play would
//  otherwise take the other booster's.

/** Each booster's last start or tail, or null. */
export interface BoosterPlays {
    boost: SoundInstance | null;
    lift: SoundInstance | null;
}

/** One of a car's two boosters. */
export type Booster = keyof BoosterPlays;

/** Plays held for none. */
export function createBoosterPlays(): BoosterPlays {
    return { boost: null, lift: null };
}

/** A booster's new start or tail: the plays it joins, whose it is, and
 *  what plays it. */
export interface BoosterPlay {
    plays: BoosterPlays;
    booster: Booster;
    start: () => SoundInstance;
}

/** Stops `booster`'s last play, then plays its next and holds it. */
export function startBoosterPlay({ plays, booster, start }: BoosterPlay) {
    plays[booster]?.stop();
    plays[booster] = start();
}

/** A booster's files: its start as it fires, its loop while it does and
 *  its tail as it stops. */
export interface ThrusterFiles {
    start: string;
    loop: string;
    tail: string;
}

/** A candidate's two boosters: the boost and the lift. */
export type ThrusterPair = Readonly<Record<Booster, ThrusterFiles>>;

/** A new candidate's files against the last one's, for the plays held. */
export interface StopChangedBoosterPlaysOptions {
    plays: BoosterPlays;
    before: ThrusterPair;
    after: ThrusterPair;
}

const boosters: readonly Booster[] = ["boost", "lift"];

/** Stops the plays of each booster whose files differ from `before` to
 *  `after`, as a new candidate does. Two candidates that share a lift
 *  leave its start or tail sounding. */
export function stopChangedBoosterPlays({
    plays,
    before,
    after,
}: StopChangedBoosterPlaysOptions) {
    for (const booster of boosters) {
        const was = before[booster];
        const is = after[booster];
        if (
            was.start === is.start &&
            was.loop === is.loop &&
            was.tail === is.tail
        )
            continue;
        plays[booster]?.stop();
        plays[booster] = null;
    }
}

/** What a car's boosters did this frame: each one's start or tail, or
 *  null, and each loop's share of full. */
export interface BoosterFrame {
    edges: Record<Booster, ThrusterEdge | null>;
    shares: Record<Booster, number>;
}

/** Where a car's booster sounds go: each loop's handle, and what plays a
 *  start or tail at a volume. */
export interface BoosterSink {
    loops: Record<Booster, Pick<SoundHandle, "setVolume"> | null>;
    play: (url: string, volume: number) => SoundInstance;
}

/** One frame of a car's booster sounds. Made once and written each frame,
 *  so a frame allocates nothing but a start's or tail's play. */
export interface BoosterSoundsStep {
    frame: BoosterFrame;
    files: ThrusterPair;
    isOwn: boolean;
    plays: BoosterPlays;
    sink: BoosterSink;
}

/** Sets each booster's loop to its share at its level, and plays its start
 *  or tail at the same level on an edge. */
export function stepBoosterSounds({
    frame,
    files,
    isOwn,
    plays,
    sink,
}: BoosterSoundsStep) {
    for (const booster of boosters) {
        const volume = readBoosterVolume(booster, isOwn);
        sink.loops[booster]?.setVolume(frame.shares[booster] * volume);
        const edge = frame.edges[booster];
        if (!edge) continue;
        const url =
            edge === ThrusterEdge.Start
                ? files[booster].start
                : files[booster].tail;
        startBoosterPlay({
            plays,
            booster,
            start: () => sink.play(url, volume),
        });
    }
}

/** Stops both boosters' plays, as the view's removal does. */
export function stopBoosterPlays(plays: BoosterPlays) {
    plays.boost?.stop();
    plays.lift?.stop();
    plays.boost = null;
    plays.lift = null;
}
