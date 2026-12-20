import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import {
    readLocalCharacter,
    readTrait,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { RuneCircleTrait, runeCircleTuning } from "../runeCircle";
import { TransformTrait } from "@spawnite/engine/core";
import {
    markOrbGround,
    readEffectOpacity,
    staffFlipbooks,
} from "./StaffEffects";
import { readStaffGem } from "./StaffEffects";

//  Path of Exile's and Diablo IV's ground runes keep the circle on the
//  ground and lift thin light from its rim as it is laid and as it fires
//  (from memory), so the body inside stays in view. The streak and the
//  flare are drawn in art/staff-effects.px.js.

/** How the circle's rim lights: streaks rising round it as it is laid,
 *  each a little after the last, and flares on each pulse; each drawn
 *  clip's centre over the ground, half its height at 58 pixels a metre. */
export const runeRimLook = {
    streaks: 8,
    streakGapSeconds: 0.04,
    streakHeight: 32 / 58,
    flares: 6,
    flareHeight: 6 / 58,
};

/** A point on the ground, in metres. */
export interface RimPoint {
    x: number;
    y: number;
    z: number;
}

/** Which of `count` points round a rim of `radius` to read. */
export interface RimPointOptions {
    radius: number;
    index: number;
    count: number;
    turn?: number;
}

/** Writes into `out` point `index` of `count` round the rim of a circle
 *  of `radius` at `at`, turned by `turn` of a step. */
export function readRimPoint(
    at: RimPoint,
    { radius, index, count, turn = 0 }: RimPointOptions,
    out: RimPoint,
) {
    const angle = ((index + turn) / count) * Math.PI * 2;
    out.x = at.x + Math.cos(angle) * radius;
    out.y = at.y;
    out.z = at.z + Math.sin(angle) * radius;
    return out;
}

const at = new Vector3();
const rim = new Vector3();
const gem = new Vector3();

/** Writes the gem of `character`, turned to the circle at `at`. */
function readCircleGem(character: Entity) {
    const position = character.get(TransformTrait)?.position;
    if (!position) return undefined;
    return readStaffGem(character, at.x - position.x, at.z - position.z, gem);
}

/** The local character's rune circle: its mark on the ground as it draws
 *  and on each pulse, streaks rising round its rim as it is laid, flares
 *  round it on each pulse, the gem lit while it channels, and its burst. */
export function RuneCircleEffects() {
    const world = useWorld();
    const seenRef = useRef({
        count: -1,
        pulses: 0,
        bursts: -1,
        laidAt: -99,
        streaks: runeRimLook.streaks,
    });
    useFrame(({ clock }) => {
        const character = readLocalCharacter(world);
        const circle = character && readTrait(character, RuneCircleTrait);
        if (!circle) return;
        const seen = seenRef.current;
        if (seen.count < 0) {
            seen.count = circle.count;
            seen.bursts = circle.bursts;
        }
        const opacity = readEffectOpacity();
        const { radius } = runeCircleTuning;
        at.set(circle.x, circle.y, circle.z);
        if (circle.count !== seen.count) {
            seen.count = circle.count;
            seen.pulses = 0;
            seen.laidAt = clock.elapsedTime;
            seen.streaks = 0;
            markOrbGround(at, { radius, level: 0 });
            if (readCircleGem(character))
                staffFlipbooks.play("arcane-charge", { at: gem, opacity });
        }
        //  The streaks go up round the rim one after another.
        const { streaks, streakGapSeconds, streakHeight } = runeRimLook;
        const due = Math.min(
            streaks,
            Math.floor((clock.elapsedTime - seen.laidAt) / streakGapSeconds) +
                1,
        );
        for (; seen.streaks < due; seen.streaks += 1) {
            readRimPoint(
                at,
                { radius, index: seen.streaks, count: streaks },
                rim,
            );
            rim.y += streakHeight;
            staffFlipbooks.play("rune-streak", { at: rim, opacity });
        }
        if (circle.pulses > seen.pulses) {
            seen.pulses = circle.pulses;
            markOrbGround(at, { radius, level: 0 });
            const { flares, flareHeight } = runeRimLook;
            for (let index = 0; index < flares; index += 1) {
                readRimPoint(
                    at,
                    { radius, index, count: flares, turn: seen.pulses / 2 },
                    rim,
                );
                rim.y += flareHeight;
                staffFlipbooks.play("rune-flare", { at: rim, opacity });
            }
            if (readCircleGem(character))
                staffFlipbooks.play("arcane-ready", { at: gem, opacity });
        }
        if (circle.bursts !== seen.bursts) {
            seen.bursts = circle.bursts;
            markOrbGround(at, {
                radius: runeCircleTuning.burstRadius,
                level: 0,
            });
            at.y += 0.3;
            staffFlipbooks.play("orb-impact", { at, opacity });
        }
    });
    return null;
}
