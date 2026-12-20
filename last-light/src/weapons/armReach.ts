import {
    Bone,
    Euler,
    MathUtils,
    Matrix4,
    Quaternion,
    Vector3,
    type Object3D,
} from "three";

//  The two-bone reach the game's arms lay over the engine's pose after it,
//  through a gun's action, its draw and stow: the shoulder turned so the elbow bends toward a pole and the wrist
//  lands on its target, then the forearm rolled onto the elbow's hinge.
//  ponytail: the view's own reach while the engine places no item from an
//  action's clip. The engine's hand stage could own this once it places the item.

//  Written in place on each call.
const shoulderAt = new Vector3();
const elbowAt = new Vector3();
const wristAt = new Vector3();
const toTarget = new Vector3();
const bendWay = new Vector3();
const elbowWanted = new Vector3();
const from = new Vector3();
const to = new Vector3();
const delta = new Quaternion();
const parentTurn = new Quaternion();
const parentPlace = new Vector3();
const parentScale = new Vector3();

/** Brings the world matrices from `top` down to `tip`, a node under it, up
 *  to date from `top`'s parent's, and nothing beside that chain. */
function updateChainDown(top: Object3D, tip: Object3D) {
    if (tip !== top && tip.parent) updateChainDown(top, tip.parent);
    tip.updateWorldMatrix(false, false, true);
}

/** Turns `bone` by `turn`, a turn in the world, whose parent's world matrix
 *  is up to date, and brings the chain from it down to `tip` up to date. */
export function turnInWorld(bone: Bone, turn: Quaternion, tip: Object3D) {
    if (bone.parent)
        bone.parent.matrixWorld.decompose(parentPlace, parentTurn, parentScale);
    else parentTurn.identity();
    parentTurn.normalize();
    bone.quaternion.premultiply(parentTurn).premultiply(turn);
    bone.quaternion.premultiply(parentTurn.invert()).normalize();
    updateChainDown(bone, tip);
}

/** Takes from `way` its part along the unit `line`, and normalizes what is
 *  left; says whether anything was left to normalize. */
function normalizeBendDirection(way: Vector3, line: Vector3) {
    way.addScaledVector(line, -way.dot(line));
    if (way.lengthSq() < 1e-8) return false;
    way.normalize();
    return true;
}

/** An arm's three bones, the point its wrist reaches for, and the way in
 *  the world its elbow points, as Unity's hint and Unreal's pole set it. */
export interface ArmReachOptions {
    upper: Bone;
    lower: Bone;
    hand: Bone;
    target: Vector3;
    pole: Vector3;
}

/** Bends the arm so the wrist lands on its target, or reaches straight at
 *  it past the arm's length: a two-bone IK, the elbow placed by the law of
 *  cosines in the plane of the target and the pole. */
export function reachArm({
    upper,
    lower,
    hand,
    target,
    pole,
}: ArmReachOptions) {
    //  The arm's chain alone, from the scene down: what the reach reads.
    hand.updateWorldMatrix(true, false);
    shoulderAt.setFromMatrixPosition(upper.matrixWorld);
    elbowAt.setFromMatrixPosition(lower.matrixWorld);
    wristAt.setFromMatrixPosition(hand.matrixWorld);
    const upperLength = elbowAt.distanceTo(shoulderAt);
    const lowerLength = wristAt.distanceTo(elbowAt);
    toTarget.subVectors(target, shoulderAt);
    const reach = MathUtils.clamp(
        toTarget.length(),
        1e-4,
        upperLength + lowerLength - 1e-4,
    );
    toTarget.normalize();
    //  The way the elbow bends out: the pole's part across the reach, else
    //  the elbow's own, else any way across it, for a straight arm reaching
    //  along its pole.
    normalizeBendDirection(bendWay.copy(pole), toTarget) ||
        normalizeBendDirection(
            bendWay.subVectors(elbowAt, shoulderAt),
            toTarget,
        ) ||
        normalizeBendDirection(bendWay.set(1, 0, 0), toTarget) ||
        normalizeBendDirection(bendWay.set(0, 1, 0), toTarget);
    const cosShoulder = MathUtils.clamp(
        (upperLength ** 2 + reach ** 2 - lowerLength ** 2) /
            (2 * upperLength * reach),
        -1,
        1,
    );
    elbowWanted
        .copy(shoulderAt)
        .addScaledVector(toTarget, upperLength * cosShoulder)
        .addScaledVector(
            bendWay,
            upperLength * Math.sqrt(1 - cosShoulder ** 2),
        );
    from.subVectors(elbowAt, shoulderAt).normalize();
    to.subVectors(elbowWanted, shoulderAt).normalize();
    turnInWorld(upper, delta.setFromUnitVectors(from, to), hand);
    elbowAt.setFromMatrixPosition(lower.matrixWorld);
    wristAt.setFromMatrixPosition(hand.matrixWorld);
    from.subVectors(wristAt, elbowAt).normalize();
    to.copy(shoulderAt)
        .addScaledVector(toTarget, reach)
        .sub(elbowAt)
        .normalize();
    turnInWorld(lower, delta.setFromUnitVectors(from, to), hand);
}

/** The way an arm's elbow bends about, in the root's axes in the bind pose:
 *  across the arm, so the forearm folds toward the front, the axis a turn of
 *  the forearm by a positive angle folds it about. `upperBind` is the upper
 *  arm's turn there, `lowerAt` the forearm's place under the upper arm, and
 *  `leftSign` +1 where the body faces the root's +z. */
export function readElbowHinge(
    out: Vector3,
    upperBind: Quaternion,
    lowerAt: Vector3,
    leftSign: number,
) {
    const along = hingeAlong
        .copy(lowerAt)
        .normalize()
        .applyQuaternion(upperBind);
    return out.crossVectors(along, hingeAhead.set(0, 0, leftSign)).normalize();
}

/** What `turnElbowToHinge` takes: the arm's bones, the point its wrist
 *  reached for, and the elbow's hinge in each bone's own axes. */
export interface ElbowHingeOptions {
    upper: Bone;
    lower: Bone;
    hand: Bone;
    target: Vector3;
    upperHinge: Vector3;
    lowerHinge: Vector3;
}

/** Rolls an arm `reachArm` bent so its elbow folds about its own hinge: the
 *  upper arm about its length until its hinge stands across the bend, then
 *  the forearm back onto the wrist's target and about its length the same
 *  way. A reach turns each bone the shortest way, which leaves its roll to
 *  chance; a deep fold behind the body then wraps the skin at the shoulder
 *  and the elbow, as Unity's and Unreal's two-bone IK keep a hint for. */
export function turnElbowToHinge({
    upper,
    lower,
    hand,
    target,
    upperHinge,
    lowerHinge,
}: ElbowHingeOptions) {
    hand.updateWorldMatrix(true, false);
    shoulderAt.setFromMatrixPosition(upper.matrixWorld);
    elbowAt.setFromMatrixPosition(lower.matrixWorld);
    toTarget.subVectors(target, elbowAt);
    from.subVectors(elbowAt, shoulderAt).normalize();
    bendWay.crossVectors(from, toTarget);
    if (bendWay.lengthSq() < 1e-8) return;
    bendWay.normalize();
    rollToHinge(upper, from, upperHinge, hand);
    //  The forearm back onto the target, then rolled the same way.
    elbowAt.setFromMatrixPosition(lower.matrixWorld);
    wristAt.setFromMatrixPosition(hand.matrixWorld);
    from.subVectors(wristAt, elbowAt).normalize();
    to.subVectors(target, elbowAt).normalize();
    turnInWorld(lower, delta.setFromUnitVectors(from, to), hand);
    rollToHinge(lower, to, lowerHinge, hand);
}

/** Turns `bone` about `along`, its own length in the world, until its
 *  `hinge`, in its own axes, stands along `bendWay` across it. */
function rollToHinge(
    bone: Bone,
    along: Vector3,
    hinge: Vector3,
    tip: Object3D,
) {
    bone.matrixWorld.decompose(parentPlace, hingeTurn, parentScale);
    hingeNow.copy(hinge).applyQuaternion(hingeTurn);
    hingeNow.addScaledVector(along, -hingeNow.dot(along));
    hingeWanted.copy(bendWay).addScaledVector(along, -bendWay.dot(along));
    if (hingeNow.lengthSq() < 1e-8 || hingeWanted.lengthSq() < 1e-8) return;
    hingeNow.normalize();
    hingeWanted.normalize();
    const angle = Math.atan2(
        hingeAlong.crossVectors(hingeNow, hingeWanted).dot(along),
        hingeNow.dot(hingeWanted),
    );
    turnInWorld(bone, delta.setFromAxisAngle(along, angle), tip);
}

//  Written in place on each call.
const hingeAlong = new Vector3();
const hingeAhead = new Vector3();
const hingeNow = new Vector3();
const hingeWanted = new Vector3();
const hingeTurn = new Quaternion();

/** What `splitForearmTwist` takes: the arm's bones, each bone's turn in
 *  the bind pose in the root's axes, the root's turn in the world, the
 *  arm's outward line in the root's axes in the bind pose, the sign that
 *  makes a turn about that line the table's `twistOutRadians`, and the
 *  forearm's twist range in radians. */
export interface ForearmTwistOptions {
    upper: Bone;
    lower: Bone;
    hand: Bone;
    upperBind: Quaternion;
    lowerBind: Quaternion;
    handBind: Quaternion;
    rootTurn: Quaternion;
    outward: Vector3;
    twistSign: number;
    range: readonly [number, number];
    /** Whether a twist past the range stops at the end nearest it, read
     *  a whole turn either way, rather than the end the half-turn reading
     *  lands nearest: the loading hand's, whose keyed path stays clear of
     *  the far side's middle, where either reading jumps. */
    isNearestTurn?: boolean;
}

//  Written in place on each call.
const twistAxis = new Vector3();
const twistUp = new Vector3();
const twistSide = new Vector3();
const twistLine = new Vector3();
const turnedUp = new Vector3();
const turnedSide = new Vector3();
const handWorld = new Quaternion();
const boneTurn = new Quaternion();
const upperDelta = new Quaternion();
const lowerDelta = new Quaternion();
const handDelta = new Quaternion();
const relative = new Quaternion();
const unrolled = new Quaternion();
const roll = new Quaternion();

/** `turn`'s part about `twistAxis`, as a swing and a twist split it: the
 *  forearm's twist as the joint table reads it, its side swing first,
 *  which the elbow's hinge keeps near none. */
function readForearmTwist(turn: Quaternion) {
    const along =
        turn.x * twistAxis.x + turn.y * twistAxis.y + turn.z * twistAxis.z;
    const angle = 2 * Math.atan2(along, turn.w);
    return angle > Math.PI
        ? angle - 2 * Math.PI
        : angle < -Math.PI
          ? angle + 2 * Math.PI
          : angle;
}

/** `turn`'s twist about `twistAxis` as the joint table reads a wrist's:
 *  the first of its turns in the order twist, bend, side, in the frame of
 *  the axis, `twistUp` and `twistSide`. */
function readTwist(turn: Quaternion) {
    turnedUp.copy(twistUp).applyQuaternion(turn);
    turnedSide.copy(twistSide).applyQuaternion(turn);
    return Math.atan2(twistSide.dot(turnedUp), twistSide.dot(turnedSide));
}

/** The roll about `twistAxis` that leaves `turn` with no twist as the
 *  table reads it, found in a few steps from none. */
function readUntwist(turn: Quaternion) {
    let angle = 0;
    for (let step = 0; step < 6; step++) {
        unrolled.copy(roll.setFromAxisAngle(twistAxis, -angle)).multiply(turn);
        const left = readTwist(unrolled);
        angle += left;
        if (Math.abs(left) < 1e-5) break;
    }
    return angle;
}

/** The turn from `bone`'s bind to its turn now, in the world, into `out`. */
function readBindDelta(
    out: Quaternion,
    bone: Bone,
    bind: Quaternion,
    rootTurn: Quaternion,
) {
    bone.matrixWorld.decompose(parentPlace, boneTurn, parentScale);
    out.copy(rootTurn).multiply(bind).invert();
    return out.premultiply(boneTurn.normalize());
}

/** `angle` clamped into `range`, read as whichever of it and its whole
 *  turns stands nearest the range: an angle read in the half turn either
 *  way wraps on its far side, and a plain clamp then jumps across the
 *  range from one frame to the next. */
function clampTurn(angle: number, range: readonly [number, number]) {
    let wanted = MathUtils.clamp(angle, range[0], range[1]);
    for (const whole of [-2 * Math.PI, 2 * Math.PI]) {
        const turned = MathUtils.clamp(angle + whole, range[0], range[1]);
        if (Math.abs(turned - angle - whole) < Math.abs(wanted - angle))
            wanted = turned;
    }
    return wanted;
}

/** Moves the hand's twist about the forearm into the forearm, up to the
 *  forearm's own range, and leaves the hand's turn in the world as it
 *  was: the forearm turns the palm over and the wrist keeps what is left,
 *  as a real forearm does, where a reach and a set hand turn would put
 *  the whole roll in the wrist. Reads the bones' world matrices as the
 *  reach and the hand's turn left them. */
export function splitForearmTwist({
    upper,
    lower,
    hand,
    upperBind,
    lowerBind,
    handBind,
    rootTurn,
    outward,
    twistSign,
    range,
    isNearestTurn = false,
}: ForearmTwistOptions) {
    hand.updateWorldMatrix(true, false);
    readBindDelta(upperDelta, upper, upperBind, rootTurn);
    readBindDelta(lowerDelta, lower, lowerBind, rootTurn);
    readBindDelta(handDelta, hand, handBind, rootTurn);
    //  Both twists about the arm's line as the bind pose lays it, where
    //  the upper arm, the forearm and the hand stand in one line, in the
    //  frame the table reads them in.
    twistAxis.copy(outward).applyQuaternion(rootTurn).normalize();
    twistUp.set(0, 1, 0).applyQuaternion(rootTurn);
    twistUp.addScaledVector(twistAxis, -twistUp.dot(twistAxis)).normalize();
    twistSide.crossVectors(twistAxis, twistUp);
    const handTwist = readUntwist(
        relative.copy(lowerDelta).invert().multiply(handDelta),
    );
    const now =
        twistSign *
        readForearmTwist(
            relative.copy(upperDelta).invert().multiply(lowerDelta),
        );
    const total = now + twistSign * handTwist;
    const wanted = isNearestTurn
        ? clampTurn(total, range)
        : MathUtils.clamp(total, range[0], range[1]);
    const turn = twistSign * (wanted - now);
    if (Math.abs(turn) < 1e-5) return;
    hand.matrixWorld.decompose(parentPlace, handWorld, parentScale);
    handWorld.normalize();
    elbowAt.setFromMatrixPosition(lower.matrixWorld);
    wristAt.setFromMatrixPosition(hand.matrixWorld);
    twistLine.subVectors(wristAt, elbowAt).normalize();
    turnInWorld(lower, delta.setFromAxisAngle(twistLine, turn), hand);
    lower.matrixWorld.decompose(parentPlace, boneTurn, parentScale);
    hand.quaternion.copy(boneTurn.normalize().invert().multiply(handWorld));
    hand.updateWorldMatrix(false, false);
}

/** The left wrist's rows of the joint table (jointRanges.ts in
 *  packages/schema): its twist about the forearm's line, its bend forward
 *  and its bend down, in degrees, in the order the table reads them. */
const leftWristRanges = [
    [-15, 15],
    [-35, 25],
    [-70, 80],
] as const;
/** The table's frame for the left wrist, its twist axis first, in the VRM
 *  frame: x his left, y up and z ahead. It turns the rows' axes, -y and
 *  -z, onto y and z, so it is its own inverse. */
const wristFrame = new Matrix4().makeBasis(
    new Vector3(1, 0, 0),
    new Vector3(0, -1, 0),
    new Vector3(0, 0, -1),
);
const wristTurn = new Matrix4();
const wristAngles = new Euler();
const vrmFrame = new Quaternion();
const vrmFrameInverse = new Quaternion();
const halfTurnUp = new Quaternion(0, 1, 0, 0);
const wristNow = [0, 0, 0];
const wristOther = [0, 0, 0];

/** How near none the terms off the wrist's locked middle angle stand
 *  before the first and last angles read only as a sum, as the table's
 *  own reader takes it. */
const wristLockTerms = 2e-6;

/** `degrees` wrapped into -180 to 180. */
const wrapDegrees = (degrees: number) =>
    ((((degrees + 180) % 360) + 360) % 360) - 180;

/** The degrees `angles` lie past `ranges`, summed, each read a whole turn
 *  either way. */
function readPast(angles: readonly number[]) {
    let past = 0;
    angles.forEach((angle, slot) => {
        const [low, high] = leftWristRanges[slot];
        let least = Infinity;
        for (const shifted of [angle, angle - 360, angle + 360])
            least = Math.min(least, Math.max(low - shifted, shifted - high, 0));
        past += least;
    });
    return past;
}

/** `angle` within `low` to `high`, read a whole turn either way, or the
 *  nearer end. */
function clampDegrees(angle: number, low: number, high: number) {
    for (const shifted of [angle, angle - 360, angle + 360])
        if (shifted >= low && shifted <= high) return shifted;
    const toLow = Math.abs(((((angle - low + 180) % 360) + 360) % 360) - 180);
    const toHigh = Math.abs(((((angle - high + 180) % 360) + 360) % 360) - 180);
    return toLow <= toHigh ? low : high;
}

/** What `clampLeftWrist` takes: the left arm's forearm and hand with their
 *  binds, the root's turn, and `leftSign`, +1 where the body faces the
 *  root's +z. */
export interface WristClampOptions {
    lower: Bone;
    hand: Bone;
    lowerBind: Quaternion;
    handBind: Quaternion;
    rootTurn: Quaternion;
    leftSign: number;
}

/** Clamps the left hand's turn on its forearm into the joint table, each
 *  angle to the nearer end of its range, as the engine's two-bone reach
 *  clamps a hand: a hand turned between two keys can bend past its wrist
 *  on the way, where the keys themselves do not. Reads the
 *  bones' world matrices as the reach and the twist split left them.
 *  ponytail: the table's own clamp is the schema's `clampJointTurn`,
 *  which no package exports to a game. Moving the keeper's actions
 *  onto the engine's stack would use its clamp. */
export function clampLeftWrist({
    lower,
    hand,
    lowerBind,
    handBind,
    rootTurn,
    leftSign,
}: WristClampOptions) {
    hand.updateWorldMatrix(true, false);
    readBindDelta(lowerDelta, lower, lowerBind, rootTurn);
    readBindDelta(handDelta, hand, handBind, rootTurn);
    //  The VRM frame in the world: the root's turn, turned half round
    //  where the body faces the root's -z.
    vrmFrame.copy(rootTurn);
    if (leftSign < 0) vrmFrame.multiply(halfTurnUp);
    vrmFrameInverse.copy(vrmFrame).invert();
    //  The hand's turn on the forearm, in the VRM frame.
    relative
        .copy(lowerDelta)
        .invert()
        .multiply(handDelta)
        .premultiply(vrmFrameInverse)
        .multiply(vrmFrame);
    wristTurn
        .makeRotationFromQuaternion(relative)
        .premultiply(wristFrame)
        .multiply(wristFrame);
    const m = wristTurn.elements;
    //  Read as the table reads a turn: about z, then y, then x.
    const sinMiddle = MathUtils.clamp(-m[2], -1, 1);
    wristNow[1] = MathUtils.radToDeg(Math.asin(sinMiddle));
    let reading = wristNow;
    if (Math.hypot(m[6], m[10]) < wristLockTerms) {
        //  At a locked middle angle the first and last read only as their
        //  sum or difference: of the splits that make it, take the one
        //  nearest the ranges, as the table's own reader does.
        const combined = MathUtils.radToDeg(Math.atan2(-m[4], m[5]));
        const lockSign = sinMiddle > 0 ? 1 : -1;
        let least = Infinity;
        for (let first = -180; first < 180; first += 0.5) {
            wristOther[0] = first;
            wristOther[1] = wristNow[1];
            wristOther[2] = wrapDegrees(combined + lockSign * first);
            const past = readPast(wristOther);
            if (past < least) {
                least = past;
                wristNow[0] = wristOther[0];
                wristNow[2] = wristOther[2];
            }
        }
    } else {
        wristNow[0] = MathUtils.radToDeg(Math.atan2(m[6], m[10]));
        wristNow[2] = MathUtils.radToDeg(Math.atan2(m[1], m[0]));
        wristOther[0] = wristNow[0] + 180;
        wristOther[1] = 180 - wristNow[1];
        wristOther[2] = wristNow[2] + 180;
        if (readPast(wristOther) < readPast(wristNow)) reading = wristOther;
    }
    if (readPast(reading) === 0) return;
    const [twist, forward, down] = reading.map((angle, slot) => {
        const [low, high] = leftWristRanges[slot];
        return MathUtils.degToRad(clampDegrees(angle, low, high));
    });
    wristAngles.set(twist, forward, down, "ZYX");
    wristTurn
        .makeRotationFromEuler(wristAngles)
        .premultiply(wristFrame)
        .multiply(wristFrame);
    relative.setFromRotationMatrix(wristTurn);
    //  Back into the world from the VRM frame, onto the forearm's turn.
    relative.premultiply(vrmFrame).multiply(vrmFrameInverse);
    handWorld
        .copy(lowerDelta)
        .multiply(relative)
        .multiply(rootTurn)
        .multiply(handBind);
    lower.matrixWorld.decompose(parentPlace, boneTurn, parentScale);
    hand.quaternion.copy(boneTurn.normalize().invert().multiply(handWorld));
    hand.updateWorldMatrix(false, false);
}
