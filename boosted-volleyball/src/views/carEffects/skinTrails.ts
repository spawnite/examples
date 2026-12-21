import { sine } from "@spawnite/engine/core";
import { Color, MathUtils, Matrix4, Vector3 } from "three";
import { apexGt, CarSkin, readHeatGain } from "./carSkins";
import type { RibbonPoint } from "../effects/effectBatch";

/** Gravity on thrown water and sparks, m/s². */
export const gravity = 9.8;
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
export interface SkinCar {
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

export function createSkinCar(): SkinCar {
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

export function readWheelContact(y: number) {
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
export const root = new Vector3();
const middle = new Vector3();

/** The points of `path`'s runs, newest first, through `look`, each run
 *  written as its own ribbon by `write`. */
export function forEachRun(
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

export const headMetres = { wet: 0.45, foam: 0.3, trail: 0.09 };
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

/** Empties `car`'s laid paths. */
export function clearPaths(car: SkinCar) {
    for (const path of [car.wet, ...car.edges, ...car.trails]) {
        path.count = 0;
        path.wasLaid = false;
    }
}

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
