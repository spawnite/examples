import { useFrame } from "@react-three/fiber";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MathUtils } from "three";
import {
    InstancedModel,
    isMotionReduced,
    useParticles,
    useSettings,
    useWorld,
    Views,
    type DetailLevel,
    type InstancePlacement,
    type InstancedModelProps,
    type ParticleEffect,
    type Position,
} from "@spawnite/engine";
import type { Clearing } from "../gathering/clearing";
import { shadeWoundEmbers } from "../effects/effectFiles";
import {
    beatGraceSeconds,
    burnSeconds,
    findPlantingBeat,
    readSweepArrival,
    type PlantingBeat,
} from "../lantern/sweepBeat";

//  A planting's clearing on the page: each young tree and sapling on the
//  land burns down into the ground as the planting's ring of embers
//  reaches it, a few embers lifting off it, so the clearing reads as the
//  lantern's fire taking the land. It reads the planting's beat, the clock
//  the ring runs on (`lantern/sweepBeat.ts`), and where this page plays no
//  planting, as after a resync or with less motion asked for, the land
//  draws cleared.

/** The most copies of one planting that lift embers as they burn, spread
 *  evenly over the land, so a thick stand costs the particles no more. */
const mostBurstCopies = 36;
/** Embers each burning copy lifts, and metres over its foot they start. */
const burstEmbers = 4;
const burstLift = 0.5;

/** The temporary copies of one model that a planting cleared, drawn as
 *  concealing, so they carry no parity role of their own. */
export type ClearingShrinkSet = Without<InstancedModelProps, ParityRole> & {
    id: string;
};

/** A set the shrink keeps mounted from the start, by the `id` of the
 *  shrink sets it draws: its model and look, with no copies. */
export type ClearingShrinkSource = Without<
    InstancedModelProps,
    ParityRole | "instances"
> & {
    id: string;
};

type ParityRole = "conceals" | "cue" | "decoration";

/** A set's props but `Keys`, each union member's kept apart. */
type Without<Props, Keys extends PropertyKey> = Props extends unknown
    ? Omit<Props, Keys>
    : never;

interface ClearingShrinkProps {
    change: number;
    clearings: readonly Clearing[];
    fresh: readonly Clearing[];
    sets: readonly ClearingShrinkSet[];
    /** The sets kept mounted from the start, so a planting mounts none. */
    kept?: readonly ClearingShrinkSource[];
    /** The embers a burning copy lifts: the night's wound embers where left
     *  out. */
    embers?: ParticleEffect;
}

interface TimedCopy {
    instance: InstancePlacement;
    size: Position;
    startsAt: number;
}

interface TimedSet {
    source: ClearingShrinkSet;
    levels?: DetailLevel[];
    copies: TimedCopy[];
}

/** Where a burning copy lifts its embers, and when. */
interface EmberBurst {
    at: Position;
    startsAt: number;
}

interface ClearingMotion {
    id: string;
    plot: string;
    /** The clearing's middle, its lantern's foot. */
    x: number;
    z: number;
    batches: TimedSet[];
    endsAt: number;
    effect: ParticleEffect;
    /** The copies that lift embers, by when they start to burn. */
    bursts: EmberBurst[];
}

type PrepareShrinkOptions = Pick<ClearingShrinkProps, "change" | "sets"> & {
    clearing: Clearing;
    effect: ParticleEffect;
};

function clearingKey({ x, z, radius }: Clearing) {
    return `${x}/${z}/${radius}`;
}

function prepareShrink({
    change,
    sets,
    clearing,
    effect,
}: PrepareShrinkOptions): ClearingMotion {
    const timed: TimedCopy[] = [];
    let endsAt = 0;
    const batches = sets.flatMap((source): TimedSet[] => {
        const copies: TimedCopy[] = [];
        for (const instance of source.instances) {
            const [x, , z] = instance.position;
            const distance = Math.hypot(x - clearing.x, z - clearing.z);
            if (distance > clearing.radius) continue;
            const { scale = 1 } = instance;
            const copy: TimedCopy = {
                instance,
                size: typeof scale === "number" ? [scale, scale, scale] : scale,
                startsAt: readSweepArrival(distance, clearing.radius),
            };
            endsAt = Math.max(endsAt, copy.startsAt + burnSeconds);
            copies.push(copy);
            timed.push(copy);
        }
        if (copies.length === 0) return [];
        return [
            { source, levels: readShadowlessLevels(source.levels), copies },
        ];
    });
    timed.sort((one, other) => one.startsAt - other.startsAt);
    const stride = Math.max(timed.length / mostBurstCopies, 1);
    const bursts: EmberBurst[] = [];
    for (let index = 0; index < timed.length; index += stride) {
        const { instance, startsAt } = timed[Math.floor(index)];
        const [x, y, z] = instance.position;
        bursts.push({ at: [x, y + burstLift, z], startsAt });
    }
    const plot = clearingKey(clearing);
    return {
        id: `${change}:${plot}`,
        plot,
        x: clearing.x,
        z: clearing.z,
        batches,
        endsAt,
        effect,
        bursts,
    };
}

/** A copy `seconds` into its clearing's motion: whole until the ring
 *  reaches it, then burning down into the ground, its height going faster
 *  than its width, so it sinks into its own foot as a burnt stem does. */
function shrinkCopy(
    { instance, size, startsAt }: TimedCopy,
    seconds: number,
): InstancePlacement[] {
    if (seconds <= startsAt) return [instance];
    const share = (seconds - startsAt) / burnSeconds;
    if (share >= 1) return [];
    const across = 1 - MathUtils.smoothstep(share, 0, 1);
    const up = 1 - MathUtils.smoothstep(Math.min(share * 1.4, 1), 0, 1);
    const [x, y, z] = size;
    return [{ ...instance, scale: [x * across, y * up, z * across] }];
}

/** The copies each kept set draws at `elapsed`, every motion's merged: a
 *  set two plantings shrink at once draws both's copies. */
function listShrinkingCopies(
    motions: readonly ClearingMotion[],
    elapsed: ReadonlyMap<string, number>,
    keptIds: ReadonlySet<string>,
) {
    const lists = new Map<string, InstancePlacement[]>();
    for (const motion of motions) {
        const seconds = elapsed.get(motion.id) ?? 0;
        for (const { source, copies } of motion.batches) {
            if (!keptIds.has(source.id)) continue;
            let list = lists.get(source.id);
            if (!list) lists.set(source.id, (list = []));
            for (const copy of copies) list.push(...shrinkCopy(copy, seconds));
        }
    }
    return lists;
}

interface ClearingClockProps {
    motions: readonly ClearingMotion[];
    onTick: (elapsed: ReadonlyMap<string, number>) => void;
}

/** What one motion's clock holds between frames: its planting's beat
 *  once found, the seconds waited for it, and the next copy to lift its
 *  embers, by its `bursts`' order. */
interface MotionClock {
    beat?: PlantingBeat;
    waited: number;
    nextBurst: number;
}

/** Moves every motion's seconds to its planting's beat each frame, mounted
 *  only while one runs. A motion with no beat within the grace, or one for
 *  a player who asked for less motion, jumps to its end: the land drawn
 *  cleared. A beat its view ended early does the same. */
function ClearingClock({ motions, onTick }: ClearingClockProps) {
    const world = useWorld();
    const elapsedRef = useRef(new Map<string, number>());
    const clocksRef = useRef(new Map<string, MotionClock>());
    const particles = useParticles();
    useFrame((_state, delta) => {
        const elapsed = elapsedRef.current;
        const clocks = clocksRef.current;
        const isStill = isMotionReduced(useSettings.getState());
        let isMoved = false;
        for (const motion of motions) {
            let clock = clocks.get(motion.id);
            if (!clock)
                clocks.set(motion.id, (clock = { waited: 0, nextBurst: 0 }));
            clock.beat ??= findPlantingBeat(world, motion.x, motion.z);
            const seconds = readMotionSeconds(motion, clock, isStill, delta);
            const { bursts, effect } = motion;
            while (
                seconds < motion.endsAt &&
                clock.nextBurst < bursts.length &&
                bursts[clock.nextBurst].startsAt <= seconds
            ) {
                const { at } = bursts[clock.nextBurst++];
                particles.spawn(effect, { at, count: burstEmbers });
            }
            if (elapsed.get(motion.id) === seconds) continue;
            elapsed.set(motion.id, seconds);
            isMoved = true;
        }
        for (const id of elapsed.keys())
            if (!motions.some((motion) => motion.id === id)) {
                elapsed.delete(id);
                clocks.delete(id);
            }
        if (isMoved) onTick(new Map(elapsed));
    });
    return null;
}

/** `motion`'s seconds this frame: its planting's beat's, or its end where
 *  it draws the land cleared. */
function readMotionSeconds(
    motion: ClearingMotion,
    clock: MotionClock,
    isStill: boolean,
    delta: number,
) {
    const { beat } = clock;
    if (isStill || beat?.isOver) return motion.endsAt;
    if (beat) return Math.min(beat.seconds, motion.endsAt);
    clock.waited += Math.min(Math.max(delta, 0), 0.1);
    return clock.waited >= beatGraceSeconds ? motion.endsAt : 0;
}

/** A set's levels with no shadow, as a shrinking copy casts none. */
function readShadowlessLevels(levels: DetailLevel[] | undefined) {
    return levels?.map((level) => ({ ...level, castShadow: false }));
}

/** Holds each planting's shrink until its last copy goes or its plot
 *  packs. Each of `kept`'s sets stands mounted from the start, empty
 *  between plantings, so a planting hands it copies and mounts nothing; a
 *  set no kept one names mounts with its planting's shrink and goes with
 *  it. */
export function ClearingShrink({
    change,
    clearings,
    fresh,
    sets,
    kept = noKeptSets,
    embers = shadeWoundEmbers,
}: ClearingShrinkProps) {
    const [motions, setMotions] = useState<readonly ClearingMotion[]>([]);
    const [elapsed, setElapsed] =
        useState<ReadonlyMap<string, number>>(noElapsed);
    //  A new change starts its shrink in the render that brings it, as
    //  React adjusts state from a prop, so the planting's frame renders
    //  its sets once, already holding the cleared copies.
    const [drawnChange, setDrawnChange] = useState<number | undefined>();
    if (drawnChange !== change) {
        setDrawnChange(change);
        const standing = new Set(clearings.map(clearingKey));
        const started = fresh
            .map((clearing) =>
                prepareShrink({ change, clearing, sets, effect: embers }),
            )
            .filter(({ batches }) => batches.length > 0);
        const staying = motions.filter(({ plot }) => standing.has(plot));
        if (started.length > 0 || staying.length !== motions.length)
            setMotions([...staying, ...started]);
    }
    //  A motion whose last copy is gone ends.
    useLayoutEffect(() => {
        const done = motions.filter(
            ({ id, endsAt }) => (elapsed.get(id) ?? 0) >= endsAt,
        );
        if (done.length > 0)
            setMotions((active) =>
                active.filter((motion) => !done.includes(motion)),
            );
    }, [motions, elapsed]);
    const keptLevels = useMemo(
        () =>
            new Map(
                kept.map(({ id, levels }) => [
                    id,
                    readShadowlessLevels(levels),
                ]),
            ),
        [kept],
    );
    const keptIds = new Set(kept.map(({ id }) => id));
    const lists = listShrinkingCopies(motions, elapsed, keptIds);
    return (
        <Views>
            {motions.length > 0 && (
                <ClearingClock motions={motions} onTick={setElapsed} />
            )}
            {/* Concealing from the mount: a shrinking copy still hides a
                character on this page until it shrinks away, and a role read
                from the copies' heights would turn as a set fills or
                shrinks, making its draws anew. */}
            {kept.map(({ id, ...set }) => (
                <SteadyInstancedModel
                    key={`kept:${id}`}
                    {...set}
                    levels={keptLevels.get(id)}
                    instances={lists.get(id) ?? noCopies}
                    collider={false}
                    castShadow={false}
                    static={false}
                    conceals
                />
            ))}
            {motions.flatMap(({ id: motionId, batches }) =>
                batches.map(({ source: { id, ...set }, levels, copies }) => {
                    if (keptIds.has(id)) return null;
                    const seconds = elapsed.get(motionId) ?? 0;
                    const instances = copies.flatMap((copy) =>
                        shrinkCopy(copy, seconds),
                    );
                    return (
                        instances.length > 0 && (
                            <InstancedModel
                                key={`${motionId}:${id}`}
                                {...set}
                                levels={levels}
                                instances={instances}
                                collider={false}
                                castShadow={false}
                                static={false}
                                conceals
                            />
                        )
                    );
                }),
            )}
        </Views>
    );
}

/** A kept set that renders again only where its copies or look changed,
 *  so a render with nothing shrinking renders none of them. */
const SteadyInstancedModel = memo(InstancedModel);

const noKeptSets: readonly ClearingShrinkSource[] = [];
const noElapsed: ReadonlyMap<string, number> = new Map();
const noCopies: InstancePlacement[] = [];
