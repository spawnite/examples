import {
    readGameSeconds,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { formatClock } from "../hud/clock";
import { isRunning, SiegeStage, SiegeTrait } from "../night/siege";
import { findPineSiege } from "./event";
import { PineEventTrait } from "./eventTrait";
import { isLastRound, readPineWaveFact } from "./lines";
import { timedWaves } from "./rules";

//  The Pine's event as every map and compass shows it (B-12), from the
//  ring to its end: where it is, and the gather's countdown or the wave.

/** The notice of the Pine's event: its place, its title, and the fact
 *  under it. */
export interface PineNotice {
    x: number;
    z: number;
    title: string;
    fact: string;
    /** The fact as the compass carries it beside the mark: the countdown
     *  alone, the wave in short, or the last round. */
    brief: string;
}

/** The Pine's event's notice while it runs, or null before its ring and
 *  once it ends. */
export function readPineNotice(world: World): PineNotice | null {
    const siege = findPineSiege(world);
    const record = siege?.get(SiegeTrait);
    const at = siege?.get(TransformTrait)?.position;
    if (!siege || !record || !at || !isRunning(siege)) return null;
    const wavesDone = siege.get(PineEventTrait)?.wavesDone ?? 0;
    const wave = readPineWaveFact(record.wave, wavesDone);
    const isGathering = record.stage === SiegeStage.Ready;
    const countdown = formatClock(
        Math.max(record.stageEndAtSeconds - readGameSeconds(world), 0),
    );
    return {
        x: at.x,
        z: at.z,
        title: isGathering ? "The Pine gathers" : "The Pine's event",
        fact: isGathering ? `First wave in ${countdown}` : wave,
        brief: isGathering
            ? countdown
            : isLastRound(wavesDone)
              ? wave
              : `Wave ${record.wave}/${timedWaves}`,
    };
}
