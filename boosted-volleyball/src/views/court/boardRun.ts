import type { ArenaNumbers } from "../../arena/dimensions";
import { readCurveRadius } from "../../arena/surface";

/** The base walls' height above the floor, metres, on the flat court:
 *  the curved court's base wall is its curve. */
export const boardHeight = 1.5;

/** The board's top line, metres up: the foot's curve where it rises
 *  higher than the flat court's base wall. */
export function readBoardTop(numbers: ArenaNumbers) {
    return Math.max(boardHeight, readCurveRadius(numbers));
}

//  Where the board's panel joints fall: every few metres along its top
//  line, measured as arc length round the corners. The curved court's
//  shell is its core grown by the curve's radius, so the top line is the
//  core's outline in plan, rounded by that radius at each corner. The run
//  below is a sum of clamped terms with no choice between pieces, so it
//  never jumps, and a column down the curved foot keeps the run of its
//  top. The board's shader runs the same steps on the GPU, from the same
//  numbers `readBoardRunShape` gives; this copy is what the tests read.

/** One quarter of the board's top line, from the middle of a side to the
 *  middle of an end, and the joints along it. */
export interface BoardRunShape {
    /** The core's outline in plan in the +x, +z quarter: the side runs
     *  from (0, `sideEnd[1]`) to `sideEnd`, the corner wall from there to
     *  `endStart`, and the end from there to (`endStart[0]`, 0). A deep cut
     *  on a narrow court leaves no straight end, and the corner walls meet
     *  on the centreline. */
    sideEnd: readonly [number, number];
    endStart: readonly [number, number];
    /** The corner wall's length along the core, metres. */
    cornerLength: number;
    /** The radius each corner is rounded by, 0 on the flat court. */
    radius: number;
    /** The quarter's length along the line, metres. */
    quarter: number;
    /** The run at the corner's middle, where the side's joints and the
     *  end's meet at one joint. */
    meeting: number;
    /** The last joint out from the side's middle, and from the end's, as
     *  counts of `spacing`: none comes nearer the meeting joint than the
     *  least panel. */
    sideJoints: number;
    endJoints: number;
    spacing: number;
}

/** The least panel beside the corner's meeting joint, metres. */
const leastPanel = 1;

/** The quarter line and its joints for a court of these numbers, with
 *  its corners rounded by `radius`, joints `spacing` metres apart. */
export function readBoardRunShape(
    {
        length,
        width,
        cornerCut,
    }: Pick<ArenaNumbers, "length" | "width" | "cornerCut">,
    radius: number,
    spacing: number,
): BoardRunShape {
    //  The core: the court's outline less the radius all round. Growing it
    //  by the radius moves the corner wall's plane out by the radius
    //  times the square root of 2, so in the core the wall stands on
    //  x + z = a + b - leg, clipped to the quarter.
    const a = length / 2 - radius;
    const b = width / 2 - radius;
    const leg = Math.max(cornerCut - radius * (2 - Math.SQRT2), 0);
    const sideEnd = [Math.max(a - leg, 0), Math.min(b, a + b - leg)] as const;
    const endStart = [Math.min(a, a + b - leg), Math.max(b - leg, 0)] as const;
    const cornerLength = (endStart[0] - sideEnd[0]) * Math.SQRT2;
    const quarter =
        sideEnd[0] + cornerLength + endStart[1] + (radius * Math.PI) / 2;
    const meeting = sideEnd[0] + (radius * Math.PI) / 4 + cornerLength / 2;
    return {
        sideEnd,
        endStart,
        cornerLength,
        radius,
        quarter,
        meeting,
        sideJoints: Math.max(Math.floor((meeting - leastPanel) / spacing), 0),
        endJoints: Math.max(
            Math.floor((quarter - meeting - leastPanel) / spacing),
            0,
        ),
        spacing,
    };
}

/** Metres along the top line from the nearest side's middle to where the
 *  board at `x`, `z` stands, at any height: a sum of the side's run, the
 *  corner wall's and the end's, each clamped to its own piece, and the
 *  radius times the angle turned round each rounded corner. */
export function measureBoardRun(x: number, z: number, shape: BoardRunShape) {
    const { sideEnd, endStart, cornerLength, radius } = shape;
    const ax = Math.abs(x);
    const az = Math.abs(z);
    const clamp = (value: number, low: number, high: number) =>
        Math.min(Math.max(value, low), high);
    const side = clamp(ax, 0, sideEnd[0]);
    const corner = clamp(
        (ax - sideEnd[0] - (az - sideEnd[1])) * Math.SQRT1_2,
        0,
        cornerLength,
    );
    const end = clamp(endStart[1] - az, 0, endStart[1]);
    if (radius <= 0) return side + corner + end;
    const first = clamp(
        Math.atan2(ax - sideEnd[0], az - sideEnd[1]),
        0,
        Math.PI / 4,
    );
    const second = clamp(
        Math.atan2(ax - endStart[0], az - endStart[1]),
        Math.PI / 4,
        Math.PI / 2,
    );
    return side + corner + end + radius * (first + second - Math.PI / 4);
}

/** Metres along the line from `run` to the nearest joint: the side's
 *  joints out from its middle, the end's out from its own, and the one at
 *  the corner's middle. A distance to a fixed set of points, so it moves
 *  no faster than the run. */
export function measureFromJoint(run: number, shape: BoardRunShape) {
    return Math.abs(measureJointOffset(run, shape));
}

/** `run` less the nearest joint, metres: negative on the side of a joint
 *  toward the side's middle. Midway between two joints it measures from
 *  the one below. */
export function measureJointOffset(run: number, shape: BoardRunShape) {
    const { spacing, quarter, meeting, sideJoints, endJoints } = shape;
    //  Each set's nearest joint, a tie rounded toward the joint below on
    //  the run: down on the side's run, up on the end's, which counts back.
    const toNearest = (value: number, count: number, tieDown: boolean) =>
        value -
        Math.min(
            Math.max(
                tieDown
                    ? Math.ceil(value / spacing - 0.5)
                    : Math.floor(value / spacing + 0.5),
                0,
            ),
            count,
        ) *
            spacing;
    const offsets = [
        toNearest(run, sideJoints, true),
        -toNearest(quarter - run, endJoints, false),
        run - meeting,
    ];
    return offsets.reduce((best, offset) =>
        readNearness(offset) < readNearness(best) ? offset : best,
    );
}

/** How near an offset is, for choosing the nearest joint: its size, a
 *  hair less when positive, so a tie goes to the joint below. The board's
 *  shader orders its candidates the same way. */
export function readNearness(offset: number) {
    return Math.abs(offset) - offset * jointTieLean;
}

/** How much a positive offset leans ahead in a tie, per metre. */
export const jointTieLean = 1e-6;

/** The panel `run` stands on, counted from the side's middle as the
 *  joints at or below it: the side's, the corner's middle, and the end's.
 *  A joint belongs to the panel above it. */
export function readPanelIndex(run: number, shape: BoardRunShape) {
    const { spacing, quarter, meeting, sideJoints, endJoints } = shape;
    const side = Math.min(Math.floor(run / spacing), sideJoints) + 1;
    const corner = run >= meeting ? 1 : 0;
    const end = Math.max(
        endJoints + 1 - Math.ceil((quarter - run) / spacing),
        0,
    );
    return side + corner + end;
}
