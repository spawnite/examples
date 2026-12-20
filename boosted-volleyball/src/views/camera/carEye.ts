import {
    castShape,
    createQuery,
    readEach,
    RigidBodyType,
    sphere,
    type CastShapeOptions,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    MathUtils,
    Quaternion,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import { ArenaPieceTrait } from "../../arena/arena";
import { ArenaPart } from "../../arena/dimensions";
import { carSize } from "../../car/car";
import { readTopBandShare } from "../../hud/kit/topBand";
import { CarBody } from "../car/carBodies";
import { readCarOutline } from "../car/drawnCar";
import { lookUpMost } from "./stickLook";

//  Where the car's eye stands and what it looks at, apart from the frame
//  loop so a test can place it. The chase stands behind and above the car
//  and looks a few degrees down along the heading. The ball camera turns
//  that whole rig about the car, as a boom turns, until the ball stands at
//  its place over the frame's middle, as Rocket League's ball camera holds
//  it, and a ball on the floor far off keeps the look down. The boom stops
//  at the floor and keeps its length there, so the car never shrinks for a
//  steep ball. Across, the eye looks along its swung heading, which the
//  swing turns onto the line from the ball through the car, so the car
//  stays in the middle. Once the sand stops the boom, the view can
//  keep tilting up. The car may leave the bottom of the frame.

/** What places the car's eye for one frame. */
export interface CarEyeInput {
    /** The car's drawn centre, the boom's pivot. */
    at: Vector3Like;
    /** Where the car's outline stands, its points as on today's car
     *  turned by the attitude from here, `at` where left out: the sprung
     *  car's drawn place, apart from its eased pivot. */
    outlineAt?: Vector3Like;
    /** The car's drawn attitude, level where it is left out. */
    attitude?: QuaternionLike;
    /** The body the car is drawn as, the rally hatch where it is left
     *  out. */
    body?: CarBody;
    /** The eye's swung heading, level and 1 long. */
    aim: Vector3Like;
    /** The ball's drawn centre. */
    ball: Vector3Like;
    /** Radius of the ball in play, in metres. */
    ballRadius: number;
    /** The ball camera's share, 0 for the chase and 1 for the ball. */
    blend: number;
    /** Metres behind the car. */
    distance: number;
    /** Metres above the car. */
    height: number;
    /** Degrees the chase looks from level, negative down. */
    angleDegrees: number;
    /** The ball camera's highest look, degrees above level. */
    highestDegrees: number;
    /** Where the ball camera holds the ball: its share of half the frame's
     *  height above the middle, 0 for the middle itself. */
    ballPlace: number;
    /** Degrees the line of sight may tilt past the car's lowest point at
     *  the frame's lower edge, once the boom meets its floor stop. */
    tiltPastCarDegrees: number;
    /** Half the lens's height, degrees. */
    halfHeightDegrees: number;
    /** The frame's width over its height. */
    aspect: number;
    /** Viewport height in CSS pixels. Offscreen checks use the HUD's 1080-row design size. */
    rows?: number;
    /** Radians the boom turns up past its aim, negative to lift the eye
     *  over the car where a wall leaves no room behind it, positive to
     *  lower it under the roof. */
    lift?: number;
    /** Radians the chase pitches up a surface, `stepChasePitch`'s, 0
     *  where left out. The chase's share of it turns the boom up. */
    chasePitch?: number;
    /** The level part of the surface's normal under the car, into the
     *  court, eased as `stepChasePitch` holds it, 0 long where left out.
     *  Its part across the heading stands the chase's eye off a wall. */
    chaseStandOff?: Vector3Like;
    /** The level way into the court off the last wall the car stood on,
     *  1 long, as `stepChasePitch` keeps it: the stand-off never carries
     *  the eye out through that wall. */
    chaseWall?: { x: number; z: number } | null;
    /** Radians the player's look tips the view, up positive, 0 where left
     *  out. It orbits the boom about the car, held over the sand, and the
     *  line of sight turns with it whole. */
    lookPitch?: number;
    /** The level heading the ball camera solves its pitch on, before the
     *  look's yaw turns `aim` off it, so a look aside moves the eye round
     *  the car and not up. `aim` where left out. */
    ballAim?: Vector3Like;
    /** The most degrees a second the ball camera's heading turns, as
     *  `HeadingSwing` takes it, 0 or left out for no limit. `settleCarEye`
     *  holds the pitch to a share of it while the heading swings far. */
    ballCamFastestTurn?: number;
    /** Radians the boom turns up for the ball, as `settleCarEye` holds it
     *  from frame to frame. Read from the ball's place where left out. */
    ballTurn?: number;
}

/** Where the eye stands and the point it looks at, written in place. */
export interface CarEyePlace {
    eye: Vector3;
    target: Vector3;
}

/** Where the ball camera holds the ball, as `CarEyeInput.ballPlace` takes
 *  it: Rocket League's factory ball camera holds a far ball 8.9° over the
 *  line of sight at its 90° lens, measured on its reference frame from the
 *  end wall, so a ball on the floor far off keeps the look down. */
export const ballCamBallPlace = 0.28;

/** The share of the chase's pitch the line of sight takes, where the
 *  boom takes the whole: a rigid turn would hold the car where the floor
 *  does, 0.79 of the way down the frame, and this lifts it to about 0.66
 *  at a wall's 60 degrees, as Rocket League's climb shows it, at the
 *  default boom and lens. */
export const chaseLookShare = 0.87;
/** Where the chase's stand-off puts the car across the frame along a wall,
 *  as a share of half the frame's width off its middle: Rocket League's
 *  car rides 0.7 or 0.3 across its frame there, toward the wall's side. */
export const chaseStandOffPlace = 0.4;
/** The highest and lowest the line of sight looks, radians from level:
 *  short of straight up or down, where the camera would turn over. */
export const sightMost = MathUtils.degToRad(85);

/** The ball camera's lowest look, radians from level. */
const lowestLook = MathUtils.degToRad(-30);
/** How far the line of sight is aimed, metres. */
export const sightMetres = 20;
/** The court's floor, metres. */
const floorY = 0;
/** The automatic camera keeps this many meters above the sand. A look
 *  up can use the space down to the sweep sphere and its skin. */
const floorClearance = 0.35;
/** At the sand stop, the last three degrees of a full look up can
 *  crop the lower third of the rear tires. The car's middle stays in view. */
const lookPastTires = MathUtils.degToRad(3);
/** Where the drawn car must stay, a share of the way from the frame's
 *  middle to each edge. */
const frameEdge = 0.98;
/** Passes that refine the boom's angle toward the ball. For a far ball each
 *  eye moves less than the last, and three stop about a degree short at 7 m.
 *  Nearer the eye than the boom is long they may not settle at all, which
 *  `holdBallTurn` steadies. */
const aimPasses = 3;

const worldUp: Readonly<Vector3> = new Vector3(0, 1, 0);
const towardBall = new Vector3();
const ballEye = new Vector3();
const heading = new Vector3();
const level = new Quaternion();
const sight = new Vector3();
const sightLine = new Vector3();
const sightAxis = new Vector3();
const sightTurn = new Quaternion();
const pivot = new Vector3();

const outlineRadii = new Map<CarBody, number>();

/** The shortest boom, metres, from which a look at the car's middle frames
 *  the whole drawn car at any attitude: the distance at which the sphere
 *  round its outline fits the cone inside the frame's edges, the sphere
 *  about the pivot grown by how far the outline stands from it. 1.66 m at
 *  the 90° lens on a 16:9 screen, 2.64 m at 60°, under the 3.05 m
 *  default. */
export function readLeastBoom(
    input: Pick<
        CarEyeInput,
        "halfHeightDegrees" | "aspect" | "body" | "outlineAt"
    > & {
        at?: Vector3Like;
    },
) {
    const tanHalf = Math.tan(MathUtils.degToRad(input.halfHeightDegrees));
    const cone = Math.atan(frameEdge * tanHalf * Math.min(1, input.aspect));
    return readOutlineReach(input) / Math.sin(cone);
}

/** The radius of the sphere about the pivot that holds the whole drawn
 *  car at any attitude, metres: round its outline, grown by how far the
 *  outline stands from the pivot. */
function readOutlineReach({
    body = CarBody.RallyHatch,
    at,
    outlineAt,
}: Pick<CarEyeInput, "body" | "outlineAt"> & { at?: Vector3Like }) {
    let outlineRadius = outlineRadii.get(body);
    if (outlineRadius === undefined) {
        outlineRadius = Math.max(
            ...readCarOutline(body).map((corner) => corner.length()),
        );
        outlineRadii.set(body, outlineRadius);
    }
    const apart =
        at && outlineAt
            ? Math.hypot(
                  outlineAt.x - at.x,
                  outlineAt.y - at.y,
                  outlineAt.z - at.z,
              )
            : 0;
    return outlineRadius + apart;
}

/** The boom's distance behind the car and height over it, metres: the
 *  input's, lengthened together to `readLeastBoom` where shorter. */
function readBoom(input: CarEyeInput) {
    const arm = Math.hypot(input.distance, input.height);
    const scale = Math.max(1, readLeastBoom(input) / arm);
    return { distance: input.distance * scale, height: input.height * scale };
}

/** Where `standEye` writes the eye, for the boom turned `turn` radians
 *  up about the car. */
interface BoomTurn {
    turn: number;
    eye: Vector3;
}

/** Writes into `eye` where the eye stands with the boom turned `turn`
 *  radians up about the car. */
function standEye(
    { at, aim }: CarEyeInput,
    { distance, height }: { distance: number; height: number },
    { turn, eye }: BoomTurn,
) {
    const back = -distance * Math.cos(turn) - height * Math.sin(turn);
    const up = -distance * Math.sin(turn) + height * Math.cos(turn);
    return eye.set(at.x + aim.x * back, at.y + up, at.z + aim.z * back);
}

/** Radians above level from `from` to `to`. */
function readElevation(from: Vector3Like, to: Vector3Like) {
    return Math.atan2(to.y - from.y, Math.hypot(to.x - from.x, to.z - from.z));
}

/** Metres across before the line to the ball holds a direction. */
const nearestBallLine = 0.3;
/** The slowest share of the swing as a high ball passes over the car.
 *  A reversal then turns about 53 degrees in the first tenth at the
 *  default stiffness, so the view still catches up on the far side. */
const overheadShare = 0.3;

/** The swing rate per second at either end of the stiffness slider. */
const looseSwingRate = 3;
const stiffSwingRate = 20;

/** Reads the swing rate and, in ball cam, points `wanted` along the level
 *  projection of the line to the ball. Above 45 degrees a small movement
 *  can reverse that projection. Ease off with its length and hold the
 *  last heading directly underneath. A low ball keeps the car's forward
 *  direction there. */
export function readHeadingRate(
    stiffness: number,
    line: Vector3Like | null,
    wanted: Vector3,
) {
    const rate = MathUtils.lerp(looseSwingRate, stiffSwingRate, stiffness);
    if (!line) return rate;
    const across = Math.hypot(line.x, line.z);
    if (across <= nearestBallLine) return line.y > across ? 0 : rate;
    wanted.set(line.x / across, 0, line.z / across);
    return line.y > across
        ? rate * Math.max(overheadShare, across / line.y)
        : rate;
}

/** How the eye's heading swings in one frame. */
export interface HeadingSwing {
    /** The swing's rate a second. */
    rate: number;
    isBallCam: boolean;
    /** The ball camera's share, 0 for the chase and 1 for the ball. */
    blend: number;
    /** The most degrees a second the ball camera turns, 0 for no limit. The
     *  chase has none, and neither has the switch to the ball camera. */
    ballCamFastestTurn: number;
    /** Whether the car or the ball was just put somewhere, which the heading
     *  takes at once. */
    isPlaced: boolean;
    deltaSeconds: number;
}

/** The ball camera's share from which the limit on its turn holds, so the
 *  swing that a switch to it starts runs free. */
const limitedShare = 0.9;

/** Swings `aim` toward `wanted` in place, both level and 1 long. It turns by
 *  a share of the signed angle between them, so a half turn eases at the same
 *  rate as a small one until it meets the most the ball camera turns a second.
 *  Straight opposite, the swing goes left, whichever way round. */
export function swingHeading(
    aim: Vector3,
    wanted: Vector3Like,
    {
        rate,
        isBallCam,
        blend,
        ballCamFastestTurn,
        isPlaced,
        deltaSeconds,
    }: HeadingSwing,
) {
    if (isPlaced) return aim.copy(wanted);
    const side = aim.z * wanted.x - aim.x * wanted.z;
    const along = aim.x * wanted.x + aim.z * wanted.z;
    const gap = side === 0 && along < 0 ? Math.PI : Math.atan2(side, along);
    const most =
        isBallCam && blend >= limitedShare && ballCamFastestTurn > 0
            ? MathUtils.degToRad(ballCamFastestTurn) * deltaSeconds
            : Infinity;
    const turn = gap * (1 - Math.exp(-rate * deltaSeconds));
    aim.applyAxisAngle(worldUp, MathUtils.clamp(turn, -most, most));
    aim.y = 0;
    return aim.normalize();
}

/** Once the eye reaches the sand, sight the ball from that same point. */
function readFloorTurn(
    boom: Pick<CarEyeInput, "distance" | "height">,
    drop: number,
) {
    const arm = Math.hypot(boom.distance, boom.height);
    return (
        Math.atan2(boom.height, boom.distance) +
        Math.asin(MathUtils.clamp(drop / arm, -1, 1))
    );
}

/** Radians the boom turns up from the chase's look to put the ball at its
 *  place in the frame, within the ball camera's highest and lowest looks. */
function readBallTurn(input: CarEyeInput, boom = readBoom(input)) {
    const { ball } = input;
    const angle = MathUtils.degToRad(input.angleDegrees);
    const highestLook = MathUtils.degToRad(input.highestDegrees);
    //  Radians the ball stands over the line of sight at its place.
    const halfHeight = MathUtils.degToRad(input.halfHeightDegrees);
    const tangent = Math.tan(halfHeight);
    const ballOver = Math.atan(input.ballPlace * tangent);
    let turn = 0;
    const floor = readFloorTurn(boom, input.at.y - floorY - floorClearance);
    const ballInput = input.ballAim ? { ...input, aim: input.ballAim } : input;
    for (let pass = 0; pass < aimPasses; pass++) {
        standEye(ballInput, boom, {
            turn: Math.min(turn, floor),
            eye: ballEye,
        });
        const look = readElevation(ballEye, ball) - ballOver;
        turn = MathUtils.clamp(look, lowestLook, highestLook) - angle;
    }
    // Once the sand stops the eye, let a rising ball use the space above
    // its usual mark before tipping the car out of sight. Ease back onto
    // the ball as it passes overhead, without changing the boom or lens.
    const rise = turn - floor;
    if (rise <= 0 || rise >= halfHeight || input.tiltPastCarDegrees === 0)
        return turn;
    const { aim } = ballInput;
    const ahead = (ball.x - ballEye.x) * aim.x + (ball.z - ballEye.z) * aim.z;
    if (ahead <= 0) return turn;
    const reach = Math.hypot(ahead, ball.y - ballEye.y);
    const radius = Math.asin(Math.min(1, input.ballRadius / reach));
    const ballTop = 1 - 2 * readTopBandShare(input.rows ?? 1080, 8);
    const room = Math.atan(ballTop * tangent) - radius - ballOver;
    const overhead = MathUtils.smoothstep(rise, halfHeight / 2, halfHeight);
    return turn - MathUtils.clamp(room, 0, rise) * (1 - overhead);
}

/** Degrees the heading stands off the ball past which the pitch is held. */
const farSwing = 45;
/** The pitch's share of the most the ball camera turns a second while the
 *  heading swings far. At a half, the look turns at most 36 degrees in a
 *  tenth of a second at the default limit. */
const pitchTurnShare = 0.5;

/** The boom's turn for the ball this frame, held to a speed while the
 *  heading swings far round to the ball, and until it has caught up, so it
 *  never jumps as the swing ends or the ball camera is switched off. In a
 *  close Set the ball then passes near the eye, where each pass of
 *  `readBallTurn` moves the eye about as much as the last. The turn it asks
 *  moves many times further than the ball's own line, so a small drop of the
 *  ball would dip the view and bring it back within a few frames. */
export function holdBallTurn(
    input: CarEyeInput,
    hold: Pick<CarEyeHold, "ballTurn" | "isTurnBehind">,
    deltaSeconds: number,
) {
    const wanted = readBallTurn(input);
    const { at, ball, ballAim = input.aim, ballCamFastestTurn = 0 } = input;
    const last = hold.ballTurn;
    towardBall.set(ball.x - at.x, 0, ball.z - at.z);
    //  A ball straight over the car has no direction to swing to.
    const isFar =
        towardBall.lengthSq() > 0 &&
        heading.set(ballAim.x, 0, ballAim.z).angleTo(towardBall) >
            MathUtils.degToRad(farSwing);
    const isHeld =
        last !== null &&
        ballCamFastestTurn > 0 &&
        ((isFar && input.blend >= limitedShare) || hold.isTurnBehind);
    const most = isHeld
        ? MathUtils.degToRad(ballCamFastestTurn * pitchTurnShare) * deltaSeconds
        : Infinity;
    hold.ballTurn =
        last === null
            ? wanted
            : MathUtils.clamp(wanted, last - most, last + most);
    hold.isTurnBehind = hold.ballTurn !== wanted;
    return hold.ballTurn;
}

/** Writes the eye and the point it looks at. Returns the radians the line
 *  of sight may tilt past the drawn car's lowest point at the frame's
 *  lower edge, for `keepCarInFrame`. The ball camera and the player's
 *  look can each ask for some tilt once the boom meets the sand. */
export function placeCarEye(
    input: CarEyeInput,
    { eye, target }: CarEyePlace,
): number {
    const { at, aim, blend } = input;
    const boom = readBoom(input);
    const { distance, height } = boom;
    const angle = MathUtils.degToRad(input.angleDegrees);
    //  The look that puts the ball at its place, within the bounds: the
    //  boom turns by its difference from the chase's look.
    const turn = input.ballTurn ?? readBallTurn(input, boom);
    //  The boom's highest turn that keeps the eye off the floor.
    const lookPitch = input.lookPitch ?? 0;
    const up = MathUtils.clamp(lookPitch / lookUpMost, 0, 1);
    const clearance = MathUtils.lerp(floorClearance, eyeMargin + eyeSkin, up);

    const floorTurn = readFloorTurn(boom, at.y - floorY - clearance);
    const boomTurn = Math.min(turn, floorTurn);
    //  Past the floor the line of sight can tilt without the boom.
    const tilt = Math.max(turn - boomTurn, 0);
    const lift = input.lift ?? 0;
    //  The chase's pitch and the ball's turn blend by the ball camera's
    //  share, the boom held over the floor, and the line of sight takes
    //  its share of each apart, so the stop never bends the look.
    //  The look's pitch orbits the boom on top of both, so the car keeps
    //  its place, and where the sand stops the eye the line of sight
    //  turns on alone.
    const chase = (input.chasePitch ?? 0) * (1 - blend);
    const wantedTurn = chase + boomTurn * blend + lookPitch;
    const eyeTurn = Math.min(wantedTurn, Math.max(floorTurn, boomTurn * blend));
    //  A look down, with a wall's lift still easing back, never carries
    //  the eye over the top of the car.
    const boomEnd = Math.max(
        eyeTurn + lift,
        Math.atan2(height, distance) - sightMost,
    );

    standEye(input, boom, { turn: boomEnd, eye });
    const look = MathUtils.clamp(
        angle + chase * chaseLookShare + turn * blend + lift + lookPitch,
        -sightMost,
        sightMost,
    );
    sight
        .set(aim.x * Math.cos(look), Math.sin(look), aim.z * Math.cos(look))
        .multiplyScalar(sightMetres);
    standOffWall(input, eye, look);
    target.copy(eye).add(sight);
    const ballTilt =
        blend * Math.min(MathUtils.degToRad(input.tiltPastCarDegrees), tilt);
    return Math.max(
        ballTilt,
        Math.min(wantedTurn - eyeTurn, up * lookPastTires),
    );
}

/** Stands the chase's eye off a wall in place, level and into the court
 *  across the heading, so the car rides toward the wall's side of the
 *  frame as Rocket League's does, while the line of sight keeps its
 *  direction. It is held to the room the car's outline leaves inside the
 *  frame's edge, and never carries the eye out through the last wall the
 *  car stood on, as a lagging normal could round a corner. */
function standOffWall(input: CarEyeInput, eye: Vector3, look: number) {
    const { chaseStandOff: standOff, chaseWall: wall, aim } = input;
    if (!standOff || input.blend >= 1) return;
    const along = standOff.x * aim.x + standOff.z * aim.z;
    let acrossX = standOff.x - aim.x * along;
    let acrossZ = standOff.z - aim.z * along;
    //  The last wall holds through a jump and onto the floor, so the part
    //  it cuts shrinks with the stand-off rather than returning at once.
    if (wall) {
        const inward = acrossX * wall.x + acrossZ * wall.z;
        if (inward < 0) {
            acrossX -= inward * wall.x;
            acrossZ -= inward * wall.z;
        }
    }
    if (Math.hypot(acrossX, acrossZ) < 1e-9) return;
    const { at } = input;
    const depth =
        (at.x - eye.x) * aim.x * Math.cos(look) +
        (at.y - eye.y) * Math.sin(look) +
        (at.z - eye.z) * aim.z * Math.cos(look);
    if (depth <= 0) return;
    //  The frame's side plane leans `edge` off the line of sight. The car's
    //  sphere stays inside it while its centre stands no further across
    //  than the depth times its slope, less the radius over its cosine.
    const halfWidth =
        Math.tan(MathUtils.degToRad(input.halfHeightDegrees)) * input.aspect;
    const edge = Math.atan(frameEdge * halfWidth);
    const room =
        (depth * Math.tan(edge) - readOutlineReach(input) / Math.cos(edge)) /
        (depth * halfWidth);
    const place = MathUtils.clamp(room, 0, chaseStandOffPlace);
    //  The part across the heading scales the whole place, so a diagonal
    //  drive stands off in part.
    const metres = place * depth * halfWidth * (1 - input.blend);
    eye.x += acrossX * metres;
    eye.z += acrossZ * metres;
}

/** The turn up of the line of sight, radians, that `wanted` asks of a
 *  line `elevation` radians above level, held so the line stays within
 *  `sightMost` of level: a hit's kick on a steep chase never carries the
 *  line over straight up. */
export function clampSightTurn(elevation: number, wanted: number) {
    return MathUtils.clamp(
        wanted,
        -sightMost - elevation,
        sightMost - elevation,
    );
}

/** Turns the line of sight from `eye` to `target` up by `wanted` radians
 *  about the eye, as a hit's kick turns it, held by `clampSightTurn`, so a
 *  framed line past the clamp comes back within it even with no turn
 *  asked, and writes the turned target in place. */
export function turnSight(eye: Vector3Like, target: Vector3, wanted: number) {
    sightLine.set(target.x - eye.x, target.y - eye.y, target.z - eye.z);
    const elevation = Math.atan2(
        sightLine.y,
        Math.hypot(sightLine.x, sightLine.z),
    );
    //  With no turn asked, a framed line already within the clamp stays.
    const turn = clampSightTurn(elevation, wanted);
    if (turn === 0) return target;
    sightAxis.crossVectors(sightLine, worldUp).normalize();
    sightTurn.setFromAxisAngle(sightAxis, turn);
    sightLine.applyQuaternion(sightTurn);
    return target.set(
        eye.x + sightLine.x,
        eye.y + sightLine.y,
        eye.z + sightLine.z,
    );
}

/** What `keepCarInFrame` reads beside the input. */
export interface FrameKeep {
    /** Radians the line of sight may tilt past the car's lowest point at
     *  the frame's lower edge, as `placeCarEye` returns them. */
    pastEdge?: number;
}

const point = new Vector3();
const across = new Vector3();
/** The looks that frame the car from the eye, radians from level: within
 *  the top and bottom edges alone, and within the sides as well. */
const framing = {
    upright: { least: 0, most: 0 },
    least: 0,
    most: 0,
};

/** Writes into `framing` the looks, radians from level along `heading`,
 *  that keep every point of the drawn car inside the frame from `eye`.
 *  The camera does not roll, so it turns about its own right: a point's
 *  angle off the line of sight is its angle in the heading's upright plane
 *  less the look, for any lens. Across, a point stays inside the side
 *  edge while its depth along the line of sight is at least its offset
 *  across over the edge's slope, which holds for the looks within an
 *  angle of the point's own, and for none where it stands too far across.
 *  The tilt past the car moves the bottom edge alone. An interval is empty
 *  where no look frames the whole car. */
function readFramingLooks(
    input: CarEyeInput,
    eye: Vector3,
    heading: Vector3,
    pastEdge: number,
) {
    const attitude = input.attitude ?? level;
    const tanHalf = Math.tan(MathUtils.degToRad(input.halfHeightDegrees));
    const edge = Math.atan(frameEdge * tanHalf);
    const sideSlope = frameEdge * tanHalf * input.aspect;
    across.set(-heading.z, 0, heading.x);
    let least = -Infinity;
    let most = Infinity;
    let sideLeast = -Infinity;
    let sideMost = Infinity;
    const origin = input.outlineAt ?? input.at;
    for (const corner of readCarOutline(input.body)) {
        point.copy(corner).applyQuaternion(attitude);
        point.x += origin.x - eye.x;
        point.y += origin.y - eye.y;
        point.z += origin.z - eye.z;
        const ahead = point.x * heading.x + point.z * heading.z;
        const angle = Math.atan2(point.y, ahead);
        least = Math.max(least, angle - edge);
        most = Math.min(most, angle + edge);
        //  Depth along a look `a` is reach · cos(a − angle).
        const reach = Math.hypot(ahead, point.y);
        const side = Math.abs(point.dot(across)) / sideSlope;
        const share = reach > 0 ? side / reach : Infinity;
        const room = share < 1 ? Math.acos(share) : -Infinity;
        sideLeast = Math.max(sideLeast, angle - room);
        sideMost = Math.min(sideMost, angle + room);
    }

    const tilted = most + pastEdge;
    framing.upright.least = least;
    framing.upright.most = tilted;
    framing.least = Math.max(least, sideLeast);
    framing.most = Math.min(tilted, sideMost);
}

/** Turns the line of sight the least that keeps the drawn car, at its
 *  attitude, inside the frame, allowing the requested tilt past its lower edge. The eye stays
 *  where it stands: the boom is never shorter than `readLeastBoom`, from
 *  where a look at the car's middle frames it whole, so turning the look
 *  is enough. The rig's
 *  look already lies within the ball camera's lowest and highest looks,
 *  so the turn passes them only where the car would otherwise leave the
 *  frame, and then by the least angle. Where a wall has pulled the eye in
 *  so close that no look frames the whole car, the look keeps the car
 *  within the top and bottom edges, or takes the middle of the looks
 *  those need. The look is a clamp of the rig's look between bounds that
 *  move with the car's image, so it never turns much faster than the
 *  rig's look or that image does. */
export function keepCarInFrame(
    input: CarEyeInput,
    { eye, target }: CarEyePlace,
    { pastEdge = 0 }: FrameKeep = {},
) {
    sight.subVectors(target, eye);
    heading.set(sight.x, 0, sight.z);
    if (heading.lengthSq() < 1e-12) return;
    heading.normalize();
    const look = Math.atan2(sight.y, Math.hypot(sight.x, sight.z));
    readFramingLooks(input, eye, heading, pastEdge);
    const { least, most } =
        framing.least <= framing.most ? framing : framing.upright;
    const wanted =
        least <= most ? MathUtils.clamp(look, least, most) : (least + most) / 2;
    if (wanted === look) return;
    sight
        .set(
            heading.x * Math.cos(wanted),
            Math.sin(wanted),
            heading.z * Math.cos(wanted),
        )
        .multiplyScalar(sightMetres);
    target.copy(eye).add(sight);
}

//  The eye's sweep from the car, as a spring arm's: a sphere of the margin
//  swept along the boom, stopped by the arena's fixed pieces. The net wall
//  and the car barrier above it are see-through, so the eye passes them.
//  ponytail: the engine's `measureCameraReach` is this sweep with its
//  margin and ground clearance, but takes no list of colliders to pass;
//  with one, this sweep goes.

/** The sphere the eye keeps clear of a wall, metres. */
const eyeMargin = 0.2;
/** Metres kept off the wall beyond the margin, the cast's own skin. */
const eyeSkin = 0.01;
const pieces = createQuery(ArenaPieceTrait);
const seeThrough: Entity[] = [];
const sweepWay = new Vector3();
const eyeSweep: CastShapeOptions = {
    shape: sphere({ radius: eyeMargin }),
    from: new Vector3(),
    direction: sweepWay,
    maxDistance: 0,
    bodyTypes: [RigidBodyType.Fixed],
    ignore: seeThrough,
};

/** The line `measureEyeReach` sweeps, from the car to the eye. */
export interface EyeSweep {
    from: Vector3Like;
    to: Vector3Like;
}

/** Metres from `from` toward `to` the eye may stand clear of the arena's
 *  walls, roof and floor: the whole way where nothing stands between. */
export function measureEyeReach(world: World, { from, to }: EyeSweep): number {
    sweepWay.set(to.x - from.x, to.y - from.y, to.z - from.z);
    const far = sweepWay.length();
    if (far < 1e-6) return far;
    sweepWay.divideScalar(far);
    seeThrough.length = 0;
    readEach(world, pieces, ([{ part }], piece) => {
        if (part === ArenaPart.NetWall || part === ArenaPart.CarBarrier)
            seeThrough.push(piece);
    });
    eyeSweep.from = from;
    eyeSweep.maxDistance = far;
    const hit = castShape(world, eyeSweep);
    return hit ? Math.max(0, hit.distance - eyeSkin) : far;
}

/** The boom's state from one frame to the next: what a wall changes, and the
 *  turn held for the ball. */
export interface CarEyeHold {
    /** Radians the boom is turned past its aim, as `lift` takes them. */
    lift: number;
    /** The turn the search chose last frame, which `lift` eases toward. */
    wanted: number;
    /** The boom's length, metres, Infinity where no wall shortens it. */
    arm: number;
    /** Radians the boom last turned up for the ball, null before the first
     *  frame, which takes the turn whole. */
    ballTurn: number | null;
    /** Whether that turn was still short of the one the ball asked. */
    isTurnBehind: boolean;
}

/** A boom's state before its first frame. */
export function createCarEyeHold(): CarEyeHold {
    return {
        lift: 0,
        wanted: 0,
        arm: Infinity,
        ballTurn: null,
        isTurnBehind: false,
    };
}

/** A boom shorter than this, metres, would put the eye's sphere inside the
 *  car: its half diagonal and the eye's margin. */
export const clearArm =
    Math.hypot(carSize[0] / 2, carSize[1] / 2, carSize[2] / 2) + eyeMargin;
/** The share of the boom a lift keeps where a wall shortens it: a boom
 *  pulled in to the car's own size frames the car's roof alone, so the eye
 *  rises over the car until the sweep keeps this much of it. */
const keptShare = 0.7;
/** Radians from the last turn within which the search moves to a turn
 *  that keeps the boom's share: past it, the eye holds a nearer turn that
 *  clears the car rather than jump across. */
const keptReach = MathUtils.degToRad(15);
/** Radians a step of the search for a lift that clears the car. */
const liftStep = MathUtils.degToRad(5);
/** The highest the lift stands the eye over the car, and the lowest
 *  under it, radians from level from the car: short of straight over or
 *  under it, where the view would turn over. */
const highestEye = MathUtils.degToRad(85);
/** The rates a second the lift and the boom ease back once a wall
 *  clears, as `damp` takes them. */
const liftBackRate = 4;
const armOutRate = 6;

/** What `settleCarEye` places the eye from, and the state it carries. */
export interface CarEyeSettle {
    input: CarEyeInput;
    place: CarEyePlace;
    hold: CarEyeHold;
    /** Whether walls and the roof pull the eye in. Off, the eye stands
     *  where the boom puts it, past a wall where the boom reaches there. */
    meetsWalls: boolean;
    deltaSeconds: number;
}

//  Written by each search: the reach the last placement read, and the
//  tilt past the car's lowest point it allows.
const searched = { reach: 0, pastEdge: 0 };

/** One pose the search tries: the boom turned `lift` past its aim. */
interface LiftTry {
    input: CarEyeInput;
    place: CarEyePlace;
    lift: number;
}

/** Places the eye at `lift` and writes its reach in `searched`. */
function tryLift(world: World, { input, place, lift }: LiftTry) {
    searched.pastEdge = placeCarEye({ ...input, lift }, place);
    searched.reach = measureEyeReach(world, { from: input.at, to: place.eye });
    return searched.reach;
}

/** What `findLift` searches from: the eye's input and the reach the boom
 *  must keep. */
interface LiftSearch {
    input: CarEyeInput;
    place: CarEyePlace;
    need: number;
    /** The reach a turn needs for a look to frame the whole car: the
     *  shortest boom that clears it and `readLeastBoom`. */
    frames: number;
    /** The turn the search chose last frame, radians. */
    last: number;
}

/** The lift the walls ask for, from the geometry alone so it holds still
 *  from frame to frame. 0 where the boom keeps `need`. Else, of the turns
 *  in 5° steps either way and the arc's two ends, the nearest to the last
 *  turn, `last`, that keeps `need`, where it lies within `keptReach` of
 *  it. Else the nearest from which a look frames the whole car, on the
 *  side of the car's height a lifted eye stands on, then the nearest that still clears it, and only where none does, the one
 *  that kept the most. The eye moves on from where it stood,
 *  so it never jumps from over the car to under it while the pose it holds
 *  stays clear of the car. */
function findLift(
    world: World,
    { input, place, need, frames, last }: LiftSearch,
) {
    if (tryLift(world, { input, place, lift: 0 }) >= need) return 0;
    const elevation = readElevation(input.at, place.eye);
    const mostUp = Math.max(0, highestEye - elevation);
    const mostDown = Math.max(0, highestEye + elevation);
    let kept = NaN;
    let framed = NaN;
    let cleared = NaN;
    let best = 0;
    let bestReach = searched.reach;
    //  The 5° steps, and the arc's two ends, which lie off the steps.
    const lowest = -Math.ceil(mostUp / liftStep);
    const highest = Math.ceil(mostDown / liftStep);
    for (let index = lowest; index <= highest; index++) {
        if (index === 0) continue;
        const lift = MathUtils.clamp(index * liftStep, -mostUp, mostDown);
        const reach = tryLift(world, { input, place, lift });
        const gap = Math.abs(lift - last);
        if (reach >= need && !(Math.abs(kept - last) <= gap)) kept = lift;
        //  A positive lift lowers the eye: the side it then stands on. An
        //  unlifted boom keeps no side.
        const isSameSide =
            last === 0 || elevation - lift > 0 === elevation - last > 0;
        if (reach >= frames && isSameSide && !(Math.abs(framed - last) <= gap))
            framed = lift;
        if (reach >= clearArm && !(Math.abs(cleared - last) <= gap))
            cleared = lift;
        if (reach > bestReach) {
            bestReach = reach;
            best = lift;
        }
    }
    //  A turn that keeps the share frames and clears the car too, so
    //  `framed` and `cleared` hold one wherever `kept` does.
    if (Math.abs(kept - last) <= keptReach) return kept;
    if (!Number.isNaN(framed)) return framed;
    if (!Number.isNaN(cleared)) return cleared;
    return best;
}

/** Places the eye as `placeCarEye` does, then, where it `meetsWalls`,
 *  keeps it out of the walls and the roof, as a spring arm does: the boom comes in at once and eases
 *  back out. Where a wall leaves less than `keptShare` of the boom, the
 *  boom first turns about the car, the eye over it, or under the roof
 *  below it, until the sweep keeps that share. It turns at once and eases
 *  back once the wall allows, never through a pose that would put the eye
 *  in the car. */
export function settleCarEye(
    world: World,
    { input: asked, place, hold, meetsWalls, deltaSeconds }: CarEyeSettle,
) {
    const input = {
        ...asked,
        ballTurn: holdBallTurn(asked, hold, deltaSeconds),
    };
    if (!meetsWalls) {
        const pastEdge = placeCarEye(input, place);
        //  Walls met again later start from the whole boom.
        hold.lift = 0;
        hold.wanted = 0;
        hold.arm = Infinity;
        keepCarInFrame(input, place, { pastEdge });
        return;
    }
    const { eye, target } = place;
    const { distance, height } = readBoom(input);
    const frames = Math.max(clearArm, readLeastBoom(input));
    const need = Math.max(frames, keptShare * Math.hypot(distance, height));
    const wanted = findLift(world, {
        input,
        place,
        need,
        frames,
        last: hold.wanted,
    });
    hold.wanted = wanted;
    const isFurther =
        Math.abs(wanted) > Math.abs(hold.lift) ||
        (wanted !== 0 && Math.sign(wanted) !== Math.sign(hold.lift));
    hold.lift = isFurther
        ? wanted
        : MathUtils.damp(hold.lift, wanted, liftBackRate, deltaSeconds);
    let reach = tryLift(world, { input, place, lift: hold.lift });
    //  An eased pose that would bring the eye closer than the car can be
    //  framed from takes the wanted one.
    if (reach < frames && hold.lift !== wanted) {
        hold.lift = wanted;
        reach = tryLift(world, { input, place, lift: wanted });
    }
    pivot.set(input.at.x, input.at.y, input.at.z);
    const boom = eye.distanceTo(pivot);
    hold.arm =
        reach < hold.arm
            ? reach
            : Math.max(
                  MathUtils.damp(hold.arm, reach, armOutRate, deltaSeconds),
                  Math.min(reach, frames),
              );
    if (hold.arm < boom) {
        sight.subVectors(target, eye);
        eye.lerpVectors(pivot, eye, hold.arm / boom);
        target.addVectors(eye, sight);
    }
    //  The last placement tried is the one the eye stands at.
    keepCarInFrame(input, place, { pastEdge: searched.pastEdge });
}
