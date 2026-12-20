import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
    box,
    SurfaceType,
    Entity,
    GroundTrait,
    InstancedModel,
    registerGlowSprite,
    requireHeightfieldSurface,
    useQuery,
    useQueryFirst,
    useTrait,
    useWorld,
    Views,
    type InstancePlacement,
} from "@spawnite/engine";
import { arcCosine, cosine, hashNumbers, sine } from "@spawnite/engine/core";
import {
    Color,
    MathUtils,
    MeshBasicMaterial,
    Vector3,
    type ColorRepresentation,
    type Group,
} from "three";
//  The watchpost's models, registered with their painted materials.
import "../models";
import models from "../models.json";
import { PaintedFlame } from "../lantern/PaintedFlame";
import { LandmarkChestTrait, readChestYaw } from "./chest";
import { LanternCore } from "../lantern/LanternCore";
import { holdNightGlow } from "../effects/heldGlow";
import { CacheYardCues, layCacheYard } from "./CacheYard";
import { SiteStatesTrait } from "./siteStates";
import { LandmarkGround, WorkingGround } from "./LandmarkGround";
import {
    faceAlong,
    fitToGround,
    placeOnCopy,
    seatOnGround,
    type HulledModelId,
    type PlacedSolid,
} from "./yardFit";
import {
    BurntCampYards,
    FittedYardColliders,
    layCamps,
    layWorkings,
    solidYardModels,
} from "./BurntCampYards";
import { RoadPostYards } from "./RoadPostYards";
import { HeartGlow, HeartYards, layHeartStump } from "./HeartYard";
import { DrawWithin } from "./DrawWithin";
import { useNearestYards } from "./nearestYards";
import {
    beadReach,
    cacheMarkerModel,
    readYardLevels,
    readYardReach,
    type YardModelId,
} from "./yardReach";
import {
    fortFire,
    fortHut,
    fortTower,
    isGuardianSite,
    isSiteOnMap,
    listSitesOfKind,
    placeInYard,
    SiteKind,
    type GuardianSite,
    type HeartSite,
    type WatchFortSite,
    listCampYards,
} from "./sites";
import { useLandmarkSites } from "./useLandmarkSites";
import { LampLight } from "../lantern/LampLight";
import { useFrameSieges } from "../night/frameSieges";

//  Each landmark's yard on the valley: its tower and hut, and its palisade
//  of stake runs ringed round the yard with the gate's gap toward the road
//  and a breach at the back, each run on the ground under it and solid by
//  its model's hull, so a character walks round the stakes, a creature's
//  sight stops at them and a shot strikes them. The tower's footings
//  stand solid, and so do the hut's walls round the chest. High in the cab, the watch lamp burns cold: a blue-white
//  light that lights the cab and nothing on the ground, a cue that marks
//  the place from the line at night and never warms the frame.

/** Metres a palisade run is long, the model's own. */
const runLength = 3;
/** How much longer than its model each run of the ring stands: 6 cm at
 *  each end, which brings the widest gap between two runs, the north
 *  fort's, from 0.52 to about 0.43 m, under a keeper's 0.56 m body by a
 *  hand. The gap by a gate post stays wider: the run's end stands off
 *  the post across the ring, not along it. */
export const runStretch = 1.04;
/** Radians either side of the gate's bearing the gate's gap opens, and
 *  either side of its back the breach does. */
const gateGap = 0.2;
const breachGap = 0.14;
/** Radians a run leans at most, in or out of the yard. */
const runLeanRadians = 0.09;
/** Metres a run beds into the ground, so a slope never shows its foot. */
const sink = 0.25;

/** The watch lamp: high in the cab, cold, about the cab's reach. */
const lampHeight = 24.1;
const lampColor = "#9fc4ff";
const lampIntensity = 6;
const lampReach = 12;
/** Metres across the lamp's cold flame's radius. */
const lampBead = 0.4;
const lampHaloTint = new Color("#446bff");
/** The flame's bead: unlit and bright past the tone curve's knee, so it
 *  blooms where the level draws bloom and reads as light where it does
 *  not. */
const lampFlame = holdNightGlow(
    new MeshBasicMaterial({
        name: "watch-lamp-flame",
        color: new Color(lampColor).multiplyScalar(3),
        toneMapped: false,
    }),
);

/** Metres over the fire pit's ground its last embers stand, a hand: a
 *  warm point in the yard by night, the one sign the watch left lately. */
const emberLift = 0.14;
const emberColor = "#ff7a2e";
const emberGlow = new MeshBasicMaterial({
    name: "watch-ember",
    color: new Color(emberColor).multiplyScalar(2),
    toneMapped: false,
});

/** The tower's solid: its footings and the legs' foot, a cylinder round
 *  them, so a player walks round the tower's foot and under nothing. */
export const towerCollider = {
    shape: { type: "cylinder" as const, radius: 3.7, height: 3 },
    offset: [0, 1.5, 0] as [number, number, number],
};

/** The yaw that turns the tower's ladder out along `bearing`: its file's
 *  front, Blender's +y, exports as -z, a half turn from a copy's front. */
const ladderAlong = (bearing: number) => faceAlong(bearing) + Math.PI;

/** The hut's walls, solid as its model is not, each its middle in the
 *  hut's frame and its size along the yard's right, up and ahead, as
 *  `models/watchpost_kit.py` builds the hut round the chest:
 *  six logs to 1.8 m at the back, and each side's four boards, 0.5 m
 *  apart, falling from 1.9 m at the back to 1.3 m at the front, a box
 *  each, so a shot meets wood where wood shows. Its open side faces the
 *  gate's side. */
export const hutWalls: readonly {
    right: number;
    ahead: number;
    size: [number, number, number];
}[] = [
    { right: 0, ahead: -1.2, size: [3.2, 1.8, 0.35] },
    ...[1.62, -1.62].flatMap((right) =>
        [0, 1, 2, 3].map((board) => ({
            right,
            ahead: -1 + 0.5 * board,
            size: [0.12, 1.9 - 0.2 * board, 0.46] as [number, number, number],
        })),
    ),
];

/** The hut's lantern, left burning under the eave right over the chest,
 *  so the chest stands in the brightest pool in the yard: in the hut's
 *  frame, and how high over the hut's ground. */
const hutLantern = { right: 0.55, ahead: 1.2, lift: 1.3 };
const hutLanternColor = "#ffb257";
const hutLanternGlass = new MeshBasicMaterial({
    name: "watch-hut-lantern",
    color: new Color(hutLanternColor).multiplyScalar(2.4),
    toneMapped: false,
});

/** Stumps the lookout's cutters left on the gate's side of the clearing,
 *  where its field of view was cleared, so the cut reads as work done
 *  there once (est.). */
const stumpCount = 12;
/** Metres a stump stands clear of the patrol's loop and of the path's
 *  middle line, a body's width and a step. */
export const wayClearance = 1.6;
/** The gate model's posts: metres across the gap from its middle, as
 *  `models/watchpost_kit.py`'s `build_gate` stands them, their radius and
 *  height. The model's own baked mesh is its solid, its gap open; the
 *  walk test reads these. */
export const gatePosts = {
    across: [-2.85, 2.85],
    radius: 0.2,
    height: 3.7,
} as const;
/** Metres from a fallen run's rails to its stakes' tips, along the
 *  ground it lies on. */
const fallenReach = 2.6;
/** Runs of the palisade fallen into the yard, each in the yard's frame:
 *  where it lies and which way, radians from the gate's bearing. */
export const fallenRuns: readonly {
    right: number;
    ahead: number;
    turn: number;
}[] = [
    { right: 9, ahead: 4, turn: 1.2 },
    { right: -10, ahead: -1, turn: -0.4 },
];

/** The stumps on `site`'s gate side: each at a hashed point between the
 *  palisade and the clearing's edge, turned its own way. */
export function listStumps(site: WatchFortSite) {
    const stumps: { x: number; z: number; yawRadians: number }[] = [];
    for (let index = 0; index < stumpCount; index++) {
        //  Clear of the patrol's loop and of the path down the track, so
        //  no stump stands where the watch or a player walks.
        const across = (hashNumbers(index, 31) - 0.5) * Math.PI * 0.9;
        const out = MathUtils.lerp(
            site.patrol.radius + wayClearance,
            site.clearing.radius,
            hashNumbers(index, 37),
        );
        const sideways = out * sine(across);
        const shift =
            Math.abs(sideways) < wayClearance
                ? Math.sign(across || 1) * (wayClearance / out)
                : 0;
        const bearing = site.gateBearing + across + shift;
        stumps.push({
            x: site.middle.x + out * cosine(bearing),
            z: site.middle.z + out * sine(bearing),
            yawRadians: hashNumbers(index, 41) * Math.PI * 2,
        });
    }
    return stumps;
}

/** Metres from `site`'s middle to its palisade at bearing `angle`: the
 *  ring set by eye round the ground, not by a compass, out and in by up
 *  to a metre, true at the gate, where its posts stand. */
export function measureRingRadius(site: WatchFortSite, angle: number) {
    const wander = (at: number) =>
        0.7 * sine(2 * at + 0.9) + 0.35 * sine(5 * at + 2.1);
    return site.yardRadius + wander(angle) - wander(site.gateBearing);
}

/** The runs of `site`'s palisade: every run round its ring, but its
 *  gate's gap, its breach, and the run nearest each of `fallenRuns`,
 *  which lies beside the gap it left, so every gap has its cause. */
export function listFallenRuns(site: WatchFortSite) {
    const scale = site.yardRadius / 14;
    return fallenRuns.map(({ right, ahead, turn }) => ({
        right: right * scale,
        ahead: ahead * scale,
        turn,
    }));
}

export function listPalisadeRuns(site: WatchFortSite) {
    const runs: {
        x: number;
        z: number;
        yawRadians: number;
        height: number;
        leanRadians: number;
    }[] = [];
    const step = runLength / site.yardRadius;
    const count = Math.floor((2 * Math.PI) / step);
    const turn = (2 * Math.PI) / count;
    const fallenAngles = listFallenRuns(site).map((run) => {
        const at = placeInYard(site, run);
        return Math.atan2(at.z - site.middle.z, at.x - site.middle.x);
    });
    for (let index = 0; index < count; index++) {
        const angle =
            site.gateBearing + (index + 0.5) * ((2 * Math.PI) / count);
        //  Radians round the ring from the gate's bearing, 0 to a half turn.
        const fromGate = arcCosine(cosine(angle - site.gateBearing));
        if (fromGate < gateGap) continue;
        if (Math.PI - fromGate < breachGap) continue;
        if (
            fallenAngles.some(
                (fallen) => arcCosine(cosine(angle - fallen)) < turn / 2,
            )
        )
            continue;
        const radius = measureRingRadius(site, angle);
        runs.push({
            x: site.middle.x + radius * cosine(angle),
            z: site.middle.z + radius * sine(angle),
            yawRadians: faceAlong(angle),
            //  Each run cut and set by hand: its own height, and a lean
            //  in or out (est.).
            height: MathUtils.lerp(0.85, 1.15, hashNumbers(index, 11)),
            leanRadians: (hashNumbers(index, 13) - 0.5) * 2 * runLeanRadians,
        });
    }
    return runs;
}

/** The fort's fire pit and hut, each fitted to the ground at its anchor,
 *  `fortFire` and `fortHut`. */
const groundProps: readonly (HulledModelId & YardModelId)[] = [
    "watchpost-fire",
    "watchpost-hut",
];

/** The hut's solid walls and its lantern, turned and lifted with the hut
 *  as its copy stands, each point in the hut's file frame. */
function layHut(
    at: { x: number; z: number },
    fit: { y: number; rotation: [number, number, number] },
    yaw: number,
    walls: PlacedSolid[],
    lanterns: [number, number, number][],
) {
    const copy = placeOnCopy(models["watchpost-hut"], at, fit, yaw);
    for (const wall of hutWalls)
        walls.push({
            position: copy.placePoint(wall.right, wall.ahead, wall.size[1] / 2),
            rotation: [copy.facing.x, copy.facing.y, copy.facing.z],
            size: wall.size,
        });
    lanterns.push(
        copy.placePoint(hutLantern.right, hutLantern.ahead, hutLantern.lift),
    );
}

export function layYards(
    sites: readonly WatchFortSite[],
    readHeight: (x: number, z: number) => number,
) {
    const towers: InstancePlacement[] = [];
    const runs: InstancePlacement[] = [];
    const lamps: [number, number, number][] = [];
    const gates: InstancePlacement[] = [];
    const posts: [number, number, number][] = [];
    const embers: [number, number, number][] = [];
    const hutLanterns: [number, number, number][] = [];
    const props = new Map<YardModelId, InstancePlacement[]>();
    const walls: PlacedSolid[] = [];
    const stumps: InstancePlacement[] = [];
    const fallen: InstancePlacement[] = [];
    for (const site of sites) {
        const { x, z } = placeInYard(site, fortTower);
        const y = readHeight(x, z);
        towers.push({
            position: [x, y, z],
            yawRadians: ladderAlong(site.gateBearing),
        });
        lamps.push([x, y + lampHeight, z]);

        const yaw = ladderAlong(site.gateBearing);
        for (const model of groundProps) {
            const point = model === "watchpost-fire" ? fortFire : fortHut;
            const at = placeInYard(site, point);
            const fit = fitToGround(readHeight, at, yaw, models[model]);
            const placed = props.get(model) ?? [];
            placed.push({
                position: [at.x, fit.y, at.z],
                rotation: fit.rotation,
                yawRadians: yaw,
            });
            props.set(model, placed);
            if (model === "watchpost-hut")
                layHut(at, fit, yaw, walls, hutLanterns);
            else
                embers.push(
                    placeOnCopy(models[model], at, fit, yaw).placePoint(
                        0,
                        0,
                        emberLift,
                    ),
                );
        }
        const gate = placeInYard(site, { right: 0, ahead: site.yardRadius });
        gates.push({
            position: [gate.x, readHeight(gate.x, gate.z) - sink, gate.z],
            yawRadians: faceAlong(site.gateBearing),
        });
        for (const right of gatePosts.across) {
            const at = placeInYard(site, { right, ahead: site.yardRadius });
            posts.push([
                at.x,
                readHeight(at.x, at.z) + gatePosts.height / 2,
                at.z,
            ]);
        }
        for (const run of listPalisadeRuns(site))
            runs.push({
                position: [run.x, readHeight(run.x, run.z) - sink, run.z],
                yawRadians: run.yawRadians,
                rotation: [run.leanRadians, 0, 0],
                scale: [runStretch, run.height, 1],
            });
        for (const stump of listStumps(site))
            stumps.push({
                position: [stump.x, readHeight(stump.x, stump.z), stump.z],
                yawRadians: stump.yawRadians,
            });
        for (const run of listFallenRuns(site)) {
            const at = placeInYard(site, run);
            const yaw = faceAlong(site.gateBearing + run.turn);
            //  Its stakes' tips: laid on its face, its stakes point along
            //  the model's -z, its outside, turned by its yaw. Read there,
            //  it lies on the slope rather than over it.
            const tip = {
                x: at.x - sine(yaw) * fallenReach,
                z: at.z - cosine(yaw) * fallenReach,
            };
            //  The ground under its rails and its tips, at its middle and
            //  both ends across its width, along the model's x.
            const across = { x: cosine(yaw), z: -sine(yaw) };
            const readAt = (side: number, out: number) =>
                readHeight(
                    at.x +
                        across.x * runLength * 0.5 * side +
                        (tip.x - at.x) * out,
                    at.z +
                        across.z * runLength * 0.5 * side +
                        (tip.z - at.z) * out,
                );
            const rails = [readAt(0, 0), readAt(1, 0), readAt(-1, 0)];
            const tips = [readAt(0, 1), readAt(1, 1), readAt(-1, 1)];
            const mean = (reads: number[]) =>
                reads.reduce((sum, read) => sum + read, 0) / reads.length;
            const fall = Math.atan2(mean(tips) - mean(rails), fallenReach);
            //  Laid on its face, the model's y lies along its stakes, so a
            //  turn about y before the lay tilts its width.
            const roll = -Math.atan2(
                (rails[1] + tips[1]) / 2 - (rails[2] + tips[2]) / 2,
                runLength,
            );
            const rotation: [number, number, number] = [
                -Math.PI / 2 + fall,
                roll,
                0,
            ];
            const y = seatOnGround(
                readHeight,
                at,
                models["watchpost-palisade"],
                rotation,
                yaw,
            );
            fallen.push({
                position: [at.x, y, at.z],
                rotation,
                yawRadians: yaw,
            });
        }
    }
    return {
        towers,
        runs,
        gates,
        posts,
        lamps,
        embers,
        hutLanterns,
        props: [...props],
        walls,
        stumps,
        fallen,
    };
}

/** A file and the copies a yard lays of it. */
export type YardProps = readonly (readonly [
    YardModelId,
    readonly InstancePlacement[],
])[];

/** Each file the yards lay, once, with every yard's copies of it in
 *  order, and none with no copies: each mount is a batch set, which costs
 *  every pass its bookkeeping, so a file the camps and the watchposts both
 *  stand draws as one. */
export function joinYardProps(
    yards: readonly YardProps[],
): [YardModelId, InstancePlacement[]][] {
    const joined = new Map<YardModelId, InstancePlacement[]>();
    for (const props of yards)
        for (const [model, instances] of props) {
            if (instances.length === 0) continue;
            const copies = joined.get(model) ?? [];
            copies.push(...instances);
            joined.set(model, copies);
        }
    return [...joined];
}

/** A file the yards draw, with every copy of it and whether it stands
 *  solid by its own collider. */
export interface YardMount {
    model: YardModelId;
    instances: InstancePlacement[];
    isSolid: boolean;
}

interface YardMountSources {
    camps: Pick<ReturnType<typeof layCamps>, "props">;
    watchposts: Pick<ReturnType<typeof layYards>, "runs" | "fallen" | "props">;
    workings: Pick<ReturnType<typeof layWorkings>, "props">;
    caches?: YardProps;
}

/** Batch each file once across the camps, workings, watchposts and cache. */
export function listYardMounts({
    camps,
    watchposts,
    workings,
    caches = [],
}: YardMountSources): YardMount[] {
    return joinYardProps([
        camps.props,
        workings.props,
        [
            ["watchpost-palisade", watchposts.runs],
            ["watchpost-palisade", watchposts.fallen],
        ],
        watchposts.props,
        caches,
    ]).map(([model, instances]) => ({
        model,
        instances,
        isSolid:
            solidYardModels.has(model) ||
            model === "log-fallen" ||
            model === "rock-painted-e" ||
            model === cacheMarkerModel,
    }));
}

/** The forts whose lamp and hut lantern stand, the nearest the camera:
 *  two cues each, under the pool's 32 lights with the crowd's 10 carried
 *  lamps and the camps' (`litCampCount`). A fort further off keeps its
 *  lamp's and lantern's sprites. */
export const litFortCount = 3;

/** What `FortLights` takes: each fort's lamp, its hut's lantern and its
 *  fire pit's ember, and each Heart's hollow. */
interface FortLightsProps {
    sites: readonly WatchFortSite[];
    lamps: readonly [number, number, number][];
    hutLanterns: readonly [number, number, number][];
    embers: readonly [number, number, number][];
    hollows: readonly {
        site: HeartSite;
        at: [number, number, number];
        crown: [number, number, number];
    }[];
}

/** What `StaticGlows` takes: where each sprite stands, and how all draw. */
interface StaticGlowsProps {
    points: readonly (readonly [number, number, number])[];
    color: ColorRepresentation;
    intensity: number;
    size: number;
    minPixels: number;
}

/** A glow sprite at each of `points`, registered once, with no frame
 *  callback, as the engine's `registerGlowSprite` keeps points that never
 *  move. */
function StaticGlows({
    points,
    color,
    intensity,
    size,
    minPixels,
}: StaticGlowsProps) {
    const world = useWorld();
    useLayoutEffect(() => {
        const removes = points.map(([x, y, z]) =>
            registerGlowSprite(world, {
                position: new Vector3(x, y, z),
                color,
                intensity,
                size,
                minPixels,
            }),
        );
        return () => {
            for (const remove of removes) remove();
        };
    }, [world, points, color, intensity, size, minPixels]);
    return null;
}

/** Each fort's watch lamp, hut lantern and ember, and each Heart's
 *  hollow, their lights standing at the sites nearest the camera alone.
 *  Each fort lays one lamp, one hut and one fire pit, so the three lists
 *  share indexes; the hollows follow the lamps in the pick. */
function FortLights({
    sites,
    lamps,
    hutLanterns,
    embers,
    hollows,
}: FortLightsProps) {
    const lightPoints = useMemo(
        () => [...lamps, ...hollows.map(({ at }) => at)],
        [lamps, hollows],
    );
    const litForts = useNearestYards(lightPoints, litFortCount);
    const ledger = useTrait(useQueryFirst(SiteStatesTrait), SiteStatesTrait);
    const down = useMemo(
        () =>
            new Set(
                ledger?.entries
                    .filter((entry) => entry.guardianAtSeconds >= 0)
                    .map((entry) => entry.site),
            ),
        [ledger],
    );
    const activeLamps = useMemo(
        () =>
            lamps.map((at, index) => ({
                at,
                lit: !down.has(sites[index].id),
            })),
        [lamps, down, sites],
    );
    const glints = useMemo(
        () => activeLamps.filter(({ lit }) => lit).map(({ at }) => at),
        [activeLamps],
    );
    const halos = useRef<Group>(null);
    //  The halos round the fort's lamps fade with the lamp share where each
    //  lamp stands, as the light they stand for does: none by day, when
    //  they draw nothing, and a first bell's column lights only those it
    //  holds.
    const sieges = useFrameSieges();
    const haloLamps = useMemo(
        () =>
            activeLamps
                .filter(({ lit }, index) => lit && litForts.includes(index))
                .map(({ at }) => ({
                    at,
                    readShare: () => sieges.readLampShareAt(at[0], at[2]),
                })),
        [activeLamps, litForts, sieges],
    );
    useFrame(() => {
        if (halos.current)
            halos.current.visible = haloLamps.some(
                ({ readShare }) => readShare() > 0,
            );
    });
    return (
        <>
            <StaticGlows
                points={glints}
                color={lampColor}
                intensity={4}
                size={lampBead * 2}
                minPixels={4}
            />
            <group ref={halos} visible={false}>
                {haloLamps.map(({ at, readShare }) => (
                    <LanternCore
                        key={at.join(",")}
                        position={at}
                        size={1.9}
                        intensity={4.4}
                        lightFlicker={0}
                        tint={lampHaloTint}
                        readStrength={readShare}
                    />
                ))}
            </group>
            <StaticGlows
                points={hutLanterns}
                color={hutLanternColor}
                intensity={3}
                size={0.3}
                minPixels={3}
            />
            {activeLamps.map(
                ({ at, lit }, fort) =>
                    lit && (
                        <group key={at.join(",")} position={at}>
                            {litForts.includes(fort) && (
                                <LampLight
                                    color={lampColor}
                                    intensity={lampIntensity}
                                    distance={lampReach}
                                    decay={1}
                                    priority={1}
                                    cue
                                />
                            )}
                            {/*  The lamp's flame, a cold bead near at hand; its
                         sprite keeps it a point from far once the bead is
                         under a few pixels. */}
                            <mesh material={lampFlame}>
                                <sphereGeometry args={[lampBead, 12, 8]} />
                            </mesh>
                        </group>
                    ),
            )}
            {hutLanterns.map((at, fort) => (
                <group
                    key={at.join(",")}
                    name="watch-hut-lantern"
                    position={at}
                >
                    {/*  One small warm light, no shadow, over the
                         chest, a cue, so it lights the chest at every
                         level; the glass and its sprite keep the point
                         from the gate. */}
                    {litForts.includes(fort) && (
                        <LampLight
                            color={hutLanternColor}
                            intensity={3.2}
                            distance={6}
                            decay={1.5}
                            flicker={0.12}
                            cue
                        />
                    )}
                    <DrawWithin reach={beadReach}>
                        <mesh material={hutLanternGlass}>
                            <cylinderGeometry args={[0.07, 0.07, 0.16, 8]} />
                        </mesh>
                    </DrawWithin>
                </group>
            ))}
            {embers.map((at, fort) => (
                <group key={at.join(",")} position={at}>
                    {litForts.includes(fort) && (
                        <LampLight
                            color={emberColor}
                            intensity={1.6}
                            distance={4.5}
                            decay={1.5}
                            flicker={0.35}
                        />
                    )}
                    {litForts.includes(fort) && (
                        <PaintedFlame
                            position={[0, 0, 0]}
                            height={0.45}
                            intensity={3}
                            flicker={0.12}
                        />
                    )}
                    <DrawWithin reach={beadReach}>
                        <mesh material={emberGlow} scale={[1, 0.35, 1]}>
                            <sphereGeometry args={[0.22, 10, 6]} />
                        </mesh>
                    </DrawWithin>
                </group>
            ))}
            {hollows.map(({ site, at, crown }, index) => (
                <HeartGlow
                    key={site.id}
                    at={at}
                    crown={crown}
                    isLit={!down.has(site.id)}
                    hasLight={litForts.includes(lamps.length + index)}
                />
            ))}
        </>
    );
}

/** Forts show their strongbox while its reward entity is out of view. */
function FortStrongboxes({
    sites,
    readHeight,
}: {
    sites: readonly GuardianSite[];
    readHeight: (x: number, z: number) => number;
}) {
    const chests = useQuery(LandmarkChestTrait);
    const instances = useMemo(() => {
        const offered = new Set(
            chests.map((chest) => chest.get(LandmarkChestTrait)?.site),
        );
        return sites.flatMap((site): InstancePlacement[] => {
            if (offered.has(site.id)) return [];
            const { x, z } = placeInYard(site, site.chest);
            return [
                {
                    position: [x, readHeight(x, z), z],
                    yawRadians: readChestYaw(site),
                },
            ];
        });
    }, [sites, chests, readHeight]);
    return (
        <InstancedModel
            model="home-chest"
            instances={instances}
            cullDistance={readYardReach("home-chest")}
            collider={false}
            cue
        />
    );
}

export function LandmarkYards() {
    const groundSurface = useTrait(
        useQueryFirst(GroundTrait),
        GroundTrait,
    )?.surface;
    const surface = groundSurface && requireHeightfieldSurface(groundSurface);
    const allSites = useLandmarkSites();
    const sites = useMemo(() => allSites.filter(isGuardianSite), [allSites]);
    const yards = useMemo(() => {
        if (!surface) return null;
        const readHeight = (x: number, z: number) =>
            surface.readHeightAt({ x, z });
        //  The camps, the workings, the forts and the posts on this map's
        //  ground alone: the valley's rows stand off a smaller map, such as
        //  the forest edge's, where a post's light would pass the world's
        //  limit.
        const half = surface.size / 2;
        const isOnMap = (site: { middle: { x: number; z: number } }) =>
            isSiteOnMap(site, half);
        const camps = listCampYards(allSites).filter(isOnMap);
        const laid = layCamps(camps, readHeight);
        const workings = listSitesOfKind(
            allSites,
            SiteKind.SulfurWorking,
        ).filter(isOnMap);
        const laidWorkings = layWorkings(workings, readHeight);
        const forts = sites.filter(isOnMap);
        //  The watch forts stand the watchpost's kit; the Heart its stump
        //  on open ground.
        const watchForts = forts.filter(
            (site): site is WatchFortSite => site.kind === SiteKind.WatchFort,
        );
        const hearts = forts.filter(
            (site): site is HeartSite => site.kind === SiteKind.Heart,
        );
        const watchposts = layYards(watchForts, readHeight);
        const caches = listSitesOfKind(allSites, SiteKind.PvpCache)
            .filter(isOnMap)
            .map((site) => ({
                id: site.id,
                yard: layCacheYard(site, readHeight),
            }));
        return {
            ...watchposts,
            readHeight,
            forts,
            watchForts,
            hearts,
            hollows: hearts.map((site) => {
                const { glow, crown } = layHeartStump(site, readHeight);
                return { site, at: glow, crown };
            }),
            camps,
            laid,
            workings,
            caches,
            laidWorkings,
            mounts: listYardMounts({
                camps: laid,
                watchposts,
                workings: laidWorkings,
                caches: caches.flatMap(({ yard }) => yard.props),
            }),
            posts: listSitesOfKind(allSites, SiteKind.RoadPost).filter(isOnMap),
        };
    }, [surface, sites, allSites]);
    if (!yards) return null;
    return (
        <>
            {/*  None mounted on a map that holds none, so a smaller map draws
                 nothing of them. */}
            {yards.camps.length > 0 && (
                <BurntCampYards
                    sites={yards.camps}
                    readHeight={yards.readHeight}
                    camps={yards.laid}
                />
            )}
            {yards.workings.length > 0 && (
                <>
                    <FittedYardColliders
                        solids={yards.laidWorkings.solids}
                        canvases={yards.laidWorkings.canvases}
                    />
                    <WorkingGround
                        sites={yards.workings}
                        readHeight={yards.readHeight}
                    />
                </>
            )}
            {yards.posts.length > 0 && (
                <RoadPostYards
                    sites={yards.posts}
                    readHeight={yards.readHeight}
                />
            )}
            <InstancedModel
                model="watchpost"
                instances={yards.towers}
                collider={towerCollider}
                cullDistance={readYardReach("watchpost")}
                levels={readYardLevels("watchpost")}
            />
            <LandmarkGround sites={yards.forts} readHeight={yards.readHeight} />
            {yards.hearts.length > 0 && (
                <HeartYards
                    sites={yards.hearts}
                    readHeight={yards.readHeight}
                />
            )}
            <InstancedModel
                model="watchpost-gate"
                instances={yards.gates}
                cullDistance={readYardReach("watchpost-gate")}
            />
            <InstancedModel
                model="stump-cut"
                instances={yards.stumps}
                cullDistance={readYardReach("stump-cut")}
                conceals
            />
            {/*  The camps' and the watchposts' props, one batch a file, each
                 drawn to its reach. The palisade stands solid by its own
                 collider; the hut, cart and lean-to use
                 their own fitted solids. */}
            {yards.mounts.map(({ model, instances, isSolid }) => (
                <InstancedModel
                    key={model}
                    model={model}
                    instances={instances}
                    cullDistance={readYardReach(model)}
                    levels={readYardLevels(model)}
                    {...(model === "watchpost-fire"
                        ? { cue: true }
                        : { conceals: true })}
                    {...(!isSolid && { collider: false })}
                />
            ))}
            {yards.walls.map((wall) => (
                <Entity
                    key={wall.position.join(",")}
                    position={wall.position}
                    rotation={wall.rotation}
                    collider={{
                        shape: box({ size: wall.size }),
                        surface: SurfaceType.Wood,
                    }}
                    view={false}
                />
            ))}
            <Views>
                <FortStrongboxes
                    sites={yards.forts}
                    readHeight={yards.readHeight}
                />
                {yards.caches.map(({ id, yard }) => (
                    <CacheYardCues key={id} yard={yard} />
                ))}
                <FortLights
                    sites={yards.watchForts}
                    lamps={yards.lamps}
                    hutLanterns={yards.hutLanterns}
                    embers={yards.embers}
                    hollows={yards.hollows}
                />
            </Views>
        </>
    );
}
