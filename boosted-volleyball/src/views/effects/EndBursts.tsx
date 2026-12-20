import { useFrame } from "@react-three/fiber";
import {
    createQuery,
    readDrawnPose,
    readEach,
    readGameSeconds,
    useActiveQualityLevel,
    useParticles,
    useWorld,
    type DrawnPose,
} from "@spawnite/engine";
import { useMemo, useRef } from "react";
import { Color, Quaternion, Vector3 } from "three";
import { CarTrait } from "../../car/car";
import { readPrivateLeave } from "../../lobby/privateLeave";
import { readMatch } from "../../rules/match";
import { SideTrait } from "../../rules/sides";
import { readEndConfetti, readPointSparks } from "./courtEffects";
import { stepEndEffects, type EndEffectsPlayed } from "./endEffects";
import { isLineUpShown, readShownEndBeat } from "./endLineUp";
import { isLowQuality, writeSideGlow } from "./effectLook";

//  The winners' celebration, Rocket League's line-up: one dense burst of
//  sparks in their colour behind each winning car as the line-up opens,
//  between the car and the net, so the end camera sees each car against
//  it, then a shower of confetti in the team's colour, gold and white
//  over the pair that thins to a slow fall through the line-up and the
//  board. The burst plays in the point burst's draw and the confetti in
//  the hit sparks', so they add no material, sprite or pipeline. At a
//  steady frame the burst keeps up to 250 sparks a car alive for 1.1 s,
//  100 at Low, and the fall about 190 flecks, 80 at Low, with up to 72
//  more, 30 at Low, in the opening shower's 2.6 s.

/** Metres behind a car's centre, toward the net, and over it, where the
 *  burst opens: just past the car's tail and over its roof, so the low
 *  line-up shot sees the car in front of it. */
const burstBehind = 1.2;
const burstLift = 1.4;
/** The least metres from the net the burst opens, so a winner by the net
 *  keeps it on its own side. */
const netRoom = 1.5;
/** The sparks' brightness, and how far lifted toward white. */
const sparkGlow = 2.4;
const sparkHeat = 0.08;
/** The burst's sparks a car at the higher levels and at Low. */
const burstCounts = { full: 250, low: 100 };
/** The flecks a throw of confetti at the higher levels and at Low, and
 *  the metres over the pair it opens. */
const confettiCounts = { full: 24, low: 10 };
/** How many throws' flecks the first throw holds, so the line-up opens
 *  in a shower. */
const confettiOpening = 4;
const confettiLift = 3.5;
/** Metres toward the net from the pair's middle the confetti opens, so
 *  its sphere keeps clear of the end camera's lens. */
const confettiBehind = 1.5;
/** The confetti's colours in turn, as plain colour rather than glow: the
 *  team's, gold for the awards, then white. */
const gold = new Color(1, 0.72, 0.22);
const paper = new Color(0.95, 0.95, 0.92);

const cars = createQuery(SideTrait, CarTrait);
const pose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** The celebration's burst and confetti, on the page alone. */
export function EndBursts() {
    const world = useWorld();
    const particles = useParticles();
    const isLow = isLowQuality(useActiveQualityLevel());
    const color = useMemo(() => new Color(), []);
    //  What the page has fired for the match end it last saw.
    const playedRef = useRef<EndEffectsPlayed | null>(null);
    useFrame(() => {
        const record = readMatch(world);
        if (!record?.winner || readPrivateLeave(world).isOnMenu) {
            playedRef.current = null;
            return;
        }
        const now = readGameSeconds(world);
        const { beat, secondsLeft } = readShownEndBeat(world);
        //  Nothing until the page draws the winners on their marks.
        const winner = record.winner;
        const lineUpAt = isLineUpShown(world) ? record.lineUpAtSeconds : null;
        const winners: Vector3[] = [];
        if (lineUpAt !== null)
            readEach(world, cars, ([side], car) => {
                if (side.side === winner && readDrawnPose(world, car, pose))
                    winners.push(pose.position.clone());
            });
        //  Keep the history while waiting for a car to draw. Before
        //  the line-up starts, the step clears the history.
        if (lineUpAt !== null && winners.length === 0) return;
        const step = stepEndEffects(playedRef.current, {
            at: record.phaseAtSeconds,
            since: now - record.phaseAtSeconds,
            now,
            lineUpAt,
            beat,
            secondsLeft,
        });
        playedRef.current = step.played;
        if (!step.isBurst && !step.confetti) return;
        writeSideGlow(color, winner, sparkGlow, sparkHeat);
        if (step.isBurst)
            for (const over of winners)
                particles.spawn(readPointSparks(), {
                    at: {
                        x:
                            Math.sign(over.x) *
                            Math.max(netRoom, Math.abs(over.x) - burstBehind),
                        y: over.y + burstLift,
                        z: over.z,
                    },
                    color: color.clone(),
                    count: isLow ? burstCounts.low : burstCounts.full,
                });
        if (!step.confetti) return;
        const middle = new Vector3();
        for (const over of winners) middle.add(over);
        middle.divideScalar(winners.length);
        const turn = step.confetti.index % 3;
        const count = isLow ? confettiCounts.low : confettiCounts.full;
        particles.spawn(readEndConfetti(), {
            at: {
                x:
                    Math.sign(middle.x) *
                    Math.max(netRoom, Math.abs(middle.x) - confettiBehind),
                y: middle.y + confettiLift,
                z: middle.z,
            },
            color:
                turn === 0
                    ? writeSideGlow(new Color(), winner, 1)
                    : (turn === 1 ? gold : paper).clone(),
            count: step.confetti.isOpening ? count * confettiOpening : count,
        });
    });
    return null;
}
