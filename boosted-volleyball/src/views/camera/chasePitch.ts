import { MathUtils, type Vector3Like } from "three";
import { isJumpedOff, type CarState } from "../../car/car";

//  The chase camera's pitch up a surface. Rocket League's chase keeps the
//  world's up and pitches up a wall, so the car shows from behind and
//  upright with the wall rising ahead, and it holds that pitch along the
//  wall. The pitch eases toward a share of the surface's tilt under the
//  car, and back to level in the air.

/** The pitch on a wall, radians: about the 60 to 70 degrees Rocket
 *  League's view holds along a wall, read on its frames. */
export const chaseWallPitch = MathUtils.degToRad(60);
/** The pitch's ease a second: with the car's tilt rising to the wall's
 *  over 0.4 s of curve, it reads within 2 degrees of Rocket League's ramp,
 *  17, 23, 37, 47 and 52 degrees at 0.25 to 0.75 s from the foot. */
export const chasePitchRate = 3.5;
/** The most radians a second the pitch turns, so the wall's 60 degrees
 *  take at least a third of a second. */
export const chasePitchFastestTurn = MathUtils.degToRad(180);
/** Seconds a support lost without a jump keeps the pitch, so a bump's
 *  tick or two off a wall never moves the view. */
export const chasePitchGraceSeconds = 0.1;

/** The pitch held from frame to frame. */
export interface ChasePitch {
    /** Radians up, 0 level. */
    pitch: number;
    /** The surface's normal the pitch last stood on, kept through the
     *  grace, null in the air. */
    support: { x: number; y: number; z: number } | null;
    /** Seconds since the support was last read. */
    supportAge: number;
    /** The level part of the held normal, eased at the pitch's rate and
     *  to none in the air: where the eye stands off a wall. */
    standOff: { x: number; z: number };
    /** The level way into the court off the last wall the car stood on,
     *  1 long, kept in the air and on the floor and the roof, null before
     *  any wall or after a placement off one: the stand-off never points
     *  out through it. */
    wall: { x: number; z: number } | null;
    isSeeded: boolean;
}

export function createChasePitch(): ChasePitch {
    return {
        pitch: 0,
        support: null,
        supportAge: 0,
        standOff: { x: 0, z: 0 },
        wall: null,
        isSeeded: false,
    };
}

/** What moves the pitch in one frame. */
export interface ChasePitchStep {
    /** The normal of the court's surface under a grounded car, into the
     *  court, or null in the air or outdoors. */
    support: Vector3Like | null;
    /** The car's nose, 1 long. */
    nose: Vector3Like;
    /** The car's jump: its own jump ends the grace at once, where a lost
     *  contact with no jump, as off a bump, keeps it. */
    car: Pick<CarState, "jumpPhase" | "jumpSubsteps" | "isGrounded">;
    /** The car was put somewhere, or the chase came back from a shot: the
     *  pitch takes its target whole. */
    isPlaced: boolean;
    deltaSeconds: number;
}

/** The least level part of a surface's normal that counts as a wall, so
 *  the floor, the roof and the curves' flat ends keep the last wall. */
const wallLeast = 0.05;

/** The pitch a surface with `normal` asks for, radians: the wall's pitch
 *  times the sine of the surface's tilt, so level on the floor and the
 *  roof, tapered to level as the nose turns down toward straight down. */
export function readChasePitchTarget(
    normal: Vector3Like,
    nose: Vector3Like,
): number {
    const up = MathUtils.clamp(normal.y, -1, 1);
    const tilt = Math.sqrt(Math.max(0, 1 - up * up));
    const down = 1 + Math.min(MathUtils.clamp(nose.y, -1, 1), 0);
    return chaseWallPitch * tilt * down;
}

/** Moves `hold` by one frame and returns its pitch, radians. */
export function stepChasePitch(hold: ChasePitch, step: ChasePitchStep) {
    const { support, deltaSeconds } = step;
    if (support) {
        hold.support = { x: support.x, y: support.y, z: support.z };
        hold.supportAge = 0;
        const level = Math.hypot(support.x, support.z);
        if (level > wallLeast)
            hold.wall = { x: support.x / level, z: support.z / level };
        else if (step.isPlaced) hold.wall = null;
    } else if (step.isPlaced) {
        hold.support = null;
        hold.wall = null;
    } else if (hold.support) {
        hold.supportAge += deltaSeconds;
        if (isJumpedOff(step.car) || hold.supportAge > chasePitchGraceSeconds)
            hold.support = null;
    }
    //  Through the grace the view holds still, whatever the airborne nose
    //  does, and eases again on contact, the grace's end or a jump.
    if (!support && hold.support && hold.isSeeded && !step.isPlaced)
        return hold.pitch;
    const target = hold.support
        ? readChasePitchTarget(hold.support, step.nose)
        : 0;
    const standOffX = hold.support ? hold.support.x : 0;
    const standOffZ = hold.support ? hold.support.z : 0;
    if (!hold.isSeeded || step.isPlaced) {
        hold.pitch = target;
        hold.standOff.x = standOffX;
        hold.standOff.z = standOffZ;
        hold.isSeeded = true;
        return hold.pitch;
    }
    const share = 1 - Math.exp(-chasePitchRate * deltaSeconds);
    hold.standOff.x += (standOffX - hold.standOff.x) * share;
    hold.standOff.z += (standOffZ - hold.standOff.z) * share;
    const gap = target - hold.pitch;
    const most = chasePitchFastestTurn * deltaSeconds;
    const eased = gap * share;
    hold.pitch += MathUtils.clamp(eased, -most, most);
    //  The last ten-thousandth of a degree lands whole, so the floor's view
    //  comes back level to the bit.
    if (Math.abs(target - hold.pitch) < 1e-6) hold.pitch = target;
    return hold.pitch;
}
