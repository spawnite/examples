import {
    findGroupFraming,
    placeGroupFraming,
    type FramingPoint,
    type World,
} from "@spawnite/engine";
import {
    MathUtils,
    Vector3,
    type PerspectiveCamera,
    type Vector3Like,
} from "three";
import { readArenaNumbers, type ArenaNumbers } from "../../arena/dimensions";
import {
    buildArenaSurface,
    makeSurfaceHit,
    measureShell,
} from "../../arena/surface";
import { readCarStance } from "../../car/car";
import { hasDoubleJump } from "../../bots/celebrate";
import { boardLeftShare } from "../../hud/endBoard";
import { EndBeat, readCloseUpSeconds } from "../../rules/celebration";
import {
    MatchPhase,
    readCelebrationSpot,
    type readMatch,
} from "../../rules/match";
import { Side } from "../../rules/sides";
import type { Tuning } from "../../tuning/defaults";
import { readAppliedTuning } from "../../tuning/tuning";
import type { CarEyePlace } from "./carEye";
import { readLineUpPush, readShownEndBeat } from "../effects/endLineUp";

/** Metres behind the center of the two marks before fitting the pair. */
const eyeBack = 3.65;
/** Metres the eye keeps clear of the court's shell, its floor, walls,
 *  corner walls and their curves, so no wall stands between it and the
 *  cars. */
const shellRoom = 0.3;
/** Metres a search for the rest settles to, and the halvings that bring
 *  a framing back inside the shell. */
const searchStep = 0.05;
const clampSearches = 8;
/** Keep the horizon just over the roofs in the close shot. */
const eyeHeight = 0.65;
/** The eye starts level. Only the fit to the marks may tilt it. */
const leastPitch = MathUtils.degToRad(-14);
const mostPitch = MathUtils.degToRad(30);
/** Metres the framing may slide the eye across the court and pull it
 *  back, before the shell brings it in: back along a line that looks up
 *  drops the eye, and the shell's floor stops it. The rest stands no
 *  nearer the cars than `leastBack`. */
const mostShift = 6;
const mostPull = 6;
const leastBack = 2;

/** A wide shot of the winners' moves: how far they rise, the metres it
 *  pulls back and aims above the resting eye, and its least half extents
 *  at unit depth. */
interface WideShot {
    rise: number;
    pull: number;
    aimRise: number;
    minHalfHeight: number;
    minHalfWidth: number;
}

/** The jump rises 0.78 m and the double jump 3.87 m with the shipped
 *  tuning. Measure them again after a jump or gravity change, including
 *  the second lift. The wider view clears the action row and, on a tall
 *  screen, the board if the player skips the jump. */
const jumpShot: WideShot = {
    rise: 0.8,
    pull: 2.4,
    aimRise: 0.4,
    minHalfHeight: 0.4,
    minHalfWidth: 0.95,
};
const doubleJumpShot: WideShot = {
    rise: 3.9,
    pull: 3.6,
    aimRise: 1.8,
    minHalfHeight: 0.695,
    minHalfWidth: 0.96,
};
/** Leave room above the rise for the turning roof below the score. */
const roofRoom = 0.34;
const closeHalfWidth = 0.62;

/** Both views of the same marks, solved once for this match. */
export interface EndShot {
    /** The last pose written by this rig's chase or ball camera. */
    chase: CarEyePlace;
    frame: {
        at: number;
        winner: Side;
        frames: ReturnType<typeof readEndFrames>;
        push: number;
        placement: CarEyePlace;
    } | null;
}

export function createEndShot(): EndShot {
    return {
        chase: { eye: new Vector3(), target: new Vector3() },
        frame: null,
    };
}

/** Where the eye rests for `winner`'s celebration on `court`, the way it
 *  looks, back toward the net, and a test of whether an eye stands
 *  `shellRoom` clear of the court's shell. */
export function readEndRest(winner: Side, court: ArenaNumbers) {
    const sign = winner === Side.Orange ? -1 : 1;
    const surface = buildArenaSurface(court);
    const hit = makeSurfaceHit();
    const heading = { x: -sign, y: 0, z: 0 };
    const isClear = (eye: Vector3Like) =>
        measureShell(surface, eye, hit).clearance >= shellRoom;
    const mark = court.length / 4;
    //  The farthest back from the winners' mark the eye stands clear.
    const back = findFarthest(leastBack, eyeBack, (along) =>
        isClear({ x: sign * (mark + along), y: eyeHeight, z: 0 }),
    );
    const eye = { x: sign * (mark + back), y: eyeHeight, z: 0 };
    return { eye, heading, pitchRadians: 0, isClear };
}

/** The largest value from `least` to `most` that `isClear` passes, to a
 *  search step, given that every value under a passing one passes: `least`
 *  where none does. */
function findFarthest(
    least: number,
    most: number,
    isClear: (value: number) => boolean,
) {
    if (isClear(most)) return most;
    let near = least;
    let far = most;
    while (far - near > searchStep) {
        const middle = (near + far) / 2;
        if (isClear(middle)) near = middle;
        else far = middle;
    }
    return near;
}

/** The framing of `points` from `rest` through `lens`, with the eye kept
 *  inside the court's shell. The framing solves free of the shell, and
 *  where its eye stands outside, it slides back toward the rest until it
 *  is clear: the slide and the pull move the eye in a straight line, the
 *  clear volume is convex and the rest is in it, so the clear part of the
 *  line is one piece. A framing brought in that way may clip a car on a
 *  court too small to hold the shot, and says so. */
//  ponytail: the game clamps the eye because the engine's group framing
//  accepts no bounds. Group framing with eye bounds would replace this clamp.
export function solveEndFraming(
    points: readonly FramingPoint[],
    rest: ReturnType<typeof readEndRest>,
    lens: Pick<PerspectiveCamera, "fov" | "aspect">,
) {
    const free = findGroupFraming(points, {
        eye: rest.eye,
        heading: rest.heading,
        pitchRadians: rest.pitchRadians,
        minPitchRadians: leastPitch,
        maxPitchRadians: mostPitch,
        shift: 0,
        minShift: -mostShift,
        maxShift: mostShift,
        maxPull: mostPull,
        lens,
    });
    const isClearAt = (share: number) =>
        rest.isClear(
            placeGroupFraming(
                {
                    pitchRadians: free.pitchRadians,
                    shift: free.shift * share,
                    pull: free.pull * share,
                },
                rest,
            ).eye,
        );
    if (isClearAt(1)) return free;
    const share = findClearShare(isClearAt);
    return {
        pitchRadians: free.pitchRadians,
        shift: free.shift * share,
        pull: free.pull * share,
        isFramed: false,
    };
}

/** The largest share from 0 to 1 that `isClear` passes, by halvings,
 *  given that 0 passes and every share under a passing one passes. */
function findClearShare(isClear: (share: number) => boolean) {
    let near = 0;
    let far = 1;
    for (let search = 0; search < clampSearches; search++) {
        const middle = (near + far) / 2;
        if (isClear(middle)) near = middle;
        else far = middle;
    }
    return near;
}

/** Fit the grounded pair to the width left of the table. Hold the same
 *  horizontal angle in the middle 16:9 on wide screens and across the
 *  whole window on narrower ones. */
export function readEndFrames(winner: Side, tuning: Readonly<Tuning>) {
    const court = readArenaNumbers(tuning);
    const rest = readEndRest(winner, court);
    const { boxHeight, footprintRadius } = readCarStance(tuning);
    const marks = [0, 1].map((seat) => {
        const { x, z } = readCelebrationSpot(tuning, winner, seat, court);
        return { x, y: boxHeight, z, radius: footprintRadius };
    });
    const close = placeGroupFraming(
        solveEndFraming(marks, rest, {
            fov: MathUtils.radToDeg(2 * Math.atan(closeHalfWidth / (16 / 9))),
            aspect: (16 / 9) * (boardLeftShare - 0.02),
        }),
        rest,
    );
    const shot = hasDoubleJump(readCloseUpSeconds(tuning))
        ? doubleJumpShot
        : jumpShot;
    const pull = findFarthest(0, shot.pull, (distance) =>
        rest.isClear({
            ...rest.eye,
            x: rest.eye.x - rest.heading.x * distance,
        }),
    );
    const depth =
        Math.min(...marks.map((mark) => Math.abs(mark.x - rest.eye.x))) + pull;
    const wide = placeGroupFraming(
        {
            pitchRadians: -Math.atan(shot.aimRise / depth),
            shift: 0,
            pull,
        },
        rest,
    );
    return {
        wide,
        close,
        wideHalfHeight: Math.max(
            shot.minHalfHeight,
            (shot.rise + roofRoom) / depth,
        ),
        wideHalfWidth: shot.minHalfWidth,
    };
}

/** An off-axis lens keeps the pair in three-quarter view to the left
 *  of the board. Camera controls own the zoom on the next frame. */
interface EndLens {
    zoom: number;
    offset: number;
}

function setEndLens(camera: PerspectiveCamera, { zoom, offset }: EndLens) {
    if (camera.filmOffset === offset && camera.zoom === zoom) return;
    camera.filmOffset = offset;
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
}

export function releaseEndLens(camera: PerspectiveCamera) {
    setEndLens(camera, { zoom: 1, offset: 0 });
}

interface EndFrameOptions {
    frames: ReturnType<typeof readEndFrames>;
    placement: CarEyePlace;
    push: number;
}

export function frameResults(
    camera: PerspectiveCamera,
    { frames, placement, push }: EndFrameOptions,
) {
    const { wide, close, wideHalfHeight } = frames;
    // A tall window has room for the jump at a narrower horizontal angle.
    // Stop where the pair would reach the board during an early skip.
    const aspect = Math.min(16 / 9, camera.aspect);
    const wideHalfWidth = Math.max(
        frames.wideHalfWidth,
        wideHalfHeight * aspect,
    );
    const width = MathUtils.lerp(wideHalfWidth, closeHalfWidth, push);
    const height = width / aspect;
    setEndLens(camera, {
        zoom: Math.tan(MathUtils.degToRad(camera.fov / 2)) / height,
        offset: (1 - boardLeftShare) * width * camera.getFilmWidth(),
    });
    placement.eye.lerpVectors(wide.eye, close.eye, push);
    placement.target.lerpVectors(wide.target, close.target, push);
    return placement;
}

interface EndCameraOptions {
    record: ReturnType<typeof readMatch>;
    shot: EndShot;
    camera: PerspectiveCamera;
    isStill: boolean;
}

/** Keep the chase until the winners appear, then move only when the
 *  page draws both cars back on the sand. */
export function placeEndCamera(
    world: World,
    { record, shot, camera, isStill }: EndCameraOptions,
) {
    const winner = record?.winner ?? null;
    const isOver = record?.phase === MatchPhase.Over && winner !== null;
    if (!isOver || readShownEndBeat(world).beat === EndBeat.Verdict) {
        if (shot.frame) releaseEndLens(camera);
        shot.frame = null;
        // The local car and ball can reset before a remote winner reaches
        // its mark on screen. Keep the last view through that interval.
        // A rig first mounted here has yet to aim its chase.
        return isOver &&
            record.lineUpAtSeconds !== null &&
            !shot.chase.eye.equals(shot.chase.target)
            ? shot.chase
            : null;
    }
    const at = record.phaseAtSeconds;
    if (shot.frame?.at !== at || shot.frame.winner !== winner) {
        shot.frame = {
            at,
            winner,
            frames: readEndFrames(winner, readAppliedTuning(world)),
            placement: { eye: new Vector3(), target: new Vector3() },
            push: 0,
        };
    }
    const frame = shot.frame;
    frame.push = readLineUpPush(world, isStill);
    return frameResults(camera, frame);
}
