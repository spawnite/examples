import { MathUtils, type Vector3Like } from "three";
import {
    readTopBandShare,
    readScoreHalfWidthShare,
} from "../../hud/kit/topBand";
import { MatchPhase } from "../../rules/match";

//  The ball's arrow: where the ball has left the frame, a small chevron
//  at the frame's edge points the way to it, in either camera. Rocket
//  League gives a ball arrow round the car as its own switch; this one
//  stands at the screen's edge, on the side the ball went out.

/** The arrow's length, a share of the frame's height. */
export const arrowShare = 0.045;
/** The far corner of the dark chevron from its tip, in frame heights. */
const arrowReach = arrowShare * Math.hypot(1.3, 0.55);

/** Where the arrow stands, a share of the way from the frame's middle to
 *  each edge. */
export const ballCueInset = { x: 0.9, y: 0.84 };
/** How far past the frame's edge, in the screen's -1 to 1 units, the
 *  ball's nearest edge goes before the arrow shows whole: it fades in as
 *  the last of the ball leaves. */
const fadeIn = 0.15;
/** How far the ball's centre rises past the frame's top, or the score's
 *  foot, before the arrow starts, in its radii: its lower third then still
 *  shows, and the arrow is whole by the time that has gone. */
const topRise = 1 / 3;
/** The arrow shows only for a ball this many of its radii from the eye
 *  or more, and fades in over the next one: a ball at the eye fills the
 *  frame, and one just over the car can already be out of it. */
const nearRadii = 3;

/** The arrow for one frame. */
export interface BallCue {
    /** Where it stands, -1 to 1 across and up from the frame's middle. */
    x: number;
    y: number;
    /** Radians it points, counterclockwise from the screen's right, as
     *  the screen's pixels lie. */
    angle: number;
    /** 0 to 1. */
    opacity: number;
}

/** The lens the arrow is placed for. */
export interface CueLens {
    /** The tangent of half the lens's height. */
    tanHalfHeight: number;
    /** The frame's width over its height. */
    aspect: number;
    /** The frame height in CSS pixels. */
    rows: number;
}

/** The arrow toward a ball of `radius` at `view`, its centre in the
 *  camera's own space, looking along −z: null while any of it shows in
 *  the frame, or, at the top, while more than its lower third shows under
 *  the score. Behind the eye it points the way to turn, straight behind
 *  it down. */
export function readBallCue(
    view: Vector3Like,
    radius: number,
    lens: CueLens,
): BallCue | null {
    const { tanHalfHeight, aspect, rows } = lens;
    const tanHalfWidth = tanHalfHeight * aspect;
    const ahead = -view.z;
    const reach = Math.hypot(view.x, view.y, view.z);
    let across: number;
    let up: number;
    let opacity: number;
    if (ahead > 0) {
        across = view.x / ahead / tanHalfWidth;
        up = view.y / ahead / tanHalfHeight;
        //  How far the ball stands wholly past the frame's edge, in the
        //  screen's units at its depth: each edge is a plane through the
        //  eye, and the sphere is past one once its centre stands more
        //  than its radius beyond it.
        opacity = MathUtils.clamp(
            readPastEdge(Math.abs(view.x), ahead, tanHalfWidth, radius) /
                fadeIn,
            0,
            1,
        );
        opacity = Math.max(
            opacity,
            up > 0
                ? readTopCue(view, radius, lens)
                : MathUtils.clamp(
                      readPastEdge(-view.y, ahead, tanHalfHeight, radius) /
                          fadeIn,
                      0,
                      1,
                  ),
        );
    } else {
        across = view.x / tanHalfWidth;
        up = view.y / tanHalfHeight;
        if (across === 0 && up === 0) up = -1;
        opacity = 1;
    }
    opacity *= MathUtils.clamp(reach / radius - nearRadii, 0, 1);
    if (opacity === 0) return null;
    // On the ray toward the ball, keep the tip below the score until
    // even the tail clears its side. Ease back out to the usual edge.
    let edge = ballCueInset.y;
    if (up > 0) {
        const top = Math.max(0.05, 1 - 2 * readTopBandShare(rows, 12));
        const acrossAtTop = (Math.abs(across) * aspect * top) / (2 * up);
        const clear = readScoreHalfWidthShare(rows) + arrowReach;
        edge = MathUtils.lerp(
            top,
            edge,
            MathUtils.smoothstep(acrossAtTop, clear, clear + arrowReach),
        );
    }
    const scale =
        1 / Math.max(Math.abs(across) / ballCueInset.x, Math.abs(up) / edge);
    return {
        x: across * scale,
        y: up * scale,
        angle: Math.atan2(up, across * aspect),
        opacity,
    };
}

/** The arrow's opacity for a ball rising out of the frame's top, 0 to 1.
 *  The camera lets a high ball go there, so the arrow takes over from its
 *  lower third, over the rest of its own height. */
function readTopCue(view: Vector3Like, radius: number, lens: CueLens) {
    const ahead = -view.z;
    const tan =
        lens.tanHalfHeight *
        (1 -
            2 *
                readTopBandShare(lens.rows) *
                readBehindScore(view, radius, lens));
    const past = readPastEdge(view.y, ahead, tan, radius * topRise);
    const rest = (radius * (1 - topRise)) / (ahead * tan);
    return MathUtils.clamp(past / rest, 0, 1);
}

/** How much the score's plates would cover a ball rising past their foot,
 *  0 to 1: whole within their width, and none once its lower half clears
 *  their sides. */
function readBehindScore(
    view: Vector3Like,
    radius: number,
    { tanHalfHeight, rows }: CueLens,
) {
    const frameHeight = -view.z * 2 * tanHalfHeight;
    const halfBall = radius / 2 / frameHeight;
    const plates = readScoreHalfWidthShare(rows);
    const reach = Math.abs(view.x) / frameHeight + halfBall;
    return 1 - MathUtils.smoothstep(reach, plates, plates + halfBall);
}

/** How far a sphere of `radius`, `off` metres from the lens's middle
 *  across one axis and `ahead` metres ahead, stands wholly past that
 *  axis's edge plane, whose tangent is `tan`, in the screen's units at
 *  its depth: negative while it still crosses the plane. */
function readPastEdge(off: number, ahead: number, tan: number, radius: number) {
    const slant = Math.hypot(1, tan);
    const gap = (off - ahead * tan) / slant - radius;
    return (gap * slant) / (ahead * tan);
}

/** What the arrow reads besides where the ball stands. */
export interface BallArrowGates {
    matchPhase: MatchPhase | null;
    /** A point's effect has taken the ball off the page. */
    isBallHidden: boolean;
    isPrivateSetup: boolean;
    isHome: boolean;
}

/** Whether the arrow may show at all: not over a finished match, not
 *  while a point's effect hides the ball, not on the private setup, which
 *  holds the ball above its frame on purpose, and not on the home, whose
 *  stage stands off the court the ball waits on. */
export function isBallArrowShown(gates: BallArrowGates): boolean {
    return (
        gates.matchPhase !== MatchPhase.Over &&
        !gates.isBallHidden &&
        !gates.isPrivateSetup &&
        !gates.isHome
    );
}
