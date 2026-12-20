import {
    Color,
    MathUtils,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    PlaneGeometry,
    Quaternion,
    Vector3,
    type ColorRepresentation,
    type Object3D,
} from "three";
import {
    abs,
    float,
    length,
    materialEmissive,
    max,
    mix,
    positionLocal,
    smoothstep,
    vec3,
} from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import type { CarModelParts, CarSuspension } from "./CarModel";
import { tailLampGlow } from "./carFinish";

/** How bright a throat glows at full thrust, as the file's emissive
 *  strength does. */
export const throatGlow = 2;

// The buggy's lift exit sits flush in its belly. Draw the skid plate
// in the exit's existing draw, with two pressed ribs and a metal bezel.
// Only the original 5 cm radius lights up on lift.
const plate = new PlaneGeometry(0.42, 0.4)
    .rotateX(Math.PI / 2)
    .translate(0, -0.006, 0);

function makeLiftPlate(source: MeshStandardMaterial) {
    const material = new MeshStandardNodeMaterial({
        name: source.name,
        emissive: source.emissive,
        roughness: 0.58,
        metalness: 0.28,
    });
    plateNodes ??= makePlateNodes();
    material.colorNode = plateNodes.color;
    material.emissiveNode = plateNodes.emissive;
    return material;
}

//  One set of nodes serves every plate, lit by its own emissive, as
//  carPaint.ts explains.
let plateNodes: ReturnType<typeof makePlateNodes> | undefined;

function makePlateNodes() {
    const p = abs(positionLocal.xz);
    const radius = length(p);
    const rib = abs(p.x.sub(0.135)).add(max(p.y.sub(0.145), 0));
    const rim = max(p.x.sub(0.01), p.y);
    const recess = max(
        smoothstep(0.185, 0.19, rim),
        float(1).sub(smoothstep(0.072, 0.077, radius)),
    );
    const steel = mix(vec3(0.27, 0.3, 0.34), vec3(0.065, 0.075, 0.09), recess);
    const raised = max(
        float(1).sub(smoothstep(0.008, 0.017, rib)),
        float(1).sub(smoothstep(0.004, 0.008, abs(radius.sub(0.06)))),
    );
    const cap = float(1).sub(smoothstep(0.045, 0.05, radius));
    return {
        color: mix(mix(steel, vec3(0.68), raised), vec3(0.42, 0.45, 0.5), cap),
        emissive: materialEmissive.mul(cap),
    };
}

/** Gives one car its own copy of each glow material under an exit, dark
 *  until `lightThroats` lights it, and returns the copies. Each remembers
 *  the file's glow colour, which `paintThroats` puts back. */
export function ownThroats(exit: Object3D, hasPlate = false) {
    const made: (MeshStandardMaterial | MeshStandardNodeMaterial)[] = [];
    exit.traverse((item) => {
        if (
            !(item instanceof Mesh) ||
            !(item.material instanceof MeshStandardMaterial) ||
            item.material.name !== "glow"
        )
            return;
        const glow = hasPlate
            ? makeLiftPlate(item.material)
            : item.material.clone();
        if (hasPlate) item.geometry = plate;
        glow.userData.fileEmissive = item.material.emissive.clone();
        glow.emissiveIntensity = 0;
        item.material = glow;
        made.push(glow);
    });
    return made;
}

/** Colours a car's throats, or gives them back the file's colour when
 *  `colour` is undefined. Their brightness stays as the thrust left it. */
export function paintThroats(
    parts: CarModelParts,
    colour: ColorRepresentation | undefined,
) {
    for (const glow of [...parts.throats.booster, ...parts.throats.thruster])
        if (colour === undefined) {
            const file: unknown = glow.userData.fileEmissive;
            if (file instanceof Color) glow.emissive.copy(file);
        } else glow.emissive.set(colour);
}

/** Lights each exit's throat by its thrust, 0 to 1, so an idle car's
 *  exhaust is a dark pipe. */
export function lightThroats(
    parts: CarModelParts,
    { boost, lift }: { boost: number; lift: number },
) {
    for (const glow of parts.throats.booster)
        glow.emissiveIntensity = throatGlow * MathUtils.clamp(boost, 0, 1);
    for (const glow of parts.throats.thruster)
        glow.emissiveIntensity = throatGlow * MathUtils.clamp(lift, 0, 1);
}

//  A tail lamp is a running bar inside a smoked lens. Braking raises the
//  bar to the full glow and lights the lens round it a step lower, so the
//  lamp grows brighter by its lit area and keeps a bright core: a red
//  driven past the tone curve's shoulder draws coral, measured at 1.92 at
//  the chase camera.

/** The running bar's glow at rest, as a share of its glow under full
 *  braking. */
export const runningLampShare = 0.6;

/** The brake lens's glow under full braking, as a share of the bar's. */
export const brakeLensShare = 0.65;

/** The tail lamps' materials: the running bar, lit at rest, and the brake
 *  lens round it, dark until the car brakes. */
const tailLampNames = new Set(["lampRed", "lampBrake"]);

/** Gives one car its own copy of its tail lamps' materials, as they glow at
 *  rest under a full glow of `glow`, and returns the copies. The file's
 *  copies stay shared by every car, so one car's braking never lights
 *  another's lamps. */
export function ownTailLamps(
    car: Object3D,
    glow = tailLampGlow,
): MeshStandardMaterial[] {
    const own = new Map<MeshStandardMaterial, MeshStandardMaterial>();
    car.traverse((item) => {
        if (
            !(item instanceof Mesh) ||
            !(item.material instanceof MeshStandardMaterial) ||
            !tailLampNames.has(item.material.name)
        )
            return;
        let lamp = own.get(item.material);
        if (!lamp) {
            lamp = item.material.clone();
            own.set(item.material, lamp);
        }
        item.material = lamp;
    });
    const lamps = [...own.values()];
    lightTailLamps({ tailLamps: lamps, tailLampGlow: glow }, 0);
    return lamps;
}

/** Lights a car's tail lamps by its braking, 0 to 1: the bar from its
 *  running glow to the full glow and the lens round it from dark to a
 *  step below the bar, all in the lamps' own red. */
export function lightTailLamps(
    parts: Pick<CarModelParts, "tailLamps" | "tailLampGlow">,
    braking: number,
) {
    const share = MathUtils.clamp(braking, 0, 1);
    const glow = parts.tailLampGlow;
    for (const lamp of parts.tailLamps)
        lamp.emissiveIntensity =
            lamp.name === "lampBrake"
                ? glow * brakeLensShare * share
                : glow * (runningLampShare + (1 - runningLampShare) * share);
}

const corner = new Vector3();
const axle = new Vector3();

/** A wheel's rolling radius, in its car's metres: the farthest any of its
 *  vertices reaches from its axle, the node's x axis through its origin.
 *  It reads in the parent's frame, so the node's own scale counts. */
export function rollingRadius(wheel: Object3D): number {
    let reach = 0;
    wheel.updateMatrixWorld(true);
    const toCar = wheel.parent
        ? wheel.parent.matrixWorld.clone().invert()
        : new Matrix4();
    axle.set(1, 0, 0).applyQuaternion(wheel.quaternion);
    wheel.traverse((item) => {
        if (!(item instanceof Mesh)) return;
        const position = item.geometry.getAttribute("position");
        for (let index = 0; index < position.count; index++) {
            corner
                .fromBufferAttribute(position, index)
                .applyMatrix4(item.matrixWorld)
                .applyMatrix4(toCar)
                .sub(wheel.position);
            corner.addScaledVector(axle, -corner.dot(axle));
            reach = Math.max(reach, corner.length());
        }
    });
    return reach;
}

/** How far apart the two tyres of an axle may be, metres. */
const tyreTolerance = 0.003;

/** The rolling radius each axle's pair of tyres shares, refusing a set
 *  where one has no tyre or a pair differs, since both wheels of an axle
 *  spin at one rate. */
export function axleRadii(wheels: CarModelParts["wheels"]): {
    front: number;
    rear: number;
} {
    const radius = (name: keyof CarModelParts["wheels"]) => {
        const found = rollingRadius(wheels[name]);
        if (!Number.isFinite(found) || found <= 0)
            throw new Error(`the car's ${name} wheel has no tyre`);
        return found;
    };
    const pair = (axle: string, left: number, right: number) => {
        if (Math.abs(left - right) > tyreTolerance)
            throw new Error(`the car's ${axle} tyres differ`);
        return left;
    };
    return {
        front: pair("front", radius("frontLeft"), radius("frontRight")),
        rear: pair("rear", radius("rearLeft"), radius("rearRight")),
    };
}

/** How far the wheels have turned and hang. */
export interface WheelTurnOptions {
    /** Metres the car has rolled forward, from which each axle spins by
     *  its own tyres' radius. */
    rolled: number;
    /** Metres the rear axle has rolled, where its tyres spin on the sand.
     *  Left out, `rolled`. */
    rolledRear?: number;
    /** Radians of the front pair about the up axis, left positive. */
    steerRadians?: number;
    /** Metres each wheel hangs below where the model holds it, front
     *  left, front right, rear left, rear right: the sprung car's travel.
     *  Left out, every wheel stands where the model holds it. */
    drops?: readonly number[];
}

/** Turns the wheels about their axles by the distance rolled and the
 *  front pair about the up axis, and hangs each wheel by its drop, with
 *  each axle's arms and coils following where the model has them. */
export function turnWheels(
    parts: CarModelParts,
    { rolled, rolledRear = rolled, steerRadians = 0, drops }: WheelTurnOptions,
) {
    const { frontLeft, frontRight, rearLeft, rearRight } = parts.wheels;
    const { front, rear } = parts.wheelRadii;
    //  Rolling forward along -z turns the top of the wheel forward: a
    //  negative turn about +x.
    frontLeft.rotation.set(-rolled / front, steerRadians, 0, "YXZ");
    frontRight.rotation.set(-rolled / front, steerRadians, 0, "YXZ");
    rearLeft.rotation.set(-rolledRear / rear, 0, 0);
    rearRight.rotation.set(-rolledRear / rear, 0, 0);
    const hang = (index: number) => readHang(parts, drops?.[index]);
    const frontHangs = [hang(0), hang(1)] as const;
    const rearHangs = [hang(2), hang(3)] as const;
    hangWheel(frontLeft, frontHangs[0]);
    hangWheel(frontRight, frontHangs[1]);
    hangWheel(rearLeft, rearHangs[0]);
    hangWheel(rearRight, rearHangs[1]);
    hangAxle(parts.suspension?.front, frontHangs, [frontLeft, frontRight]);
    hangAxle(parts.suspension?.rear, rearHangs, [rearLeft, rearRight]);
    //  After the axles, since a carrier moves its wheel in and out.
    for (const key of wheelKeys) {
        const flap = parts.flaps?.[key];
        if (!flap) continue;
        flap.position.copy(parts.wheels[key].position);
        flap.rotation.set(0, key.startsWith("front") ? steerRadians : 0, 0);
    }
}

const wheelKeys = ["frontLeft", "frontRight", "rearLeft", "rearRight"] as const;

/** Follows an axle's two wheels with its arms and coils, where it has them. */
function hangAxle(
    axle: CarSuspension | undefined,
    [left, right]: readonly [number, number],
    wheels: readonly [Object3D, Object3D],
) {
    if (!axle) return;
    hangSide(axle, 0, left, wheels[0]);
    hangSide(axle, 1, right, wheels[1]);
}

/** `drop` held within the travel the model is built for. */
function readHang({ travel }: CarModelParts, drop = 0) {
    return MathUtils.clamp(
        drop,
        -(travel?.bump ?? Infinity),
        travel?.droop ?? Infinity,
    );
}

/** Stands `wheel` `hang` metres below where the model holds it. */
function hangWheel(wheel: Object3D, hang: number) {
    wheel.position.y = readMountedHeight(wheel) - hang;
}

function readMountedHeight(wheel: Object3D): number {
    return (wheel.userData.heldY ??= wheel.position.y);
}

interface ParkedWheelOptions {
    seat: readonly [number, number, number];
    attitude: Quaternion;
    floor: number;
}

const parkedDrops = [0, 0, 0, 0];
const parkedHub = new Vector3();

/** Stand the car on a rigid floor. Let the suspension take the idle
 * sway without letting the tires sink as they do in loose sand.
 * Returns the height of the car's origin above the world plane. */
export function placeParkedWheels(
    parts: CarModelParts,
    { seat, attitude, floor }: ParkedWheelOptions,
) {
    const up = 1 - 2 * (attitude.x ** 2 + attitude.z ** 2);
    let height = -Infinity;
    for (let index = 0; index < wheelKeys.length; index++) {
        const wheel = parts.wheels[wheelKeys[index]];
        parkedHub
            .set(
                wheel.position.x + seat[0],
                readMountedHeight(wheel) + seat[1],
                wheel.position.z + seat[2],
            )
            .applyQuaternion(attitude);
        const radius =
            index < 2 ? parts.wheelRadii.front : parts.wheelRadii.rear;
        // Allow for roll across the width of the tire's shoulder.
        const rise = floor + radius + 0.0004 - parkedHub.y;
        parkedDrops[index] = rise;
        height = Math.max(height, rise);
    }
    for (let index = 0; index < parkedDrops.length; index++)
        parkedDrops[index] = (height - parkedDrops[index]) / up;
    turnWheels(parts, { rolled: 0, steerRadians: 0, drops: parkedDrops });
    return height;
}

/** Scratch for `hangSide`, so a frame makes no garbage. */
const foot = new Vector3();
const restAxis = new Vector3();
const coilAxis = new Vector3();
const lengthAxis = new Vector3(0, 0, 1);
const coilTurn = new Quaternion();

/** Turns one side's arm about its inner pivot so its carrier, joined to the
 *  wheel's spindle, falls by the wheel's `drop`, and moves the wheel's hub
 *  in or out with the carrier. The coil's foot sits on the arm, so the coil
 *  turns and stretches from its top mount to where the arm carries it. */
function hangSide(
    { arms, springs, carrierReach, carrierRise, springLength }: CarSuspension,
    side: 0 | 1,
    drop: number,
    wheel: Object3D,
) {
    const arm = arms[side];
    const spring = springs[side];
    if (!arm || !spring) return;
    const length = Math.hypot(carrierReach, carrierRise);
    //  The carrier lies outboard: -x on the left arm, +x on the right. The
    //  angle on the carrier's own side of the pivot that puts it at a height.
    const outboard = Math.sign(arm.position.x) || 1;
    const angleAt = (height: number) => {
        const up = Math.asin(MathUtils.clamp(height / length, -1, 1));
        return outboard > 0 ? up : Math.PI - up;
    };
    const angle = angleAt(carrierRise - drop);
    const turn = angle - angleAt(carrierRise);
    arm.rotation.set(0, 0, turn);
    const heldX = (wheel.userData.heldX ??= wheel.position.x) as number;
    wheel.position.x =
        heldX + length * Math.cos(angle) - outboard * carrierReach;
    const rest = (spring.userData.restQuaternion ??=
        spring.quaternion.clone()) as Quaternion;
    restAxis.set(0, -1, 0).applyQuaternion(rest);
    foot.copy(restAxis)
        .multiplyScalar(springLength)
        .add(spring.position)
        .sub(arm.position)
        .applyAxisAngle(lengthAxis, turn)
        .add(arm.position);
    coilAxis.copy(foot).sub(spring.position);
    const reach = coilAxis.length();
    coilTurn.setFromUnitVectors(restAxis, coilAxis.divideScalar(reach));
    spring.quaternion.copy(coilTurn).multiply(rest);
    spring.scale.y = reach / springLength;
}
