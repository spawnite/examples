import { useFrame } from "@react-three/fiber";
import {
    playSound,
    preloadSound,
    Sound,
    useWorld,
    defineSoundConcurrency,
    WelcomesTrait,
} from "@spawnite/engine";
import {
    createQuery,
    readEach,
    readUnixSeconds,
    ReadOnly,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { deepEntry, dreadDrone, thunder } from "@spawnite/assets/sounds";
import { MathUtils } from "three";
import { useMemo, useState } from "react";
import { arrival } from "../night/arrival";
import {
    readBellAtSeconds,
    isSiegeEndStage,
    SiegeTrait,
    type SiegeRecord,
} from "../night/siege";
import { bellLeadSeconds } from "../night/table";
import { isPineSiege } from "../pine/eventTrait";
import { createHearingStart, stepHearingStart } from "./wardNight";

//  The night's arrival heard: a low boom under the bell's strike, a swell
//  under the day's drain that sinks to a bed through the quiet before the
//  first call, the wall's rise out of the ground, and its fall as the
//  night departs. Each from the lantern, on the effects bus, from files
//  the library carries as CC0. No cue's loudest 400 ms as played is over
//  the revolver's whole shot, -23.6 LUFS: `ffmpeg`'s ebur128 read of each
//  file at its pitch measured thunder at -13.2, deep-entry at -20.3 and
//  the drone at -14.9 at their volumes of 1. Provisional, for the play
//  check.

/** A one-shot of the arrival its own clock calls. The boom under the
 *  bell plays with the bell's own cue, `playArrivalStrike`, which already
 *  tells a bell the page saw rung from a night a welcome brought. */
export enum ArrivalCue {
    /** The wall sets out of the ground. */
    Rise = "rise",
}

/** Seconds past a cue's moment a page still sounds it, so a frame that
 *  stalls over it is heard, and a page that joins later is not. */
const freshSeconds = 0.5;

/** The cues that fall between `before` and `now`, seconds since the bell,
 *  as one frame steps: each once, and none that a page reading the night
 *  for the first time missed, which `before` NaN marks. */
export function readArrivalCues(
    before: number,
    now: number,
): readonly ArrivalCue[] {
    const at = arrival.wall.from;
    return !Number.isNaN(before) &&
        before < at &&
        now >= at &&
        now - at <= freshSeconds
        ? riseCues
        : noCues;
}

//  The frame's answers, shared so a frame makes none.
const noCues: readonly ArrivalCue[] = [];
const riseCues: readonly ArrivalCue[] = [ArrivalCue.Rise];

/** The swell's levels: its peak as the day finishes draining, its bed
 *  through the quiet, and the seconds it sinks from one to the other. */
export const swell = {
    peak: 0.25,
    bed: 0.1,
    sinkFrom: arrival.drain.to,
    sinkTo: arrival.groundSettle.to,
    /** Seconds before the first wave it fades out over. */
    outSeconds: 2,
} as const;

/** The swell's volume at `seconds` since the bell. */
export function readSwellVolume(seconds: number): number {
    if (seconds <= arrival.drain.from || seconds >= bellLeadSeconds) return 0;
    const rise = MathUtils.smoothstep(
        seconds,
        arrival.drain.from,
        arrival.drain.to,
    );
    const sink = MathUtils.smoothstep(seconds, swell.sinkFrom, swell.sinkTo);
    const out = MathUtils.smoothstep(
        seconds,
        bellLeadSeconds - swell.outSeconds,
        bellLeadSeconds,
    );
    return (swell.peak + (swell.bed - swell.peak) * sink) * rise * (1 - out);
}

/** Each one-shot's file, pitch, volume and reach. */
const recipes = {
    //  The Deep's entry swell, lower, as the wall boils up: at 0.75 its
    //  cluster's 55 Hz lands on the swell's 41.25 Hz, so the rise thickens
    //  the bed it swells over rather than beating against it. The files'
    //  recipes are in the asset library's `sounds/SOURCES.md`.
    [ArrivalCue.Rise]: { url: deepEntry, pitch: 0.75, volume: 0.6 },
} as const;
/** Holdfast's low thunder an octave down, under the bell's toll. */
const strikeRecipe = { url: thunder, pitch: 0.55, volume: 0.26 } as const;
/** The wall's fall: the rise lower and softer. */
const fallRecipe = { url: deepEntry, pitch: 0.6, volume: 0.45 } as const;
const reach = { minDistance: 10, maxDistance: 90 } as const;
/** Metres from the camera a night's swell starts sounding within, its
 *  reach, and the farther metres it stops past, so a camera on the line
 *  does not mount and drop it frame by frame. */
const hearFrom = reach.maxDistance;
const hearTo = reach.maxDistance + 10;

for (const { url } of [...Object.values(recipes), strikeRecipe, fallRecipe])
    preloadSound(url, { placed: true });

const voices = defineSoundConcurrency({ name: "night arrival", maxCount: 4 });

function playAt(
    { url, pitch, volume }: { url: string; pitch: number; volume: number },
    at: { x: number; y: number; z: number },
) {
    playSound(url, {
        pitch,
        volume,
        position: [at.x, at.y + 1.6, at.z],
        ...reach,
        concurrency: voices,
    });
}

/** The low boom under a home night's bell, from its lantern at `at`. */
export function playArrivalStrike(at: { x: number; y: number; z: number }) {
    playAt(strikeRecipe, at);
}

const homeSieges = createQuery(ReadOnly(SiegeTrait));

/** What a page heard of one night. */
interface Heard {
    seconds: number;
    isEnded: boolean;
}

/** One night's swell this frame: its siege, where it sounds and how loud. */
interface Swell {
    siege: Entity;
    at: [number, number, number];
    volume: number;
}

/** The seconds since `record`'s bell at the clock of `world`. */
function readSinceBell(world: World, record: SiegeRecord) {
    return readUnixSeconds(world) - readBellAtSeconds(record);
}

/** Steps of the swell's volume, so its view sets a new one a few times a
 *  second rather than each frame. */
const swellStep = 0.01;

/** The night's arrival heard on this page. Mount it once among the
 *  night's views. */
export function ArrivalSounds() {
    const world = useWorld();
    const heard = useMemo(() => new Map<Entity, Heard>(), []);
    const start = useMemo(() => createHearingStart(), []);
    const [swells, setSwells] = useState<Swell[]>([]);
    //  This frame's swells, written in place and copied only on a change.
    const next = useMemo<Swell[]>(() => [], []);
    useFrame(({ camera }) => {
        let count = 0;
        //  A welcome replaced the stream: every night is read afresh, as a
        //  first sight that cues nothing it missed.
        if (stepHearingStart(start, world.get(WelcomesTrait)?.count ?? 0))
            heard.clear();
        for (const [siege] of heard) if (!siege.isAlive()) heard.delete(siege);
        readEach(world, homeSieges, ([record], siege) => {
            const at = record.lantern?.get(TransformTrait)?.position;
            if (isPineSiege(siege) || !at) return;
            const seconds = readSinceBell(world, record);
            const isEnded = isSiegeEndStage(record.stage);
            const was = heard.get(siege);
            //  A night that has ended rises no wall.
            if (!isEnded)
                for (const cue of readArrivalCues(
                    was?.seconds ?? Number.NaN,
                    seconds,
                ))
                    playAt(recipes[cue], at);
            //  The wall falls as the night ends, heard where the end is
            //  fresh and the wall had begun to rise by the room's end stamp.
            if (
                was &&
                !was.isEnded &&
                isEnded &&
                record.endedAtSeconds - readBellAtSeconds(record) >
                    arrival.wall.from &&
                readUnixSeconds(world) - record.endedAtSeconds <= freshSeconds
            )
                playAt(fallRecipe, at);
            if (was) {
                was.seconds = seconds;
                was.isEnded = isEnded;
            } else heard.set(siege, { seconds, isEnded });
            const volume =
                Math.round(
                    readSwellVolume(isEnded ? -1 : seconds) / swellStep,
                ) * swellStep;
            const distance = camera.position.distanceTo(at);
            const isSwelling = swells.some((one) => one.siege === siege);
            if (volume <= 0 || distance >= (isSwelling ? hearTo : hearFrom))
                return;
            const one = (next[count] ??= { siege, at: [0, 0, 0], volume });
            one.siege = siege;
            one.at[0] = at.x;
            one.at[1] = at.y + 1.6;
            one.at[2] = at.z;
            one.volume = volume;
            count++;
        });
        let isChanged = count !== swells.length;
        for (let index = 0; index < count && !isChanged; index++)
            isChanged =
                next[index]?.siege !== swells[index]?.siege ||
                next[index]?.volume !== swells[index]?.volume;
        if (isChanged)
            setSwells(
                next.slice(0, count).map(({ siege, at, volume }) => ({
                    siege,
                    at: [...at],
                    volume,
                })),
            );
    });
    return (
        <>
            {swells.map(({ siege, at, volume }) => (
                <Sound
                    key={siege.id()}
                    url={dreadDrone}
                    loop
                    position={at}
                    volume={volume}
                    volumeSeconds={0.3}
                    fadeInSeconds={0.5}
                    fadeOutSeconds={1}
                    minDistance={reach.minDistance}
                    maxDistance={reach.maxDistance}
                />
            ))}
        </>
    );
}
