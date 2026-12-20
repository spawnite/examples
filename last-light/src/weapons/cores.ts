import { type Vector3Like } from "three";
import { type HitZone } from "@spawnite/engine/core";
import { ShadeKind, shadeSurfaces } from "../night/shades";
import { guardianScale, throwerScale } from "../creatures/kindScales";
import {
    type TimedZones,
    wardenZoneData,
    type ZoneCapsule,
    type ZonePart,
} from "./wardenZones";
import { creatureSpeedShare } from "../night/table";

//  Each creature's zones: its core, the weak spot a shot strikes for twice
//  its damage, which is its head on every kind (N9-02); and the parts of
//  its look that reach past its upright capsule, which a shot strikes for
//  its body damage. A glowing scar or crack on a body is a look and no
//  zone. The watcher has no core. A zone follows no bone, as
//  the weapon page says. Points are in the creature's own frame, metres
//  from its feet, its front along -z.

/** The name a hit on each zone carries. */
export enum CreatureZone {
    /** The 2x weak spot. */
    Core = "core",
    Hood = "hood",
    /** The warden's antlers, which stop a shot at its body damage. */
    Antler = "antler",
    Arm = "arm",
    Hand = "hand",
    /** The warden's skirt and root feet, where its hem flares past its
     *  capsule near the ground. */
    Robe = "robe",
}

/** Times a weapon's damage a hit on a core deals, the design's 2x. */
export const coreMultiplier = 2;
/** Times a weapon's damage a hit on a part deals: its body damage, so a
 *  part is no weak spot. */
const partMultiplier = 1;

/** A part of a creature's look past its capsule, at its body damage. */
type PartZone = Omit<HitZone, "multiplier">;

/** `zone` scaled by `scale` about the creature's feet, as its body is
 *  drawn. */
function scaleZone<Zone extends Pick<HitZone, "at" | "radius" | "to">>(
    zone: Zone,
    scale: number,
): Zone {
    if (scale === 1) return zone;
    const { at, to } = zone;
    return {
        ...zone,
        at: { x: at.x * scale, y: at.y * scale, z: at.z * scale },
        ...(to && {
            to: { x: to.x * scale, y: to.y * scale, z: to.z * scale },
        }),
        radius: zone.radius * scale,
    };
}

/** What a heavy on the common's rig does, which its head's zone follows
 *  outside its blow, as the room sets it each step. */
export enum KindPose {
    /** It stands, slumped. */
    Standing = "standing",
    /** It moves in a lamp's light. */
    Walking = "walking",
    /** It runs in the dark. */
    Running = "running",
    /** It flinches, or notices where its kind holds no `Noticing`. */
    Upright = "upright",
    /** It notices, through the room's hold of the notice: its flinch
     *  throws its head farther than its notice does. */
    Noticing = "noticing",
}

/** A clip past its blow whose frames a kind's zones follow one by one, by
 *  the seconds since it started. */
export enum KindTimeline {
    /** Its flinch from a hit on its left, as the herd plays it on any hit. */
    FlinchLeft = "flinch-left",
    /** Its flinch from a hit on its right. */
    FlinchRight = "flinch-right",
    /** Its notice: the head's snap up as it turns to its hunt. */
    Notice = "notice",
    /** Its kneel: the ease down, then the held pose. */
    Kneel = "kneel",
    /** Its quarter turn in place to its left, its feet stepping round. */
    TurnLeft = "turn-left",
    /** Its quarter turn in place to its right. */
    TurnRight = "turn-right",
    /** Its roar: its chest reared up, its head back and its arms out. */
    Roar = "roar",
    /** Its throw of a brand: the arm drawn back, the whip and the bow. */
    Throw = "throw",
}

/** A frame of a timeline: the timeline and the frame's index in it. */
export type KindMoment = `${KindTimeline}:${number}`;

/** A blow's moment, its index in its kind's `moments`; a pose; or a frame
 *  of one of its timelines. */
export type KindHead = KindPose | number | KindMoment;

/** A frame's end, seconds into its clip as the herd plays it, and its
 *  head. */
type TimedCore = readonly [number, CoreAt];

/** A kind's head in each pose, and in each moment of its blow, each ending
 *  at that many seconds into the blow's clip as the herd plays it
 *  (`src/night/claw.ts`'s `readBlowClipSeconds`), the last with the clip;
 *  and in each frame of its timelines, where it has them. */
interface KindHeads {
    poses: Readonly<Partial<Record<KindPose, CoreAt>>> & {
        readonly [KindPose.Standing]: CoreAt;
    };
    moments: readonly TimedCore[];
    timelines?: Readonly<Partial<Record<KindTimeline, readonly TimedCore[]>>>;
    /** The parts of its look past its head a shot strikes for its body
     *  damage, in each pose, moment and timeline frame, where it has any:
     *  none where left out. */
    parts?: {
        poses: Readonly<Partial<Record<KindPose, readonly PartZone[]>>>;
        moments: readonly (readonly PartZone[])[];
        timelines?: Readonly<
            Partial<Record<KindTimeline, readonly (readonly PartZone[])[]>>
        >;
    };
}

/** A capsule from `at` to `to`, `radius` round. */
const capsule = (
    [ax, ay, az]: readonly [number, number, number],
    [tx, ty, tz]: readonly [number, number, number],
    radius: number,
): CoreAt => ({
    at: { x: ax, y: ay, z: az },
    to: { x: tx, y: ty, z: tz },
    radius,
});

/** The thrower's head at rest, its core: the name and the multiplier a
 *  hit on it carries, where a hit with no contact point stands, and the
 *  zone of a thrower spawned before it wore its model. Fitted to the drawn
 *  head at rest at the model's size, drawn and struck at `throwerScale`. A
 *  shot judges the head on its `Head` bone, posed at the clip and moment
 *  the thrower plays (`./throwerModel.ts`). */
const throwerCore: CoreAt = scaleZone(
    capsule([0.021, 1.478, -0.087], [0.037, 1.512, -0.132], 0.115),
    throwerScale,
);

/** The heavy's head through either hit clip, laid across the path from
 *  where a flinch throws it to one side to the other: the radius that holds
 *  0.95 of it and the eyes on every frame, with the least of the capsule's
 *  outline off the head from the front and the side. */
const heavyFlinchHead = capsule(
    [-0.229, 2.347, -0.202],
    [0.222, 2.352, -0.199],
    0.315,
);
/** Seconds the heavy's hit clips run (`HeavyClip.HitLeft` and `HitRight`),
 *  which every page plays on each hit outside its blow. */
export const heavyHitSeconds = 0.8;
/** Either flinch as one frame over its clip's whole run, from the hit. */
const heavyFlinch: readonly TimedCore[] = [[heavyHitSeconds, heavyFlinchHead]];

/** The heavy's head at its draw scale, in each pose and each moment of
 *  its blow, one capsule each, fitted to the drawn head through the frames
 *  the herd plays in it (`test/creatures/kindHeadFit.test.ts`). Its
 *  flinches throw the head 0.3 m
 *  to either side and its blow sweeps it across its front, so those
 *  capsules hold the head's whole path.
 *  ponytail: fitted capsules go stale when a clip the model is built from
 *  changes; the heavy's head on the engine's read, as the thrower's, lifts
 *  them. */
const heavyHeads: KindHeads = {
    poses: {
        [KindPose.Standing]: capsule(
            [0.053, 2.25, -0.272],
            [0.051, 2.261, -0.121],
            0.174,
        ),
        [KindPose.Walking]: capsule(
            [0.036, 2.26, -0.399],
            [0.033, 2.293, -0.237],
            0.188,
        ),
        [KindPose.Running]: capsule(
            [0.027, 2.193, -0.448],
            [0.042, 2.193, -0.418],
            0.266,
        ),
        [KindPose.Noticing]: capsule(
            [0.032, 2.295, -0.204],
            [-0.002, 2.324, -0.028],
            0.194,
        ),
        [KindPose.Upright]: heavyFlinchHead,
    },
    //  The blow: the head rises and drops to its right as both fists lift,
    //  then sweeps across its front with the strike and back.
    moments: [
        [0.133, capsule([0.061, 2.264, -0.13], [0.046, 2.279, -0.07], 0.22)],
        [0.199, capsule([0.161, 2.138, -0.132], [0.161, 2.153, -0.087], 0.235)],
        [0.233, capsule([0.263, 2.034, -0.129], [0.233, 2.034, -0.069], 0.21)],
        [0.266, capsule([0.329, 1.943, -0.102], [0.314, 1.943, -0.057], 0.219)],
        [0.299, capsule([0.391, 1.839, -0.045], [0.391, 1.839, -0.015], 0.228)],
        [0.333, capsule([0.458, 1.728, 0.021], [0.428, 1.728, 0.051], 0.223)],
        [0.366, capsule([0.494, 1.62, 0.092], [0.434, 1.62, 0.107], 0.213)],
        [0.499, capsule([0.535, 1.491, 0.169], [0.475, 1.491, 0.169], 0.218)],
        [0.533, capsule([0.155, 1.36, -0.651], [0.546, 1.452, 0.134], 0.231)],
        [0.566, capsule([-0.178, 1.445, -0.74], [0.088, 1.365, -0.734], 0.22)],
        [
            0.599,
            capsule([-0.291, 1.405, -0.723], [-0.49, 1.498, -0.531], 0.215),
        ],
        [
            0.633,
            capsule([-0.567, 1.548, -0.263], [-0.522, 1.563, -0.263], 0.393),
        ],
        [0.666, capsule([-0.386, 1.657, 0.066], [-0.461, 1.657, 0.066], 0.278)],
        [0.799, capsule([-0.345, 1.622, 0.209], [-0.178, 1.693, 0.177], 0.178)],
        [0.867, capsule([-0.28, 1.648, 0.255], [-0.069, 1.682, 0.225], 0.156)],
    ],
    //  One frame over each hit clip's whole run, from the hit, as every
    //  page plays the clip on any hit.
    timelines: {
        [KindTimeline.FlinchLeft]: heavyFlinch,
        [KindTimeline.FlinchRight]: heavyFlinch,
    },
};

/** A capsule as `wardenZones.ts` writes it. */
const readZoneCapsule = ([ax, ay, az, tx, ty, tz, radius]: ZoneCapsule) =>
    capsule([ax, ay, az], [tx, ty, tz], radius);

/** A part as `wardenZones.ts` writes it. */
const readZonePart = ([name, at]: ZonePart): PartZone => ({
    name,
    ...readZoneCapsule(at),
});

/** A timeline's heads and parts, frame by frame. */
const readTimed = (frames: readonly TimedZones[]) => ({
    heads: frames.map(([end, head]): TimedCore => [end, readZoneCapsule(head)]),
    parts: frames.map(([, , parts]) => parts.map(readZonePart)),
});

const wardenBlow = readTimed(wardenZoneData.timelines.blow);
const wardenTimelines = {
    [KindTimeline.FlinchLeft]: readTimed(
        wardenZoneData.timelines["flinch-left"],
    ),
    [KindTimeline.FlinchRight]: readTimed(
        wardenZoneData.timelines["flinch-right"],
    ),
    [KindTimeline.Notice]: readTimed(wardenZoneData.timelines.notice),
    [KindTimeline.Kneel]: readTimed(wardenZoneData.timelines.kneel),
    [KindTimeline.TurnLeft]: readTimed(wardenZoneData.timelines["turn-left"]),
    [KindTimeline.TurnRight]: readTimed(wardenZoneData.timelines["turn-right"]),
    [KindTimeline.Roar]: readTimed(wardenZoneData.timelines.roar),
    [KindTimeline.Throw]: readTimed(wardenZoneData.timelines.throw),
};
const wardenPoses = {
    [KindPose.Standing]: wardenZoneData.poses.standing,
    [KindPose.Walking]: wardenZoneData.poses.walking,
    [KindPose.Running]: wardenZoneData.poses.running,
    [KindPose.Noticing]: wardenZoneData.poses.noticing,
};

/** The warden's zones at its draw scale (`./wardenZones.ts`): its long
 *  skull in three capsules at twice the damage, and its antlers, forearms
 *  and hands where they stand outside its movement capsule, at its body
 *  damage. Each gait holds one set over its whole stride, whose phase the
 *  room does not know; its blow, flinches, notice and kneel hold each
 *  frame's own.
 *  ponytail: the room holds a frame's zones its whole 50 ms step, so in
 *  the blow's fastest frames a shot can meet the skull where it was drawn
 *  a frame before, and deals its body damage; the warden on its model's
 *  bones, as the thrower, lifts this. */
const wardenHeads: KindHeads = {
    poses: {
        [KindPose.Standing]: readZoneCapsule(wardenPoses.standing.head),
        [KindPose.Walking]: readZoneCapsule(wardenPoses.walking.head),
        [KindPose.Running]: readZoneCapsule(wardenPoses.running.head),
        [KindPose.Noticing]: readZoneCapsule(wardenPoses.noticing.head),
    },
    moments: wardenBlow.heads,
    timelines: {
        [KindTimeline.FlinchLeft]: wardenTimelines["flinch-left"].heads,
        [KindTimeline.FlinchRight]: wardenTimelines["flinch-right"].heads,
        [KindTimeline.Notice]: wardenTimelines.notice.heads,
        [KindTimeline.Kneel]: wardenTimelines.kneel.heads,
        [KindTimeline.TurnLeft]: wardenTimelines["turn-left"].heads,
        [KindTimeline.TurnRight]: wardenTimelines["turn-right"].heads,
        [KindTimeline.Roar]: wardenTimelines.roar.heads,
        [KindTimeline.Throw]: wardenTimelines.throw.heads,
    },
    parts: {
        poses: {
            [KindPose.Standing]: wardenPoses.standing.parts.map(readZonePart),
            [KindPose.Walking]: wardenPoses.walking.parts.map(readZonePart),
            [KindPose.Running]: wardenPoses.running.parts.map(readZonePart),
            [KindPose.Noticing]: wardenPoses.noticing.parts.map(readZonePart),
        },
        moments: wardenBlow.parts,
        timelines: {
            [KindTimeline.FlinchLeft]: wardenTimelines["flinch-left"].parts,
            [KindTimeline.FlinchRight]: wardenTimelines["flinch-right"].parts,
            [KindTimeline.Notice]: wardenTimelines.notice.parts,
            [KindTimeline.Kneel]: wardenTimelines.kneel.parts,
            [KindTimeline.TurnLeft]: wardenTimelines["turn-left"].parts,
            [KindTimeline.TurnRight]: wardenTimelines["turn-right"].parts,
            [KindTimeline.Roar]: wardenTimelines.roar.parts,
            [KindTimeline.Throw]: wardenTimelines.throw.parts,
        },
    },
};

/** The kinds on the common's rig whose head follows a `KindHead`.
 *  ponytail: the heavy and the guardian keep a table of head capsules, one
 *  a pose, until they wear their model as the thrower does. */
export type RiggedKind =
    ShadeKind.Breaker | ShadeKind.Guardian | ShadeKind.Warden;

/** `heads` scaled by `scale` about the feet, as the body is drawn. */
const scaleHeads = (heads: KindHeads, scale: number): KindHeads => ({
    poses: Object.fromEntries(
        Object.entries(heads.poses).map(([pose, core]) => [
            pose,
            scaleZone(core, scale),
        ]),
    ) as KindHeads["poses"],
    moments: heads.moments.map(
        ([end, core]) => [end, scaleZone(core, scale)] as const,
    ),
    ...(heads.timelines && {
        timelines: Object.fromEntries(
            Object.entries(heads.timelines).map(([timeline, frames]) => [
                timeline,
                frames.map(
                    ([end, core]) => [end, scaleZone(core, scale)] as const,
                ),
            ]),
        ),
    }),
});

const kindHeads: Readonly<Record<RiggedKind, KindHeads>> = {
    [ShadeKind.Breaker]: heavyHeads,
    //  The heavy's head at the guardian's scale, as its body is drawn.
    [ShadeKind.Guardian]: scaleHeads(heavyHeads, guardianScale),
    [ShadeKind.Warden]: wardenHeads,
};

/** Metres a second over which each kind on the common's rig runs, and
 *  under which it walks, as the room's zones and the page's clips both
 *  read it: the heavy's 1.85, under its 2.4 (`night/table.ts`). */
export const kindRunFrom: Readonly<Record<RiggedKind, number>> = {
    [ShadeKind.Breaker]: 3.75 * creatureSpeedShare,
    //  The Pine's boss walks at every speed it moves: drawn 1.6 times the
    //  heavy's size, its walk paces near the heavy's 2.4, where its run
    //  would play at half its pace.
    [ShadeKind.Guardian]: Number.POSITIVE_INFINITY,
    //  Drawn 2.2 times the heavy's size, it walks at every speed as well.
    [ShadeKind.Warden]: Number.POSITIVE_INFINITY,
};
const kindStandUnder = 0.4;

/** The gait pose of a heavy moving at `speed`. */
export function readKindGait(kind: RiggedKind, speed: number) {
    if (speed > kindRunFrom[kind]) return KindPose.Running;
    if (speed > kindStandUnder) return KindPose.Walking;
    return KindPose.Standing;
}

/** `pose`'s timeline and frame, where it is a timeline's frame. */
function readMoment(pose: KindHead) {
    if (typeof pose !== "string" || !pose.includes(":")) return null;
    const [timeline, index] = pose.split(":");
    return { timeline: timeline as KindTimeline, index: Number(index) };
}

/** The capsule of a heavy's head in `pose`. */
function readKindHead(kind: RiggedKind, pose: KindHead): CoreAt {
    const heads = kindHeads[kind];
    if (typeof pose === "number")
        return (heads.moments[pose] ?? heads.moments[0])[1];
    const moment = readMoment(pose);
    if (moment) {
        const frame = heads.timelines?.[moment.timeline]?.[moment.index];
        return frame ? frame[1] : heads.poses[KindPose.Standing];
    }
    return heads.poses[pose as KindPose] ?? heads.poses[KindPose.Standing];
}

/** Whether a heavy of `kind` follows `timeline` frame by frame. */
export function hasKindTimeline(kind: RiggedKind, timeline: KindTimeline) {
    return Boolean(kindHeads[kind].timelines?.[timeline]);
}

/** The frame of `timeline` a heavy `seconds` into its clip stands in, or
 *  null where its kind has no such timeline or the clip has ended; a kneel
 *  holds its last frame. */
export function readKindTimelinePose(
    kind: RiggedKind,
    timeline: KindTimeline,
    seconds: number,
): KindMoment | null {
    const frames = kindHeads[kind].timelines?.[timeline];
    if (!frames || seconds < 0) return null;
    const index = frames.findIndex(([end]) => seconds < end);
    if (index >= 0) return `${timeline}:${index}`;
    return timeline === KindTimeline.Kneel
        ? `${timeline}:${frames.length - 1}`
        : null;
}

/** The shot pose through the notice's authored 0.4 s. The draw clock
 *  carries fractional ticks. Compare the end at the precision the
 *  room keeps for stamped times, including after streaming. */
export function readKindNoticePose(kind: RiggedKind, seconds: number) {
    const stampedAge = Math.round(seconds * 10_000) / 10_000;
    if (seconds < 0 || stampedAge >= 0.4) return null;
    return (
        readKindTimelinePose(kind, KindTimeline.Notice, seconds) ??
        KindPose.Noticing
    );
}

/** The shot pose through the Pine's Warden's roar, its notice, for the
 *  roar clip's own length, at the precision `readKindNoticePose` compares
 *  its end. */
export function readKindRoarPose(kind: RiggedKind, seconds: number) {
    if (seconds < 0) return null;
    return readKindTimelinePose(
        kind,
        KindTimeline.Roar,
        Math.round(seconds * 10_000) / 10_000,
    );
}

/** Whether a hit stamped at `hitAtSeconds`, -1 for none, came at or after
 *  `atSeconds`: a hit since a notice began cuts it, by the room's stamps,
 *  so the zones and every page end the Pine's Warden's roar on one hit. */
export function isHitSince(hitAtSeconds: number, atSeconds: number) {
    return hitAtSeconds >= 0 && hitAtSeconds >= atSeconds;
}

/** The moment of its blow a heavy `seconds` into the blow's clip stands
 *  in, or null outside the clip. */
export function readKindBlowPose(kind: RiggedKind, seconds: number) {
    if (seconds < 0) return null;
    const index = kindHeads[kind].moments.findIndex(([end]) => seconds < end);
    return index < 0 ? null : index;
}

/** The seconds the blow clip of a heavy runs. */
export function readKindBlowSeconds(kind: RiggedKind) {
    return kindHeads[kind].moments.at(-1)![0];
}

/** The head zone of a heavy in `pose`, at twice the damage. */
export function readKindHeadZone(kind: RiggedKind, pose: KindHead): HitZone {
    return readCore(kind, readKindHead(kind, pose));
}

/** Every zone of a heavy in `pose`, as the room sets them: its head first,
 *  then the parts of its look past it its kind holds there. A fresh list
 *  of fresh zones, for a trait to own. */
export function readKindZones(kind: RiggedKind, pose: KindHead): HitZone[] {
    return readPreparedZones(kind, pose).map((zone) => ({ ...zone }));
}

/** Each heavy's zones by pose, built once. */
const preparedZones = new Map<RiggedKind, Map<KindHead, readonly HitZone[]>>();

/** `readKindZones`' list, built on first use and shared after: what the
 *  room compares its zones against each step. */
function readPreparedZones(
    kind: RiggedKind,
    pose: KindHead,
): readonly HitZone[] {
    let byPose = preparedZones.get(kind);
    if (!byPose) preparedZones.set(kind, (byPose = new Map()));
    const prepared = byPose.get(pose);
    if (prepared) return prepared;
    const { parts } = kindHeads[kind];
    const moment = readMoment(pose);
    const shown =
        (typeof pose === "number"
            ? parts?.moments[pose]
            : moment
              ? parts?.timelines?.[moment.timeline]?.[moment.index]
              : parts?.poses[pose as KindPose]) ?? [];
    const zones = [
        readKindHeadZone(kind, pose),
        ...shown.map((part) =>
            part.name === CreatureZone.Core
                ? readCore(kind, part)
                : { ...part, multiplier: partMultiplier },
        ),
    ];
    byPose.set(pose, zones);
    return zones;
}

/** Whether a page that first draws a heavy plays `timeline`, the flinch
 *  of its last hit, `seconds` after that hit: while the flinch's clip runs
 *  and the room's `zones` hold no blow, which comes first. */
export function isKindFlinchShown(
    kind: RiggedKind,
    zones: readonly HitZone[],
    timeline: KindTimeline.FlinchLeft | KindTimeline.FlinchRight,
    seconds: number,
) {
    return (
        typeof readKindPose(kind, zones) !== "number" &&
        readKindTimelinePose(kind, timeline, seconds) !== null
    );
}

/** The pose the room holds a heavy's head zone in, read back: Standing
 *  where none matches. */
export function readKindPose(
    kind: RiggedKind,
    zones: readonly HitZone[],
): KindHead {
    const head = zones.find((zone) => zone.name === CreatureZone.Core);
    if (!head) return KindPose.Standing;
    const heads = kindHeads[kind];
    const isAt = (core: CoreAt) =>
        isSamePlace(head.at, core.at) && isSamePlace(head.to, core.to);
    for (const pose of Object.values(KindPose)) {
        const core = heads.poses[pose];
        if (core && isAt(core)) return pose;
    }
    const moment = heads.moments.findIndex(([, core]) => isAt(core));
    if (moment >= 0) return moment;
    for (const timeline of Object.values(KindTimeline)) {
        const index =
            heads.timelines?.[timeline]?.findIndex(([, core]) => isAt(core)) ??
            -1;
        if (index >= 0) return `${timeline}:${index}`;
    }
    return KindPose.Standing;
}

/** Whether `zones` are a heavy's zones in `pose`, as `readKindZones` gives
 *  them: frames that hold the same head, such as a held kneel's, read the
 *  same. */
export function isKindZonedAt(
    kind: RiggedKind,
    zones: readonly HitZone[],
    pose: KindHead,
) {
    const wanted = readPreparedZones(kind, pose);
    return (
        zones.length === wanted.length &&
        wanted.every(
            (zone, index) =>
                zones[index].name === zone.name &&
                zones[index].radius === zone.radius &&
                isSamePlace(zones[index].at, zone.at) &&
                isSamePlace(zones[index].to, zone.to),
        )
    );
}

/** The common Ashen's head at rest, its core: the name and the multiplier
 *  a hit on it carries, and where a hit with no contact point stands. A
 *  shot judges the head on its `Head` bone, posed at the clip and moment
 *  the common plays (`./ashenModel.ts`). */
const ashenCore: CoreAt = {
    at: { x: 0, y: 1.53, z: -0.04 },
    to: { x: 0, y: 1.51, z: -0.11 },
    radius: 0.14,
};

/** The watcher's parts past its 0.4 m by 1.85 m capsule, fitted to the
 *  baked `watcher.glb`: the hood over the shoulders, up to its 2.47 m
 *  peak. A shot here takes no health, and the watcher folds back into the
 *  dark (`src/night/night.plugin.ts`). */
const watcherParts: readonly PartZone[] = [
    {
        name: CreatureZone.Hood,
        at: { x: 0, y: 1.8, z: -0.05 },
        to: { x: 0, y: 2.21, z: -0.05 },
        radius: 0.28,
    },
];

/** Metres two places of one zone may differ by and stand as one, over the
 *  store's rounding. */
const sameMetres = 1e-4;

const isSamePlace = (a: Vector3Like | undefined, b: Vector3Like | undefined) =>
    a === b ||
    (a !== undefined &&
        b !== undefined &&
        Math.abs(a.x - b.x) < sameMetres &&
        Math.abs(a.y - b.y) < sameMetres &&
        Math.abs(a.z - b.z) < sameMetres);

/** A kind with a core, its head: every kind but the watcher. */
export type CoredKind = Exclude<ShadeKind, ShadeKind.Watcher>;

/** A core's place and radius, and its other end where it is a capsule, a
 *  weak spot at twice the damage. */
type CoreAt = Pick<HitZone, "at" | "radius" | "to">;

/** One kind's zones: its cores, its head first, or none for the watcher;
 *  and its parts. The type holds the watcher alone to no core. */
type KindZones<Kind extends ShadeKind> = {
    parts: readonly PartZone[];
} & (Kind extends ShadeKind.Watcher
    ? { cores: null }
    : { cores: readonly [CoreAt, ...CoreAt[]] });

/** Each kind's zones, so a new kind is a type error until it has its own,
 *  as `shadeCapsules` asks of its body. */
const kindZones: { readonly [Kind in ShadeKind]: KindZones<Kind> } = {
    [ShadeKind.Shade]: { cores: [ashenCore], parts: [] },
    [ShadeKind.Watcher]: {
        cores: null,
        parts: watcherParts,
    },
    [ShadeKind.Caster]: { cores: [throwerCore], parts: [] },
    [ShadeKind.Breaker]: {
        cores: [heavyHeads.poses[KindPose.Standing]],
        parts: [],
    },
    [ShadeKind.Guardian]: {
        cores: [scaleZone(heavyHeads.poses[KindPose.Standing], guardianScale)],
        parts: [],
    },
    [ShadeKind.Warden]: {
        cores: [wardenHeads.poses[KindPose.Standing]],
        parts: wardenHeads.parts?.poses[KindPose.Standing] ?? [],
    },
};

/** A core of a creature of `kind`, a weak spot at twice the damage, made
 *  of its kind's core. Its parts name no surface, so a shot reads its
 *  body's, as its entity holds it. */
const readCore = (kind: CoredKind, core: CoreAt): HitZone => ({
    name: CreatureZone.Core,
    multiplier: coreMultiplier,
    surface: shadeSurfaces[kind].core,
    ...core,
});

/** Every core of a creature of `kind`, none for the watcher. */
const readCores = (kind: ShadeKind): HitZone[] =>
    kind === ShadeKind.Watcher
        ? []
        : kindZones[kind].cores.map((core) => readCore(kind, core));

/** The core zone of a creature of `kind`: its head. */
export function readCoreZone(kind: CoredKind): HitZone {
    return readCore(kind, kindZones[kind].cores[0]);
}

/** Every zone of a creature of `kind` at rest: its cores first, where it
 *  has any, so a ray that meets a part and a core at the same distance
 *  strikes the core, then its parts. */
export function readHitZones(kind: ShadeKind): HitZone[] {
    const { parts } = kindZones[kind];
    return [
        ...readCores(kind),
        ...parts.map((part) => ({ ...part, multiplier: partMultiplier })),
    ];
}
