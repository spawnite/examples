import {
    solveTwoBoneIk,
    type PosedModel,
    type PoseBone,
} from "@spawnite/engine";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import type { Point } from "../../views/woodwork";
import { folk, hand } from "../stand/folk";
import { landSeconds } from "./crate";
import { wrapTurn } from "./gait";

const up = new Vector3(0, 1, 0);
const one = new Vector3();
const point = new Vector3();
const other = new Vector3();
const pole = new Vector3();
const shoulders = new Vector3();
const forward = new Vector3();
const velocity = new Vector3();
const aim = new Vector3();
const turn = new Quaternion();
const tilt = new Quaternion();
const look = new Quaternion();
const local = new Matrix4();

/** The middle of the tray and the line between its two handles, in the
 *  tray's own space. Its far edge points to -z, away from the carrier. */
const middle = new Vector3(0, 1.29, -0.71);
const fromMiddle = new Matrix4().makeTranslation(0, -1.29, 0.71);
const fromHandles = new Matrix4().makeTranslation(0, -1.3, 0.52);
const handles = [
    { side: "L", at: new Vector3(-0.33, 1.3, -0.52) },
    { side: "R", at: new Vector3(0.33, 1.3, -0.52) },
] as const;

// How far the handles sit ahead of the shoulders and below them.
const reachAhead = 0.64;
const reachDown = 0.14;
// Hung on the back with its wells out and its wide edge at the shoulders.
const packSize = folk.body * 0.8;
const packTurn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.45);
const aboutFace = new Quaternion().setFromAxisAngle(up, Math.PI);

const takeSeconds = 0.17;
const stowSeconds = 0.24;
/** The last good leaves from a tray still in the hands. */
const restSeconds = 0.32;
const busySeconds = 0.3;
const reaches = 2;
/** One step of the springs. */
const springSeconds = 1 / 120;

interface Spring {
    at: Vector3;
    speed: Vector3;
    rest: Vector3;
}
function createSpring(): Spring {
    return { at: new Vector3(), speed: new Vector3(), rest: new Vector3() };
}
function advanceSpring(
    { at, speed, rest }: Spring,
    stiffness: number,
    damping: number,
    seconds: number,
) {
    speed.addScaledVector(
        point.subVectors(rest, at),
        stiffness * stiffness * seconds,
    );
    speed.multiplyScalar(Math.max(0, 1 - 2 * damping * stiffness * seconds));
    at.addScaledVector(speed, seconds);
}

export interface TrayFrame {
    feet: Vector3;
    /** The way the chest faces before it turns to any goods. */
    yaw: number;
    lean: Vector3;
    seconds: number;
    loaded: boolean;
    /** Leaves out the give and the swing, as after a jump or with motion reduced. */
    still: boolean;
}

/** A tray with some weight. It trails a turn, tips toward what it empties
 *  into and dips under what lands on it. The hands hold its handles. */
export function createTray() {
    const matrix = new Matrix4();
    const held = new Matrix4();
    const packed = new Matrix4();
    const tip = createSpring();
    const push = createSpring();
    const previous = new Vector3();
    const steady = new Vector3();
    const work = new Vector3();
    const dips: number[] = [];
    let started = false;
    let carry = -1;
    let emptySeconds = Infinity;
    let busy = 0;
    let giving = false;
    let pending = 0;
    let weight = 0;
    let trailing = 0;
    let trailingSpeed = 0;
    let lastYaw = 0;

    // The chest turns and bends to the work, and the face follows halfway.
    function turnTrunk(posed: PosedModel, { feet, yaw }: TrayFrame) {
        const waist = posed.bone("Abdomen");
        if (!waist || weight < 0.01) return yaw;
        const toward = Math.atan2(work.x - feet.x, work.z - feet.z);
        const angle =
            MathUtils.clamp(wrapTurn(toward - yaw), -0.45, 0.45) *
            weight *
            (giving ? 1 : 0.6);
        const head = posed.bone("Head");
        head?.readWorldRotation(look);
        point.copy(aim).multiplyScalar((giving ? 0.2 : 0.09) * weight);
        tilt.setFromUnitVectors(up, point.setY(1).normalize());
        turn.setFromAxisAngle(up, angle).premultiply(tilt);
        waist.setWorldRotation(waist.readWorldRotation(tilt).premultiply(turn));
        if (head)
            head.setWorldRotation(
                look.slerp(head.readWorldRotation(tilt), 0.5),
            );
        return yaw + angle;
    }

    function hang(yaw: number, lean: Vector3) {
        forward.set(Math.sin(yaw), 0, Math.cos(yaw));
        point.copy(shoulders).addScaledVector(forward, -0.37);
        point.y -= 0.34;
        turn.setFromAxisAngle(up, yaw).multiply(aboutFace).multiply(packTurn);
        tilt.setFromUnitVectors(up, one.copy(lean).setY(1).normalize());
        packed
            .compose(point, turn.premultiply(tilt), one.setScalar(packSize))
            .multiply(fromMiddle);
    }

    function hold(yaw: number) {
        forward.set(Math.sin(yaw), 0, Math.cos(yaw));
        point.copy(shoulders).addScaledVector(forward, reachAhead).add(push.at);
        point.y -= reachDown;
        turn.setFromAxisAngle(up, yaw).multiply(aboutFace);
        tilt.setFromUnitVectors(up, one.copy(tip.at).setY(1).normalize());
        held.compose(
            point,
            turn.premultiply(tilt),
            one.setScalar(hand),
        ).multiply(fromHandles);
    }

    // Around the elbow, between the back and the hands.
    function swing(share: number, yaw: number) {
        tilt.setFromRotationMatrix(local.extractRotation(packed));
        turn.setFromRotationMatrix(local.extractRotation(held));
        tilt.slerp(turn, share);
        point.copy(middle).applyMatrix4(packed);
        point.lerp(other.copy(middle).applyMatrix4(held), share);
        const arc = 4 * share * (1 - share);
        point.x += Math.cos(yaw) * 0.62 * arc;
        point.z -= Math.sin(yaw) * 0.62 * arc;
        point.y += 0.2 * arc;
        matrix
            .compose(
                point,
                tilt,
                one.setScalar(MathUtils.lerp(packSize, hand, share)),
            )
            .multiply(fromMiddle);
    }

    function give(frame: TrayFrame) {
        const { feet, seconds, still, yaw } = frame;
        if (started && seconds > 0)
            velocity.subVectors(feet, previous).setY(0).divideScalar(seconds);
        else velocity.setScalar(0);
        velocity.clampLength(0, 8);
        previous.copy(feet);
        if (still || !started) {
            steady.copy(velocity);
            for (const spring of [tip, push]) {
                spring.at.setScalar(0);
                spring.speed.setScalar(0);
            }
            weight = trailing = trailingSpeed = pending = busy = 0;
            dips.length = 0;
            lastYaw = yaw;
            started = true;
            return;
        }
        busy = Math.max(0, busy - seconds);
        weight = MathUtils.damp(weight, busy ? 1 : 0, 13, seconds);
        aim.subVectors(work, feet).setY(0);
        if (aim.lengthSq() > 0.01) aim.normalize();
        else aim.setScalar(0);
        // A good that leaves tips its edge down after it.
        tip.speed.addScaledVector(aim, 4.2 * pending);
        push.speed.addScaledVector(aim, 1.3 * pending);
        pending = 0;
        for (let index = dips.length - 1; index >= 0; index--) {
            dips[index] -= seconds;
            if (dips[index] > 0) continue;
            dips.splice(index, 1);
            push.speed.y -= 1.35;
            tip.speed.addScaledVector(aim, -1.2);
        }
        // Setting off or turning back, the load hangs behind for a moment.
        steady.lerp(velocity, MathUtils.damp(0, 1, 7, seconds));
        tip.rest.subVectors(steady, velocity).multiplyScalar(0.035);
        tip.rest.clampLength(0, 0.17);
        tip.rest.addScaledVector(aim, (giving ? 0.2 : -0.05) * weight);
        push.rest.copy(aim).multiplyScalar((giving ? 0.1 : 0.05) * weight);
        push.rest.y = giving ? -0.05 * weight : 0.03 * weight;
        trailing = MathUtils.clamp(
            trailing - wrapTurn(yaw - lastYaw),
            -0.42,
            0.42,
        );
        lastYaw = yaw;
        const steps = Math.min(30, Math.ceil(seconds / springSeconds));
        const step = Math.min(seconds, 0.25) / steps;
        for (let index = 0; index < steps; index++) {
            advanceSpring(tip, 19, 0.45, step);
            advanceSpring(push, 18, 0.55, step);
            trailingSpeed -= trailing * 15 * 15 * step;
            trailingSpeed *= Math.max(0, 1 - 2 * 0.6 * 15 * step);
            trailing += trailingSpeed * step;
        }
        tip.at.setY(0).clampLength(0, 0.42);
        push.at.clampLength(0, 0.2);
    }

    return {
        matrix,
        /** One good leaves the tray for `at`. */
        give(at: Point) {
            work.fromArray(at);
            busy = busySeconds;
            giving = true;
            pending++;
        },
        /** One good sets off from `at` for the tray. */
        catch(at: Point, delay = 0) {
            dips.push(landSeconds + delay);
            if (delay) return;
            work.fromArray(at);
            busy = busySeconds;
            giving = false;
        },
        /** Whether goods can still leave from it. */
        isHeld: () => carry === 1,
        /** Places the tray and its carrier's trunk and arms. False for a
         *  body without shoulders. */
        advance(posed: PosedModel, frame: TrayFrame) {
            const { loaded, seconds, still } = frame;
            const left = posed.bone("UpperArm.L");
            const right = posed.bone("UpperArm.R");
            if (!left || !right) return false;
            give(frame);
            const yaw = turnTrunk(posed, frame);
            left.readWorldPosition(shoulders);
            shoulders.lerp(right.readWorldPosition(point), 0.5);
            emptySeconds = loaded ? 0 : emptySeconds + seconds;
            if (carry < 0 || still) carry = loaded ? 1 : 0;
            else if (loaded) carry = Math.min(1, carry + seconds / takeSeconds);
            else
                carry = Math.max(
                    0,
                    carry -
                        MathUtils.clamp(
                            emptySeconds - restSeconds,
                            0,
                            seconds,
                        ) /
                            stowSeconds,
                );
            const share = MathUtils.smoothstep(carry, 0, 1);
            if (share < 1) hang(yaw, frame.lean);
            if (share > 0) hold(yaw + trailing);
            if (share === 1) matrix.copy(held);
            else if (share === 0) matrix.copy(packed);
            else swing(share, yaw);
            const grasp = MathUtils.smoothstep(carry, 0.55, 1);
            if (grasp > 0) holdHandles(posed, { grasp, yaw });
            return true;
        },
    };

    function holdHandles(
        posed: PosedModel,
        { grasp, yaw }: { grasp: number; yaw: number },
    ) {
        for (const { side, at } of handles) {
            const chain = readArm(posed, side);
            if (!chain) continue;
            chain.root.readWorldPosition(pole);
            // Elbows down and a little out.
            const out = side === "L" ? 0.35 : -0.35;
            pole.x += Math.cos(yaw) * out;
            pole.z -= Math.sin(yaw) * out;
            pole.y -= 0.6;
            point.copy(at).applyMatrix4(matrix);
            // The stout limbs stretch as they bend, so the first reach ends
            // a finger short and the second closes it.
            for (let pass = 0; pass < reaches; pass++)
                solveTwoBoneIk({
                    ...chain,
                    target: point,
                    pole,
                    weight: grasp,
                });
        }
    }
}

function readArm(posed: PosedModel, side: "L" | "R") {
    const root: PoseBone | undefined = posed.bone(`UpperArm.${side}`);
    const elbow = posed.bone(`LowerArm.${side}`);
    const tip = posed.bone(`Middle2.${side}`);
    return root && elbow && tip ? { root, middle: elbow, tip } : undefined;
}
