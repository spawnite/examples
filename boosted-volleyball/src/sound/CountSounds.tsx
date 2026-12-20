import { useFrame } from "@react-three/fiber";
import { useWorld } from "@spawnite/engine";
import { readSecondsSince } from "@spawnite/engine/core";
import { useMemo } from "react";
import {
    findMatchEntity,
    MatchTrait,
    readCountdownSeconds,
    readServeLeftSeconds,
} from "../rules/match";
import { readTuning } from "../tuning/tuning";
import { createCountHeard, stepCountSound } from "./countBeats";
import { playCountCue } from "./courtSounds";

//  The count before each serve as `countBeats.ts` reads it, on the page's
//  own clock, as the HUD draws its numbers: each frame plays the beat it
//  reaches.

/** The serve count's ticks and its GO!. */
export function CountSounds() {
    const world = useWorld();
    //  What the page heard lives as long as the court's sounds.
    const heard = useMemo(() => createCountHeard(), []);
    useFrame(() => {
        const record = findMatchEntity(world)?.get(MatchTrait);
        if (!record) return;
        const tuning = readTuning(world);
        const beat = stepCountSound(heard, {
            phase: record.phase,
            phaseAtSeconds: record.phaseAtSeconds,
            leftSeconds: readServeLeftSeconds(
                record,
                readSecondsSince(world, record.phaseAtSeconds),
                tuning,
            ),
            countSeconds: readCountdownSeconds(record, tuning),
        });
        if (beat !== null) playCountCue(beat);
    });
    return null;
}
