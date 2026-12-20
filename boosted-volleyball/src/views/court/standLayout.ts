import type { ArenaNumbers } from "../../arena/dimensions";
import { tuningDefaults } from "../../tuning/defaults";

/** The clear walk behind the boards, metres, then room for the
 *  stand's projecting supports and the eye's margin. */
export const clearWalkway = 5;
const walkway = clearWalkway + 0.5;
/** Metres the stand reaches past each side of the flat end face, so its
 *  ends never sit inside the face's seams, and the two aisles' width. */
const pastFace = 3;
export const aisleWidth = 1.4;
/** Rows of seats in the middle block and in the two outer ones, each
 *  row this deep and this much higher than the last: steep, so the stand
 *  rises well above the board in the depth the fair leaves it. */
export const rows = 12;
export const outerRows = 9;
export const rowDepth = 0.64;
export const rowRise = 0.6;
/** The low ball the stand keeps a quiet face behind: its top, a default
 *  ball's centre 3.5 m up, and how far in from the far wall it flies. The
 *  chase eye that sees it is a car's 5 m off its own end wall: this far
 *  inside that wall and this high. The first seat stands above where the
 *  eye's ray past such a ball meets the first row, so no spectator
 *  or tier light stands behind it, with this much to spare. */
const lowBallTop = 3.5 + tuningDefaults.ballRadius;
const lowBallIn = 5;
const chaseEyeIn = 1.9;
const chaseEyeHeight = 1.56;
const quietSpare = 0.1;

/** The sides of the stand and the reach of the steel behind its back wall. */
export const cheekThickness = 0.2;
export const cheekFrame = 0.12;
export const backReach = 0.7;

/** Where each stand stands for `numbers`: metres from the court's middle
 *  along it to its front, to the inner face of its back wall and to its
 *  furthest reach, the back's columns included, its width across, the
 *  top of its quiet face, the fascia under the first seat, and the
 *  fascia's rail, and its middle and outer blocks as volumes: each one's
 *  half-width across from the middle, the back of its back wall and its
 *  top, the outer blocks' wall's inner face too. The other end's is the
 *  same, mirrored. */
export function measureEndStands({ length, width, cornerCut }: ArenaNumbers) {
    const total = Math.min(width, width - 2 * cornerCut + 2 * pastFace);
    const front = length / 2 + walkway;
    const back = front + 0.3 + rows * rowDepth;
    //  The eye's ray over the low ball, followed on to the first row's
    //  seat: a shorter court sends it up more steeply.
    const eyeAlong = length / 2 - chaseEyeIn;
    const ballAlong = length / 2 - lowBallIn;
    const firstRow = front + 0.6;
    const quietTop =
        chaseEyeHeight +
        ((lowBallTop - chaseEyeHeight) * (firstRow + eyeAlong)) /
            (ballAlong + eyeAlong) +
        quietSpare;
    const blockWidth = (total - 2 * aisleWidth) / 3;
    const middle = {
        half: blockWidth / 2 + aisleWidth,
        back: back + 0.4,
        top: quietTop + (rows - 1) * rowRise + 1.75,
    };
    const outerWall = front + 0.3 + outerRows * rowDepth;
    const outerBlocks = {
        half: total / 2 + cheekThickness,
        wall: outerWall,
        back: outerWall + 0.5,
        top: quietTop + (outerRows - 1) * rowRise + 0.85 + cheekFrame,
    };
    return {
        front,
        back,
        outer: back + backReach,
        total,
        quietTop,
        railTop: quietTop + 0.4,
        middle,
        outerBlocks,
    };
}
