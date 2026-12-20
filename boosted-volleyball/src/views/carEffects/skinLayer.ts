import { useThree } from "@react-three/fiber";
import { cosine, sine } from "@spawnite/engine/core";
import { useEffect, useMemo } from "react";
import {
    AdditiveBlending,
    Color,
    MathUtils,
    Matrix4,
    NormalBlending,
    Vector3,
    type Camera,
} from "three";
import { readTrailFade } from "./boostTrail";
import { apexGt, CarSkin, readHeatGain } from "./carSkins";
import { createSceneLayers } from "./sceneLayers";
import { atlasTiles } from "./skinAtlas";
import {
    createEffectMaterial,
    EffectBatch,
    writeRibbon,
    writeStreak,
    type RibbonPoint,
} from "../effects/effectBatch";

//  A sold skin's own effects, in two meshes every car in a scene shares,
//  one draw each for them all: the water painted over what lies under it,
//  and the light added to it. Both read one atlas (`skinAtlas.ts`).
//
//  The signature sits where the buyer's chase camera looks: beside and
//  just behind the rear wheels and on the car's tail, below its roof.
//  Night Tide throws a curl of water off each rear wheel, darkens the sand
//  wet under it, lights the sand under its sills and mists its jet.
//  Predator's exhaust tips glow hot, a lime pool lights the sand by each rear
//  tyre, and its ignition throws sparks sideways. What stays in the world,
//  for the other players, is laid along the car's path: Night Tide's wet
//  sand and foam edges, Predator's two thin trails, each tapered to
//  nothing at both ends.

/** Gravity on thrown water and sparks, m/s². */
const gravity = 9.8;
/** The most seconds one frame moves a skin's trails, so a page that
 *  stalls lays no long straight piece. */
const mostStep = 0.1;
/** The points a laid path holds at most. */
const mostPoints = 72;
/** The most points one frame lays between a path's last point and its
 *  head. */
const mostFill = 8;

/** Night Tide's water in the world and on the car. */
export const tideWater = {
    /** How fast the water rises as the boost lights, and falls as it
     *  ends, seconds. */
    riseSeconds: 0.15,
    fallSeconds: 0.22,
    /** Height of the wheels' low points over the sand at rest, and the
     *  height over it at which the water on the sand is gone, metres. */
    wheelRest: 0.08,
    groundReach: 0.5,
    /** The strips under the doors, measured from each rear tyre's outer
     *  edge. Half extents include the soft spill past the strip, metres. */
    sill: {
        ahead: 0.41,
        inset: 0.16,
        along: 0.46,
        across: 0.29,
        light: new Color(0, 0.55, 0.42),
    },
    /** The least shown share that lays the wet sand and its foam. */
    layFrom: 0.35,
    /** The spray off each rear wheel: each sheet's throw out, up and back,
     *  m/s, in the car's frame, its share of the sweep, its width,
     *  and how far its throw wanders
     *  from moment to moment, so the two wheels never mirror. */
    sheets: [
        { out: 1.2, up: 2.3, back: 1.2, sweep: 1, width: 0.34, wander: 0.35 },
        {
            out: 1.65,
            up: 1.7,
            back: 1.8,
            sweep: 0.57,
            width: 0.22,
            wander: 0.5,
        },
        {
            out: 2.15,
            up: 3.05,
            back: 0.45,
            sweep: 0.14,
            width: 0.23,
            wander: 0.4,
        },
    ],
    sheetPoints: 14,
    /** How much of the car's speed sweeps the thrown water back, and the
     *  most it adds, m/s: water leaves the wheel and the car drives on. */
    sweep: 0.45,
    mostSweep: 6,
    /** Droplets each wheel throws, their seconds and stretch. */
    drops: 24,
    dropSeconds: { least: 0.3, most: 0.6 },
    dropStretch: 0.032,
    dropWidth: 0.034,
    /** The wet sand: how far past the outer tyres it reaches each side at
     *  its head and at its tail, metres, its life, and how far ahead of
     *  the rear axle its head lies, under the car. */
    wet: { beside: 0.22, spread: 0.45, lifeSeconds: 0.9, ahead: 0.35 },
    /** The foam along the wet sand's edges: its width at most, life and
     *  how far out past the tyre. */
    edge: { width: 0.4, lifeSeconds: 0.7, out: 0.18 },
    /** Metres one repeat of the wet sand's breakup spans, and of the
     *  foam's. */
    wetTile: 3.4,
    edgeTile: 1.7,
    /** Mist off the jet: how many on the sand and how many more in the
     *  air, where the jet carries Night Tide alone, their seconds there
     *  and in the air. In the air every third is a drop that falls away
     *  and the rest are soft puffs that swell, up to `puffWidth` metres. */
    mist: 9,
    airMist: 30,
    mistSeconds: 0.4,
    airMistSeconds: 0.6,
    puffWidth: 0.43,
    /** Inks, linear: the deep sea green the water's body shows, its
     *  white foam, the wet sand, its sheen and the mist. */
    inks: {
        sea: new Color(0.02, 0.26, 0.27),
        foam: new Color(0.9, 0.97, 0.98),
        drop: new Color(0.86, 0.97, 1),
        wet: new Color(0.12, 0.06, 0.04),
        lacquer: new Color(0.008, 0.08, 0.12),
        mist: new Color(0.48, 0.89, 0.94),
    },
};

/** Predator's tips, pools and sparks dim where bloom spreads their
 *  light. Its thin trails keep their full light. */
export const skinBloomedGlow = 0.7;

/** Predator's heat on the car and the sand. */
export const apexHeat = {
    /** How fast the tips heat as the boost lights and cool after,
     *  seconds. */
    heatSeconds: 0.1,
    coolSeconds: 0.8,
    /** The glowing core inside the lip, in the exit's frame, metres. */
    tip: { radius: 0.0265, front: 0.003, sides: 12 },
    /** The pool on the sand beside each rear tyre: its half length and
     *  half width, metres, how far out past the tyre and back, its glow
     *  and the exit's height at which it is gone. */
    pool: { along: 0.48, across: 0.21, back: 0.31, glow: 1.8, reach: 1.2 },
    /** The ignition's sparks off each exit, their seconds and stretch,
     *  and the few that keep coming while the boost burns. */
    sparks: 10,
    sparkSeconds: { least: 0.18, most: 0.34 },
    sparkStretch: 0.027,
    sparkWidth: 0.02,
    sparkLight: 1.6,
    ignitionSeconds: 0.08,
    /** Embers through the whole boost: how many each exit, their seconds
     *  and glow. */
    embers: 9,
    emberSeconds: 0.5,
    emberGlow: 0.9,
    /** A lime spark even at ignition. */
    hot: apexGt.spark,
};

/** What one frame of a car's skin effects is stepped from. */
export interface SkinFrame {
    /** The match rig may hide this group between update and draw. */
    body?: { readonly visible: boolean };
    /** In a close rear view, let sparks emerge behind the nozzle and
     * leave out the ones that would streak across the near tire. */
    sparkClearance?: number;
    /** In the studio the spray falls on lacquer instead of sand. */
    isOnStudioFloor?: boolean;
    skin: CarSkin;
    /** Seconds of play, and since the frame before: 0 where the world
     *  held or the page drew again within one tick. */
    seconds: number;
    playSeconds: number;
    /** Each rear tyre's outer edge, low on it, in the world, left then
     *  right. */
    wheels: readonly [Readonly<Vector3>, Readonly<Vector3>];
    /** The car's own right, up and backward ways in the world. */
    right: Readonly<Vector3>;
    up: Readonly<Vector3>;
    back: Readonly<Vector3>;
    /** The car's speed, m/s, which sweeps its thrown water back. */
    speed: number;
    /** Light on tips, pools and sparks, 1 at Low. Trails ignore it. */
    glow: number;
    /** Suppress Predator's idle pulse. False on cars without lime trim. */
    reducedMotion: boolean;
    /** At showroom distance keep the eyes and fangs lit through the trough. */
    isShowroom?: boolean;
    /** The lime trim on this copy of Predator. */
    heatGain?: { value: number };
    /** How hard the boost pushes, 0 to 1, and seconds since it lit, or
     *  -1 while it does not burn. */
    boost: number;
    litSeconds: number;
    /** Night Tide's jet: where it leaves, its way and length, metres. */
    stream?: { at: Readonly<Vector3>; way: Readonly<Vector3>; length: number };
    /** Predator's exits, left then right, each with where its flame's
     *  trail is laid, or null where it does not burn. */
    exits?: readonly {
        node: { matrixWorld: Matrix4 };
        flameEnd: Readonly<Vector3> | null;
    }[];
}

/** A path laid in the world: its points, the newest first, their ages,
 *  and where a newer run starts. */
interface LaidPath {
    places: Vector3[];
    ages: Float32Array;
    breaks: Uint8Array;
    count: number;
    /** Ordinal of the head, so a sample stays put as the array shifts. */
    laid: number;
    wasLaid: boolean;
}

function createPath(): LaidPath {
    return {
        places: Array.from({ length: mostPoints }, () => new Vector3()),
        ages: new Float32Array(mostPoints),
        breaks: new Uint8Array(mostPoints),
        count: 0,
        laid: 0,
        wasLaid: false,
    };
}

function layHead(path: LaidPath, place: Readonly<Vector3>) {
    path.laid++;
    path.count = Math.min(path.count + 1, mostPoints);
    for (let index = path.count - 1; index > 0; index--) {
        path.places[index]?.copy(path.places[index - 1] ?? place);
        path.ages[index] = path.ages[index - 1] ?? 0;
        path.breaks[index] = path.breaks[index - 1] ?? 0;
    }
    path.places[0]?.copy(place);
    path.ages[0] = 0;
    path.breaks[0] = 0;
}

/** Whether a ribbon joins point `index` to the older one behind it. */
function isJoined(path: LaidPath, index: number) {
    return index + 1 < path.count && path.breaks[index] !== 1;
}

const fillFrom = new Vector3();

/** Moves `path` on by `seconds`, its expired points dropped, and while
 *  `isLaid` its head on `at`, a new point every `spacing` metres, the
 *  points a long frame passed over laid too. */
export function stepPath(
    path: LaidPath,
    at: Readonly<Vector3>,
    {
        isLaid,
        seconds,
        lifeSeconds,
        spacing,
    }: {
        isLaid: boolean;
        seconds: number;
        lifeSeconds: number;
        spacing: number;
    },
) {
    for (let index = 0; index < path.count; index++)
        path.ages[index] = (path.ages[index] ?? 0) + seconds;
    while (path.count > 0 && (path.ages[path.count - 1] ?? 0) >= lifeSeconds)
        path.count--;
    const isNew = isLaid && !path.wasLaid;
    path.wasLaid = isLaid;
    if (!isLaid) return;
    if (isNew || !isJoined(path, 0)) {
        layHead(path, at);
        if (path.count > 1) path.breaks[0] = 1;
        layHead(path, at);
        return;
    }
    path.places[0]?.copy(at);
    path.ages[0] = 0;
    const second = path.places[1];
    if (!second) return;
    const gap = second.distanceTo(at);
    if (gap < spacing) return;
    const pieces = Math.min(Math.round(gap / spacing), mostFill);
    fillFrom.copy(second);
    const fromAge = path.ages[1] ?? 0;
    for (let piece = 1; piece < pieces; piece++) {
        const share = piece / pieces;
        path.places[0]?.lerpVectors(fillFrom, at, share);
        path.ages[0] = fromAge * (1 - share);
        layHead(path, at);
    }
    layHead(path, at);
}

/** One car's skin effects between frames, and what its last frame
 *  drew. */
interface SkinCar {
    frame: SkinFrame | null;
    /** The car's own copy of its last frame, which a later car's frame
     *  never overwrites. */
    kept: KeptFrame;
    /** How far Night Tide's water has risen, 0 to 1. */
    water: number;
    /** How hot Predator's tips are, 0 to 1. */
    heat: number;
    wet: LaidPath;
    edges: [LaidPath, LaidPath];
    trails: [LaidPath, LaidPath];
}

/** A car's own copy of a frame's places and ways. */
interface KeptFrame {
    wheels: [Vector3, Vector3];
    right: Vector3;
    up: Vector3;
    back: Vector3;
    streamAt: Vector3;
    streamWay: Vector3;
    exits: [KeptExit, KeptExit];
}

interface KeptExit {
    node: { matrixWorld: Matrix4 };
    flameEnd: Vector3;
}

function createKeptFrame(): KeptFrame {
    const exit = () => ({
        node: { matrixWorld: new Matrix4() },
        flameEnd: new Vector3(),
    });
    return {
        wheels: [new Vector3(), new Vector3()],
        right: new Vector3(),
        up: new Vector3(),
        back: new Vector3(),
        streamAt: new Vector3(),
        streamWay: new Vector3(),
        exits: [exit(), exit()],
    };
}

/** `frame` with its places and ways copied into `kept`, so it stays
 *  this car's when the caller writes the next car's into the same
 *  vectors. */
function keepFrame(kept: KeptFrame, frame: SkinFrame): SkinFrame {
    kept.wheels[0].copy(frame.wheels[0]);
    kept.wheels[1].copy(frame.wheels[1]);
    kept.right.copy(frame.right);
    kept.up.copy(frame.up);
    kept.back.copy(frame.back);
    const stream = frame.stream && {
        at: kept.streamAt.copy(frame.stream.at),
        way: kept.streamWay.copy(frame.stream.way),
        length: frame.stream.length,
    };
    const exits = frame.exits?.slice(0, 2).map((exit, index) => {
        const own = kept.exits[index === 0 ? 0 : 1];
        own.node.matrixWorld.copy(exit.node.matrixWorld);
        return {
            node: own.node,
            flameEnd: exit.flameEnd ? own.flameEnd.copy(exit.flameEnd) : null,
        };
    });
    return {
        ...frame,
        wheels: kept.wheels,
        right: kept.right,
        up: kept.up,
        back: kept.back,
        stream,
        exits,
    };
}

function createSkinCar(): SkinCar {
    return {
        frame: null,
        kept: createKeptFrame(),
        water: 0,
        heat: 0,
        wet: createPath(),
        edges: [createPath(), createPath()],
        trails: [createPath(), createPath()],
    };
}

/** Moves `amount` toward 1 over `rise` seconds while `isOn`, else toward
 *  0 over `fall`. */
export function stepAmount(
    amount: number,
    isOn: boolean,
    seconds: number,
    { rise, fall }: { rise: number; fall: number },
) {
    return isOn
        ? Math.min(amount + seconds / rise, 1)
        : Math.max(amount - seconds / fall, 0);
}

/** How near the sand the rear wheels run, 1 on it and 0 at the water's
 *  reach above it. */
export function readGround(wheels: SkinFrame["wheels"]) {
    const [left, right] = wheels;
    return readWheelContact(Math.min(left.y, right.y));
}

function readWheelContact(y: number) {
    const height = y - tideWater.wheelRest;
    return MathUtils.clamp(
        1 - Math.max(height, 0) / tideWater.groundReach,
        0,
        1,
    );
}

/** A steady number from 0 to 1 for a whole `index` and `salt`. */
export function readHash(index: number, salt: number) {
    const turned = sine(index * 12.9898 + salt * 78.233) * 43_758.545_3;
    return turned - Math.floor(turned);
}

/** A slow patchy number from -1 to 1 over the sand at `at`, from two
 *  waves that never line up, so a laid pattern shows no repeat. */
export function readPatch(at: Readonly<Vector3>) {
    return sine(at.x * 0.9 + at.z * 1.3) * sine(at.x * 2.3 - at.z * 1.7 + 0.6);
}

/** Where a thrown drop stands `age` seconds after leaving `root` at
 *  `out`, `up` and `back` m/s along the car's ways, written into `out`;
 *  its velocity into `velocity`. */
export function writeThrown(
    place: Vector3,
    velocity: Vector3,
    frame: Pick<SkinFrame, "right" | "up" | "back">,
    {
        root,
        side,
        out,
        up,
        back,
        age,
    }: {
        root: Readonly<Vector3>;
        side: number;
        out: number;
        up: number;
        back: number;
        age: number;
    },
) {
    const rise = up * age - 0.5 * gravity * age * age;
    place
        .copy(root)
        .addScaledVector(frame.right, side * out * age)
        .addScaledVector(frame.up, rise)
        .addScaledVector(frame.back, back * age);
    velocity
        .set(0, 0, 0)
        .addScaledVector(frame.right, side * out)
        .addScaledVector(frame.up, up - gravity * age)
        .addScaledVector(frame.back, back);
    return rise;
}

//  Scratch, written in place.
const place = new Vector3();
const velocity = new Vector3();
const tail = new Vector3();
const across = new Vector3();
const flat = new Vector3();
const ink = new Color();
const root = new Vector3();
const middle = new Vector3();
const local = new Vector3();
const radial = new Vector3();
const binormal = new Vector3();

/** The points of `path`'s runs, newest first, through `look`, each run
 *  written as its own ribbon by `write`. */
function forEachRun(
    path: LaidPath,
    lifeSeconds: number,
    isLow: boolean,
    look: (
        share: number,
        at: Readonly<Vector3>,
        fromHead: number,
    ) => RibbonPoint,
    write: (points: RibbonPoint[]) => void,
) {
    if (path.count < 2) return;
    let run: RibbonPoint[] = [];
    let fromHead = 0;
    let tailStart = 0;
    for (let index = 0; index < path.count; index++) {
        const at = path.places[index];
        if (!at) continue;
        const previous = fromHead;
        if (index > 0 && path.breaks[index - 1] === 1) {
            write(taperTail(run));
            run = [];
            fromHead = 0;
        } else if (index > 0)
            fromHead += at.distanceTo(path.places[index - 1] ?? at);
        // Lay every fourth sample at Low, fixed to the sand as the head
        // moves. Keep the points through both tapers, including the first
        // one at full width. A newly laid head can have two identical points.
        if (isLow) {
            if (!run.length) tailStart = readTailStart(path, index);
            else if (
                previous >= longestHead &&
                index < tailStart &&
                (path.laid - index) % 4 !== 0
            )
                continue;
        }
        const share = Math.min((path.ages[index] ?? 0) / lifeSeconds, 1);
        run.push(look(share, at, fromHead));
    }
    write(taperTail(run));
}

const headMetres = { wet: 0.45, foam: 0.3, trail: 0.09 };
const longestHead = Math.max(...Object.values(headMetres));

/** The metres over which a run's oldest end thins and fades to nothing,
 *  so a run lit a moment ago ends in a point rather than a square. */
const tailMetres = 0.6;

/** First point needed to draw the taper at the older end of a run. */
function readTailStart(path: LaidPath, start: number) {
    const broken = path.breaks.indexOf(1, start);
    let index = broken < 0 ? path.count - 1 : Math.min(broken, path.count - 1);
    let distance = 0;
    while (index > start && distance < tailMetres) {
        const at = path.places[index];
        const next = path.places[--index];
        if (at && next) distance += at.distanceTo(next);
    }
    return index;
}

/** Thins and fades `run`'s oldest `tailMetres` to nothing. */
function taperTail(run: RibbonPoint[]) {
    let fromTail = 0;
    for (let index = run.length - 1; index >= 0; index--) {
        const point = run[index];
        if (!point) continue;
        const younger = run[index + 1];
        if (younger) fromTail += point.at.distanceTo(younger.at);
        if (fromTail >= tailMetres) break;
        const kept = MathUtils.smoothstep(fromTail, 0, tailMetres);
        point.width *= kept;
        point.alpha *= kept;
    }
    return run;
}

/** Every car's skin effects in a scene: the painted mesh and the added
 *  one, and the call that writes them all facing a camera. */
export function createSkinLayer() {
    const cars = new Set<SkinCar>();
    const paint = new EffectBatch(
        "skin water",
        createEffectMaterial("Skin water", NormalBlending),
    );
    const glow = new EffectBatch(
        "skin heat",
        createEffectMaterial("Skin heat", AdditiveBlending),
    );
    //  The added light goes on after the paint, so the ink under a
    //  trail never covers its glow.
    glow.mesh.renderOrder = 2;

    let pendingCamera: Camera | null = null;
    let pendingLow = false;
    const draw = (camera: Camera, isLow = false) => {
        pendingCamera = null;
        paint.begin();
        glow.begin();
        for (const car of cars) {
            const { frame } = car;
            if (!frame) continue;
            if (frame.skin === CarSkin.NightTide) {
                drawTide(paint, camera, car, frame, isLow);
                if (!isLow) drawSills(glow, frame);
            }
            if (frame.skin === CarSkin.ApexGt)
                drawApex(glow, paint, camera, car, frame, isLow);
        }
        paint.finish();
        glow.finish();
        return paint.indices + glow.indices;
    };
    // All cars have stepped by the first mesh's draw. Either mesh can
    // draw first, and later passes reuse the same buffers.
    const drawPending = () => {
        if (pendingCamera) draw(pendingCamera, pendingLow);
    };
    paint.mesh.onBeforeRender = drawPending;
    glow.mesh.onBeforeRender = drawPending;

    /** Empties both batches once no car has a skin frame left, so a car
     *  that leaves or goes back to the stock body leaves nothing drawn. */
    const emptyWhenIdle = () => {
        for (const car of cars) if (car.frame) return;
        pendingCamera = null;
        paint.begin();
        glow.begin();
        paint.finish();
        glow.finish();
    };

    return {
        mesh: paint.mesh,
        others: [glow.mesh] as const,
        draw,
        requestDraw(camera: Camera, skin: CarSkin, isLow: boolean) {
            pendingLow = isLow;
            pendingCamera = camera;
            // Three skips a hidden mesh before it calls onBeforeRender.
            paint.mesh.visible = true;
            if (!isLow || skin === CarSkin.ApexGt) glow.mesh.visible = true;
        },
        addCar() {
            const car = createSkinCar();
            cars.add(car);
            return {
                update(frame: SkinFrame) {
                    stepSkinCar(car, frame);
                },
                clear() {
                    clearPaths(car);
                },
                /** Forgets the car's frame, water, heat and paths, as when
                 *  its drawn body changes. */
                reset() {
                    car.frame = null;
                    car.water = 0;
                    car.heat = 0;
                    clearPaths(car);
                    emptyWhenIdle();
                },
                remove() {
                    cars.delete(car);
                    emptyWhenIdle();
                },
            };
        },
    };
}

/** Empties `car`'s laid paths. */
function clearPaths(car: SkinCar) {
    for (const path of [car.wet, ...car.edges, ...car.trails]) {
        path.count = 0;
        path.wasLaid = false;
    }
}

/** The skin layer, as `createSkinLayer` makes it. */
export type SkinLayer = ReturnType<typeof createSkinLayer>;

/** Steps `car`'s state by `frame`: its water, its heat and its laid
 *  paths. */
export function stepSkinCar(car: SkinCar, frame: SkinFrame) {
    car.frame = keepFrame(car.kept, frame);
    const seconds = Math.min(frame.playSeconds, mostStep);
    const isBoosting = frame.boost > 0 && frame.litSeconds >= 0;
    const isTide = frame.skin === CarSkin.NightTide;
    const isApex = frame.skin === CarSkin.ApexGt;
    car.water = stepAmount(car.water, isTide && isBoosting, seconds, {
        rise: tideWater.riseSeconds,
        fall: tideWater.fallSeconds,
    });
    car.heat = stepAmount(car.heat, isApex && isBoosting, seconds, {
        rise: apexHeat.heatSeconds,
        fall: apexHeat.coolSeconds,
    });
    if (isApex && frame.heatGain)
        frame.heatGain.value = readHeatGain(
            frame.seconds,
            car.heat,
            frame.reducedMotion,
            frame.isShowroom,
        );
    const shown = car.water * readGround(frame.wheels);
    const isLaid = isTide && shown > tideWater.layFrom;
    const [left, right] = frame.wheels;
    middle.addVectors(left, right).multiplyScalar(0.5);
    root.copy(middle)
        .addScaledVector(frame.back, -tideWater.wet.ahead)
        .setY(0.006);
    stepPath(car.wet, root, {
        isLaid,
        seconds,
        lifeSeconds: tideWater.wet.lifeSeconds,
        spacing: 0.12,
    });
    for (const [index, wheel] of frame.wheels.entries()) {
        const side = index === 0 ? -1 : 1;
        //  The foam's edge wanders in and out as it is laid.
        const wander = 0.07 * sine(frame.seconds * 23 + index * 2.1);
        root.copy(wheel)
            .addScaledVector(frame.right, side * (tideWater.edge.out + wander))
            .setY(0.01);
        const edge = car.edges[index === 0 ? 0 : 1];
        stepPath(edge, root, {
            isLaid,
            seconds,
            lifeSeconds: tideWater.edge.lifeSeconds,
            spacing: 0.08,
        });
        const exit = frame.exits?.[index];
        const trail = car.trails[index === 0 ? 0 : 1];
        stepPath(trail, exit?.flameEnd ?? root, {
            isLaid: isApex && isBoosting && Boolean(exit?.flameEnd),
            seconds,
            lifeSeconds: apexGt.trail.lifeSeconds,
            spacing: 0.2,
        });
    }
}

/** The wet look of the sand under the car at `share` of its life,
 *  `fromHead` metres back from its newest point. */
function drawTide(
    batch: EffectBatch,
    camera: Camera,
    car: SkinCar,
    frame: SkinFrame,
    isLow: boolean,
) {
    const { inks, wet, edge } = tideWater;
    const shown = car.water * readGround(frame.wheels);
    const track = frame.wheels[0].distanceTo(frame.wheels[1]);
    //  The wet sand, darker than the dry, its sheen moving over it, its
    //  edges worn by the foam's pattern, and its head soft under the car.
    forEachRun(
        car.wet,
        wet.lifeSeconds,
        isLow,
        (share, at, fromHead) => ({
            at,
            width: track + 2 * (wet.beside + (wet.spread - wet.beside) * share),
            color: frame.isOnStudioFloor ? inks.lacquer : inks.wet,
            alpha:
                0.8 *
                readTrailFade(camera.position.distanceToSquared(at)) *
                (1 - share) *
                Math.sqrt(1 - share) *
                MathUtils.smoothstep(fromHead, 0, headMetres.wet),
            u: 0,
            wear: 0.05 + 0.6 * share + 0.25 * readPatch(at),
            glint: [1 - share, frame.seconds * 0.21, frame.seconds * 0.13],
        }),
        (points) =>
            writeRibbon(batch, null, points, {
                tile: atlasTiles.foam,
                patternTile: tideWater.wetTile,
                columns: [
                    { at: -1, cover: 0, wear: 0.4 },
                    { at: -0.7, cover: 1, wear: 0.25 },
                    { at: 0.7, cover: 1, wear: 0.25 },
                    { at: 1, cover: 0, wear: 0.4 },
                ],
            }),
    );
    //  White foam along both edges, widening then thinning to nothing.
    for (const path of car.edges)
        forEachRun(
            path,
            edge.lifeSeconds,
            isLow,
            (share, at, fromHead) => ({
                at,
                width:
                    edge.width *
                    (0.35 + 0.65 * Math.min(share * 2.5, 1)) *
                    (1 - share * share * share) *
                    (0.6 + 0.4 * sine(at.x * 3.7 + at.z * 2.9)),
                color: inks.foam,
                alpha:
                    0.95 *
                    readTrailFade(camera.position.distanceToSquared(at)) *
                    (1 - share) *
                    MathUtils.smoothstep(fromHead, 0, headMetres.foam),
                u: 0,
                wear: 0.45 + 0.4 * share + 0.2 * readPatch(at),
            }),
            (points) =>
                writeRibbon(batch, null, points, {
                    tile: atlasTiles.foam,
                    patternTile: tideWater.edgeTile,
                    columns: [
                        { at: -1, cover: 0.2, wear: 0.3 },
                        { at: 0, cover: 1, wear: 0 },
                        { at: 1, cover: 0.2, wear: 0.3 },
                    ],
                }),
        );
    if (frame.body?.visible === false) return;
    if (shown > 0) drawCurls(batch, camera, frame, shown, isLow);
    if (frame.stream && frame.boost > 0) drawMist(batch, camera, frame, isLow);
}

/** The curl of water off each rear wheel: sheets of broken water
 *  thrown out and up, white over a sea green body, and the droplets
 *  thrown with them. */
function drawCurls(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    shown: number,
    isLow: boolean,
) {
    const { sheets, inks } = tideWater;
    const reach = 0.55 + 0.45 * shown;
    const sweep = Math.min(frame.speed * tideWater.sweep, tideWater.mostSweep);
    for (const [index, wheel] of frame.wheels.entries()) {
        const side = index === 0 ? -1 : 1;
        root.copy(wheel)
            .addScaledVector(frame.back, 0.06)
            .addScaledVector(frame.up, -0.04);
        for (const [sheetIndex, sheet] of sheets.entries()) {
            // The inner sheet sets the length and the outer one the height.
            if (isLow && sheetIndex === 1) continue;
            const sheetPoints = isLow
                ? sheetIndex === 2
                    ? 8
                    : 5
                : tideWater.sheetPoints;
            //  Each wheel's throw wanders on its own clock.
            const salt = index * 3.1 + sheetIndex * 1.7;
            const wander =
                sheet.wander * sine(frame.seconds * (5.3 + sheetIndex) + salt);
            const up = sheet.up * reach * (1 + 0.3 * wander);
            const landing = (2 * up) / gravity;
            const points: RibbonPoint[] = [];
            for (let step = 0; step <= sheetPoints; step++) {
                const share = step / sheetPoints;
                const age = share * landing * 0.97;
                writeThrown(place, velocity, frame, {
                    root,
                    side,
                    out: sheet.out * reach * (1 - 0.25 * wander),
                    up,
                    // The outer splash stays beside the fender even
                    // when the two lower sheets stream out behind it.
                    back: sheet.back + sweep * sheet.sweep,
                    age,
                });
                //  Its edge breaks up along it and over time.
                const broken =
                    0.6 +
                    0.4 *
                        sine(share * 17 + frame.seconds * 9 + salt) *
                        sine(share * 7.3 - frame.seconds * 5.1 + salt);
                ink.copy(inks.sea).lerp(
                    inks.foam,
                    MathUtils.smoothstep(share, 0.07, 0.48),
                );
                points.push({
                    at: place.clone(),
                    width:
                        sheet.width *
                        (0.32 + 0.68 * Math.sqrt(share)) *
                        (0.45 + 0.85 * broken),
                    color: ink.clone(),
                    alpha:
                        0.9 *
                        shown *
                        broken *
                        MathUtils.smoothstep(share, 0, 0.1) *
                        (1 - MathUtils.smoothstep(share, 0.62, 1)),
                    u:
                        share * 1.4 -
                        frame.seconds * 2.4 +
                        sheetIndex * 0.37 +
                        index * 0.21,
                    wear: 0.34 + 0.6 * share + 0.28 * (1 - broken),
                    glint: [
                        0.9 * (1 - share),
                        frame.seconds * 0.9,
                        0.3 * sheetIndex,
                    ],
                });
            }
            writeRibbon(batch, camera, points, {
                tile: atlasTiles.foam,
                patternTile: 0,
                vScale: 0.55,
                columns: [
                    { at: -1, cover: 0.1, wear: 0.35 },
                    { at: 0, cover: 1, wear: 0 },
                    { at: 1, cover: 0.1, wear: 0.35 },
                ],
            });
        }
        drawDrops(batch, camera, frame, {
            isLow,
            side,
            salt: index,
            reach,
            shown,
            sweep,
        });
    }
}

// Only reach, drift and age change in flight. Every wheel reuses
// the same throw on each droplet's next cycle.
const wheelDrops = [0, 1].map((salt) =>
    Array.from({ length: tideWater.drops }, (_, drop) => ({
        life: MathUtils.lerp(
            tideWater.dropSeconds.least,
            tideWater.dropSeconds.most,
            readHash(drop, salt + 1),
        ),
        phase: readHash(drop, salt + 7),
        out: MathUtils.lerp(0.6, 1.7, readHash(drop, salt + 3)),
        up: MathUtils.lerp(1.6, 3.2, readHash(drop, salt + 4)),
        back: MathUtils.lerp(0.15, 0.9, readHash(drop, salt + 5)),
        drift: readHash(drop, salt + 6),
    })),
);

/** A wheel's droplets: each thrown on its own cycle, so the spray never
 *  repeats in step, stretched along its flight. */
function drawDrops(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    {
        isLow,
        side,
        salt,
        reach,
        shown,
        sweep,
    }: {
        isLow: boolean;
        side: number;
        salt: number;
        reach: number;
        shown: number;
        sweep: number;
    },
) {
    const { dropStretch, dropWidth, inks } = tideWater;
    const drops = wheelDrops[salt];
    if (!drops) return;
    for (let drop = 0; drop < drops.length; drop += isLow ? 6 : 1) {
        const cycle = drops[drop];
        if (!cycle) continue;
        const { life, phase } = cycle;
        const age = ((((frame.seconds / life + phase) % 1) + 1) % 1) * life;
        const rise = writeThrown(place, velocity, frame, {
            root,
            side,
            out: reach * cycle.out,
            up: reach * cycle.up,
            back: cycle.back + sweep * cycle.drift,
            age,
        });
        if (rise < -0.02) continue;
        tail.copy(place).addScaledVector(velocity, -dropStretch);
        writeStreak(batch, camera, {
            from: tail,
            to: place,
            width: dropWidth,
            color: inks.drop,
            alpha: shown * (1 - (age / life) * (age / life)),
        });
    }
}

/** Mist off Night Tide's jet: fine water blown out from its stream,
 *  stretched along its drift. */
function drawMist(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    isLow: boolean,
) {
    const { stream } = frame;
    if (!stream) return;
    const { mist, airMist, airMistSeconds, puffWidth, inks } = tideWater;
    const air = 1 - readGround(frame.wheels);
    const count = air > 0 ? mist + airMist : mist;
    across.crossVectors(stream.way, frame.up);
    if (across.lengthSq() < 1e-8) across.copy(frame.right);
    across.normalize();
    binormal.crossVectors(stream.way, across).normalize();
    for (let index = 0; index < count; index += isLow ? 2 : 1) {
        // Changing a cycle's length as the wheels rise would rephase
        // every drop against the entire match clock on each frame.
        const isAirMist = index >= mist;
        const mistSeconds = isAirMist ? airMistSeconds : tideWater.mistSeconds;
        // Spread the puffs over their cycle so a clump never clears
        // at once, leaving the driver with just the jet.
        const phase = isAirMist
            ? (index - mist + readHash(index, 11)) / airMist
            : readHash(index, 11);
        const age =
            ((((frame.seconds / mistSeconds + phase) % 1) + 1) % 1) *
            mistSeconds;
        const turn = Math.PI * 2 * readHash(index, 13);
        radial
            .copy(across)
            .multiplyScalar(cosine(turn))
            .addScaledVector(binormal, sine(turn));
        const isDrop = index % 3 === 0;
        const isPuff = !isDrop && isAirMist;
        const life = 1 - age / mistSeconds;
        //  A puff leaves near the nozzle and billows out round the jet,
        //  so the chase camera sees it beside the car's tail.
        const along =
            stream.length *
            MathUtils.lerp(0.05, isPuff ? 0.2 : 1, readHash(index, 17));
        const drift = isPuff ? 0.42 : 1.6;
        const spread = 0.5 + (isPuff ? 0.8 : 1.4) * air;
        place
            .copy(stream.at)
            .addScaledVector(stream.way, along + drift * age)
            .addScaledVector(radial, 0.03 + spread * age);
        //  In the air its drops fall away behind it, and its puffs hang.
        const fall = gravity * age * air * (isPuff ? 0.25 : 1);
        place.y -= 0.5 * fall * age;
        const width = isPuff
            ? MathUtils.lerp(0.16, puffWidth, age / mistSeconds)
            : MathUtils.lerp(0.045, isDrop ? 0.04 : 0.085, air);
        if (isPuff) {
            // Face the foam toward the camera. A streak along the jet
            // shrinks to a line when the driver looks down its length.
            local.setFromMatrixColumn(camera.matrixWorld, 1);
            tail.copy(place).addScaledVector(local, -width / 2);
            place.addScaledVector(local, width / 2);
        } else {
            velocity
                .copy(stream.way)
                .multiplyScalar(drift)
                .addScaledVector(radial, spread)
                .addScaledVector(frame.up, -fall);
            tail.copy(place).addScaledVector(velocity, -0.06);
        }
        writeStreak(batch, camera, {
            from: tail,
            to: place,
            width,
            color: isDrop ? inks.drop : inks.mist,
            alpha:
                (isPuff ? 0.74 : 0.5 + 0.3 * air) *
                (isAirMist ? air : 1) *
                MathUtils.smoothstep(age, 0, 0.045) *
                frame.boost *
                life,
            tile: isPuff ? atlasTiles.soft : undefined,
        });
    }
}

/** Predator's heat: the tips, the pools beside the rear tyres, the
 *  ignition's sparks and the two trails. */
function drawApex(
    batch: EffectBatch,
    paint: EffectBatch,
    camera: Camera,
    car: SkinCar,
    frame: SkinFrame,
    isLow: boolean,
) {
    const sheath = litSheath.copy(apexGt.sheath).multiplyScalar(frame.glow);
    const heat = car.heat * frame.glow;
    // The rig places the camera after the car steps. Read the body's
    // final visibility here, leaving its pools and laid paths on the sand.
    const exits = frame.body?.visible === false ? [] : (frame.exits ?? []);
    if (heat > 0) {
        for (const [index, exit] of exits.entries()) {
            const matrix = exit.node.matrixWorld;
            drawTip(batch, matrix, sheath, heat, isLow);
            // Spill light from the collar inward along the lower valance.
            // Keep it on the car when the chase view crops the trail.
            root.setFromMatrixPosition(matrix).addScaledVector(
                frame.back,
                0.024,
            );
            tail.copy(root).addScaledVector(
                frame.right,
                index === 0 ? 0.16 : -0.16,
            );
            writeStreak(batch, camera, {
                from: tail,
                to: root,
                width: 0.115,
                tile: atlasTiles.soft,
                color: sheath,
                alpha: heat,
            });
        }
        drawPools(batch, frame, heat);
    }
    for (const [index, exit] of exits.entries())
        drawSparks(batch, camera, frame, {
            isLow,
            exit: exit.node.matrixWorld,
            side: index === 0 ? -1 : 1,
            hot: apexHeat.hot,
            sheath,
            salt: index,
        });
    const { trail } = apexGt;
    for (const path of car.trails)
        forEachRun(
            path,
            trail.lifeSeconds,
            isLow,
            (share, at, fromHead) => {
                const spread = MathUtils.smoothstep(
                    fromHead,
                    trail.spreadFrom,
                    trail.spreadTo,
                );
                const remaining = 1 - share;
                return {
                    at,
                    width:
                        MathUtils.lerp(
                            trail.headWidth,
                            trail.mergedWidth,
                            spread,
                        ) *
                        remaining *
                        MathUtils.smoothstep(fromHead, 0, headMetres.trail),
                    color: apexGt.core,
                    alpha:
                        remaining *
                        remaining *
                        readTrailFade(camera.position.distanceToSquared(at)),
                    u: 0.5,
                    wear: 0,
                };
            },
            (points) => {
                // Paint and light share the same plane. Looking along
                // the jets, a billboard would close the gap between them.
                writeRibbon(paint, null, points, jetBands);
                writeRibbon(
                    batch,
                    null,
                    points,
                    isLow ? softTrail : trailColumns,
                );
            },
        );
}

const litSheath = new Color();

// A narrow hot spine with lime shoulders. The edges fade first,
// keeping the hue over sand without a separate smoke ribbon.
const jetBands = {
    tile: atlasTiles.plain,
    patternTile: 0,
    clearRing: true,
    columns: [
        { at: -1, cover: 0, wear: 0, color: apexGt.trail.ink },
        { at: -0.42, cover: 0.94, wear: 0, color: apexGt.trail.ink },
        { at: 0, cover: 1, wear: 0 },
        { at: 0.42, cover: 0.94, wear: 0, color: apexGt.trail.ink },
        { at: 1, cover: 0, wear: 0, color: apexGt.trail.ink },
    ],
} as const;

// At Low, the atlas fades the edges between two vertices. The middle
// of its soft tile has the same peak as the strip's bright centre.
const softTrail = {
    clearRing: true,
    color: apexGt.sheath,
    alphaScale: 0.54,
    tile: atlasTiles.soft,
    patternTile: 0,
    columns: [
        { at: -1, cover: 1, wear: 0 },
        { at: 1, cover: 1, wear: 0 },
    ],
} as const;

/** A trail's columns across: a bright middle, soft edges. */
const trailColumns = {
    clearRing: true,
    color: apexGt.sheath,
    alphaScale: 0.54,
    tile: atlasTiles.plain,
    patternTile: 0,
    columns: [
        { at: -1, cover: 0, wear: 0 },
        { at: 0, cover: 1, wear: 0 },
        { at: 1, cover: 0, wear: 0 },
    ],
} as const;

const tipRim = Array.from({ length: apexHeat.tip.sides + 1 }, (_, step) => {
    const { radius, sides } = apexHeat.tip;
    const turn = (step / sides) * Math.PI * 2;
    return { x: radius * cosine(turn), y: radius * sine(turn) };
});

const lowRim = tipRim.filter((_, step) => step % 2 === 0);
const tipRings = [
    { radius: 0, glow: 1 },
    { radius: 0.52, glow: 0.72 },
    { radius: 1, glow: 0.22 },
];

/** Fill the bore right at the mouth. Its centre stays pale even when
 *  the open plume points straight at the camera. */
function drawTip(
    batch: EffectBatch,
    matrix: Matrix4,
    sheath: Color,
    heat: number,
    isLow: boolean,
) {
    const rim = isLow ? lowRim : tipRim;
    const sides = rim.length - 1;
    batch.room(
        tipRings.length * (sides + 1),
        (tipRings.length - 1) * sides * 6,
    );
    const first = batch.vertices;
    for (const { radius, glow } of tipRings) {
        ink.copy(sheath)
            .lerp(apexGt.core, glow)
            .multiplyScalar(1.35 * glow * heat);
        for (const { x, y } of rim) {
            local
                .set(x * radius, y * radius, apexHeat.tip.front)
                .applyMatrix4(matrix);
            batch.vertex(local, ink, 1, 0, 0, atlasTiles.plain);
        }
    }
    for (let ring = 0; ring < tipRings.length - 1; ring++)
        for (let step = 0; step < sides; step++) {
            const near = first + ring * (sides + 1) + step;
            const far = near + sides + 1;
            batch.quad(near, near + 1, far, far + 1);
        }
}

interface LightPool {
    at: Vector3;
    color: Color;
    size: Pick<typeof apexHeat.pool, "across" | "along">;
}

const sillPool = {
    at: new Vector3(),
    color: new Color(),
    size: tideWater.sill,
};
const exhaustPool = {
    at: new Vector3(),
    color: new Color(),
    size: apexHeat.pool,
};

/** The sill lamps stay lit with the boost off. Each fades with its
 *  own wheel when the car rolls onto one side. */
function drawSills(batch: EffectBatch, frame: SkinFrame) {
    const { at, color, size: sill } = sillPool;
    if (!writeSandAxes(frame)) return;
    for (const [index, wheel] of frame.wheels.entries()) {
        const contact = readWheelContact(wheel.y);
        if (contact <= 0) continue;
        at.copy(wheel)
            .addScaledVector(flat, -sill.ahead)
            .addScaledVector(across, index === 0 ? sill.inset : -sill.inset)
            .setY(0.02);
        color.copy(sill.light).multiplyScalar(frame.glow * contact);
        writePool(batch, sillPool);
    }
}

/** A lime pool on the sand beside each rear tyre, fading with
 *  the flame and gone as the car leaves the sand. */
function drawPools(batch: EffectBatch, frame: SkinFrame, heat: number) {
    const { at, color, size: pool } = exhaustPool;
    if (!writeSandAxes(frame)) return;
    for (const exit of frame.exits ?? []) {
        at.setFromMatrixPosition(exit.node.matrixWorld);
        const near = 1 - Math.max(at.y - tideWater.wheelRest, 0) / pool.reach;
        if (near <= 0) continue;
        color
            .copy(apexGt.sheath)
            .multiplyScalar(pool.glow * heat * near * near);
        //  On the sand under the jet, a little behind its nozzle.
        at.addScaledVector(flat, pool.back).setY(0.02);
        writePool(batch, exhaustPool);
    }
}

function writeSandAxes(frame: SkinFrame) {
    flat.copy(frame.back).setY(0);
    across.copy(frame.right).setY(0);
    if (flat.lengthSq() < 1e-8 || across.lengthSq() < 1e-8) return false;
    flat.normalize();
    across.normalize();
    return true;
}

/** The atlas fades a single quad to zero at its edges. */
function writePool(batch: EffectBatch, { at, color, size }: LightPool) {
    batch.room(4, 6);
    const first = batch.vertices;
    for (let corner = 0; corner < 4; corner++) {
        const x = corner % 2;
        const y = corner >> 1;
        batch.vertex(
            place
                .copy(at)
                .addScaledVector(across, (2 * x - 1) * size.across)
                .addScaledVector(flat, (2 * y - 1) * size.along),
            color,
            1,
            x * 0.999,
            y * 0.999,
            atlasTiles.soft,
        );
    }
    batch.quad(first, first + 1, first + 2, first + 3);
}

const cameraRight = new Vector3();

/** An exit's sparks: a burst thrown sideways as the boost lights, and a
 *  few embers while it burns, each born lime and cooling to the
 *  sheath. */
function drawSparks(
    batch: EffectBatch,
    camera: Camera,
    frame: SkinFrame,
    {
        isLow,
        exit,
        side,
        hot,
        sheath,
        salt,
    }: {
        isLow: boolean;
        exit: Matrix4;
        side: number;
        hot: Color;
        sheath: Color;
        salt: number;
    },
) {
    if (frame.litSeconds < 0) return;
    root.setFromMatrixPosition(exit);
    if (frame.sparkClearance)
        root.addScaledVector(frame.back, frame.sparkClearance);
    const {
        sparks,
        sparkSeconds,
        ignitionSeconds,
        embers,
        emberSeconds,
        emberGlow,
    } = apexHeat;
    const cooled = sheath.clone().multiplyScalar(1.6);
    const throw_ = (index: number, age: number, life: number, glow: number) => {
        writeThrown(place, velocity, frame, {
            root,
            side,
            out: MathUtils.lerp(2.2, 5, readHash(index, salt + 21)),
            up: MathUtils.lerp(0.4, 2.2, readHash(index, salt + 22)),
            back: MathUtils.lerp(0.3, 2.6, readHash(index, salt + 23)),
            age,
        });
        // The Garage frames the jet to the right of the car.
        if (
            frame.sparkClearance &&
            velocity.dot(
                cameraRight.setFromMatrixColumn(camera.matrixWorld, 0),
            ) < 0
        )
            return;
        const stretch = Math.min(age, apexHeat.sparkStretch);
        tail.copy(place).addScaledVector(velocity, -stretch);
        const share = age / life;
        ink.copy(hot)
            .multiplyScalar(apexHeat.sparkLight * frame.glow)
            .lerp(cooled, Math.sqrt(share));
        writeStreak(batch, camera, {
            from: tail,
            to: place,
            width: apexHeat.sparkWidth,
            color: ink,
            alpha: glow * (1 - share * share),
        });
    };
    if (frame.litSeconds < ignitionSeconds + sparkSeconds.most)
        for (let index = 0; index < sparks; index++) {
            const life = MathUtils.lerp(
                sparkSeconds.least,
                sparkSeconds.most,
                readHash(index, salt + 24),
            );
            const age =
                frame.litSeconds - ignitionSeconds * readHash(index, salt + 25);
            if (age >= 0 && age < life) throw_(index, age, life, 1);
        }
    if (frame.boost <= 0) return;
    for (let index = 0; index < embers; index += isLow ? 2 : 1) {
        const phase = readHash(index, salt + 31);
        const age =
            ((((frame.seconds / emberSeconds + phase) % 1) + 1) % 1) *
            emberSeconds;
        throw_(index + sparks, age, emberSeconds, emberGlow);
    }
}

/** Hidden copies of the layer's meshes for the loading screen to build
 *  their shaders with. */
export function createSkinLayerCopies() {
    const layer = createSkinLayer();
    return [layer.mesh, ...layer.others].map((mesh) => {
        mesh.geometry.setDrawRange(0, Infinity);
        return mesh;
    });
}

/** Each scene's one skin layer. */
const skinLayers = createSceneLayers(createSkinLayer);

/** One car's skin effects in its scene's shared layer, held from the car's
 *  effect setup to its cleanup. */
export function useSkinLayer() {
    const scene = useThree((state) => state.scene);
    const held = useMemo(() => {
        let layer: SkinLayer | null = null;
        let car: ReturnType<SkinLayer["addCar"]> | null = null;
        //  The skin the car last drew, so a change of body starts afresh.
        let lastSkin: CarSkin = CarSkin.Stock;
        return {
            hold() {
                const hold = skinLayers.acquire(scene);
                layer = hold.layer;
                car = layer.addCar();
                return () => {
                    car?.remove();
                    hold.release();
                    car = null;
                    layer = null;
                };
            },
            update(frame: SkinFrame, camera: Camera, isLow: boolean) {
                if (!car || !layer) return;
                if (frame.skin !== lastSkin) car.reset();
                lastSkin = frame.skin;
                car.update(frame);
                layer.requestDraw(camera, frame.skin, isLow);
            },
            /** The car draws the stock body: it forgets its skin's state
             *  once, so nothing of it stays drawn. */
            rest() {
                if (lastSkin === CarSkin.Stock) return;
                lastSkin = CarSkin.Stock;
                car?.reset();
            },
            clear() {
                car?.clear();
            },
        };
    }, [scene]);
    useEffect(() => held.hold(), [held]);
    return held;
}
