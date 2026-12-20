// @vitest-environment node
import {
    BoxGeometry,
    CylinderGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    Vector3,
} from "three";
import { expect, it } from "vitest";
import type { CarModelParts } from "../../../src/views/car/CarModel";
import { tailLampGlow } from "../../../src/views/car/carFinish";
import {
    lightTailLamps,
    lightThroats,
    ownTailLamps,
    ownThroats,
    paintThroats,
    rollingRadius,
    throatGlow,
    turnWheels,
    axleRadii,
} from "../../../src/views/car/carParts";
import { readNodeSlots } from "../programKeys";

/** A file's exits, each with one glow material the cars share, as the
 *  loaded model's cache holds them. */
function makeFile() {
    const glow = new MeshStandardMaterial({
        name: "glow",
        emissive: "#ff7310",
    });
    glow.emissiveIntensity = throatGlow;
    const exit = (name: string) => {
        const node = new Group();
        node.name = name;
        node.add(new Mesh(new BoxGeometry(0.1, 0.1, 0.1), glow));
        return node;
    };
    return { booster: exit("booster"), thruster: exit("thruster"), glow };
}

/** One car assembled from its own copy of the file, as `CarModel` does. */
function makeCar(file: ReturnType<typeof makeFile>): CarModelParts {
    const booster = file.booster.clone(true);
    const thruster = file.thruster.clone(true);
    return {
        wheels: {
            frontLeft: new Object3D(),
            frontRight: new Object3D(),
            rearLeft: new Object3D(),
            rearRight: new Object3D(),
        },
        booster,
        thruster,
        wheelRadii: { front: 0.133, rear: 0.133 },
        throats: {
            booster: ownThroats(booster),
            thruster: ownThroats(thruster),
        },
        tailLamps: [],
        tailLampGlow,
    };
}

/** The materials a car's exits draw with, read from their meshes. */
function drawn(parts: CarModelParts) {
    const materials: MeshStandardMaterial[] = [];
    for (const exit of [parts.booster, parts.thruster])
        exit.traverse((item) => {
            if (
                item instanceof Mesh &&
                item.material instanceof MeshStandardMaterial
            )
                materials.push(item.material);
        });
    return materials;
}

it("starts every car's throats dark, and lights one car's without the other's", () => {
    const file = makeFile();
    const lit = makeCar(file);
    const idle = makeCar(file);
    const all = drawn;
    for (const glow of [...all(lit), ...all(idle)])
        expect(glow.emissiveIntensity).toBe(0);
    lightThroats(lit, { boost: 1, lift: 0.5 });
    const [booster, thruster] = drawn(lit);
    expect(booster?.emissiveIntensity).toBeCloseTo(throatGlow);
    expect(thruster?.emissiveIntensity).toBeCloseTo(throatGlow / 2);
    for (const glow of all(idle)) expect(glow.emissiveIntensity).toBe(0);
    expect(file.glow.emissiveIntensity).toBe(throatGlow);
    lightThroats(lit, { boost: 3, lift: -1 });
    expect(booster?.emissiveIntensity).toBeCloseTo(throatGlow);
    expect(thruster?.emissiveIntensity).toBe(0);
    lightThroats(lit, { boost: 0, lift: 0 });
    for (const glow of all(lit)) expect(glow.emissiveIntensity).toBe(0);
});

it("gives the throats the file's colour back when the car's own is cleared", () => {
    const file = makeFile();
    const car = makeCar(file);
    lightThroats(car, { boost: 1, lift: 0 });
    paintThroats(car, "#2a62e8");
    expect(car.throats.booster[0]?.emissive.getHexString()).toBe("2a62e8");
    expect(file.glow.emissive.getHexString()).toBe("ff7310");
    paintThroats(car, undefined);
    expect(car.throats.booster[0]?.emissive.getHexString()).toBe("ff7310");
    expect(car.throats.booster[0]?.emissiveIntensity).toBeCloseTo(throatGlow);
});

it("measures a wheel's rolling radius from its tyre, not its hub's height", () => {
    const wheel = new Group();
    wheel.position.set(0.4, -0.217, 0.38);
    const tyre = new Mesh(new CylinderGeometry(0.1345, 0.1345, 0.2, 48));
    tyre.rotation.z = Math.PI / 2;
    wheel.add(tyre);
    expect(rollingRadius(wheel)).toBeCloseTo(0.1345, 4);
});

it("measures the rolling radius with the wheel node's own scale", () => {
    const wheel = new Group();
    wheel.scale.setScalar(2);
    const tyre = new Mesh(new CylinderGeometry(0.1, 0.1, 0.2, 48));
    tyre.rotation.z = Math.PI / 2;
    wheel.add(tyre);
    new Group().add(wheel);
    expect(rollingRadius(wheel)).toBeCloseTo(0.2, 4);
});

/** A wheel node holding one tyre of the given radius, or no mesh. */
function makeWheel(radius?: number) {
    const wheel = new Group();
    if (radius !== undefined) {
        const tyre = new Mesh(new CylinderGeometry(radius, radius, 0.2, 48));
        tyre.rotation.z = Math.PI / 2;
        wheel.add(tyre);
    }
    return wheel;
}

it("reads one radius for each axle's pair of tyres, and refuses a pair that differs", () => {
    const set = (rearRight?: number) => ({
        frontLeft: makeWheel(0.185),
        frontRight: makeWheel(0.185),
        rearLeft: makeWheel(0.195),
        rearRight: makeWheel(rearRight),
    });
    const radii = axleRadii(set(0.195));
    expect(radii.front).toBeCloseTo(0.185, 4);
    expect(radii.rear).toBeCloseTo(0.195, 4);
    expect(() => axleRadii(set(0.16))).toThrow(/rear tyres differ/);
    expect(() => axleRadii(set())).toThrow(/no tyre/);
});

/** A car's corner on the right, as a file places it: the wheel's hub, the
 *  arm's inner pivot and the coil's top mount, at the rear or the front. */
function makeCornerRight(axle: Axle) {
    const along = axle === "rear" ? 0.3375 : -0.5125;
    const wheel = new Object3D();
    wheel.position.set(0.39, -0.015, along);
    const arm = new Object3D();
    arm.position.set(0.075, -0.085, along);
    const spring = new Object3D();
    spring.position.set(0.166, 0.16, along);
    return { wheel, arm, spring };
}

type Axle = "front" | "rear";

/** The carrier joint's offset from the arm's pivot, outboard and up: the
 *  front arms rise in to their pivots, as the buggy's do. */
const carriers = {
    rear: { reach: 0.21, rise: 0.045 },
    front: { reach: 0.165, rise: -0.04 },
};
/** The model's travel, metres. */
const travel = { bump: 0.025, droop: 0.06 };

/** Hangs both corners of `axle` by `drop` and reads where each arm's
 *  carrier joint and spring seat land, and where the coil's foot reaches. */
function poseCorner(drop: number, axle: Axle = "rear") {
    const carrier = carriers[axle];
    const left = makeCornerRight(axle);
    const right = makeCornerRight(axle);
    left.wheel.position.x *= -1;
    left.arm.position.x *= -1;
    left.spring.position.x *= -1;
    const parts = makeCar(makeFile());
    parts.wheels[axle === "rear" ? "rearLeft" : "frontLeft"] = left.wheel;
    parts.wheels[axle === "rear" ? "rearRight" : "frontRight"] = right.wheel;
    parts.suspension = {
        [axle]: {
            springs: [left.spring, right.spring],
            arms: [left.arm, right.arm],
            carrierReach: carrier.reach,
            carrierRise: carrier.rise,
            springLength: 0.2,
        },
    };
    parts.travel = travel;
    turnWheels(parts, {
        rolled: 0,
        drops: axle === "rear" ? [0, 0, drop, drop] : [drop, drop, 0, 0],
    });
    const reach = (corner: typeof right, along: number) => {
        const onArm = (share: number) =>
            new Vector3(along * carrier.reach * share, carrier.rise * share, 0)
                .applyEuler(corner.arm.rotation)
                .add(corner.arm.position);
        const joint = onArm(1);
        const foot = new Vector3(0, -0.2 * corner.spring.scale.y, 0)
            .applyQuaternion(corner.spring.quaternion)
            .add(corner.spring.position);
        //  Where the coil's foot sat at rest, carried round the arm's pivot
        //  by the arm's turn.
        const restFoot = new Vector3(0, -0.2, 0).add(
            makeCornerRight(axle).spring.position.multiply(
                new Vector3(along, 1, 1),
            ),
        );
        const onArmFoot = restFoot
            .sub(corner.arm.position)
            .applyEuler(corner.arm.rotation)
            .add(corner.arm.position);
        return {
            joint,
            foot,
            onArmFoot,
            hub: corner.wheel.position.clone(),
        };
    };
    return { left: reach(left, -1), right: reach(right, 1) };
}

it.each(["rear", "front"] as const)(
    "drops a %s wheel with its arm's carrier, its hub following the carrier in and out, and keeps its coil's foot on the arm, on both sides, across the model's travel",
    (axle) => {
        const rest = poseCorner(0, axle);
        for (const drop of [travel.droop, -travel.bump, 0.01]) {
            const posed = poseCorner(drop, axle);
            for (const side of ["left", "right"] as const) {
                expect(posed[side].hub.y).toBeCloseTo(
                    rest[side].hub.y - drop,
                    6,
                );
                expect(posed[side].joint.y).toBeCloseTo(
                    rest[side].joint.y - drop,
                    6,
                );
                expect(posed[side].hub.x - rest[side].hub.x).toBeCloseTo(
                    posed[side].joint.x - rest[side].joint.x,
                    6,
                );
                expect(
                    posed[side].foot.distanceTo(posed[side].onArmFoot),
                ).toBeLessThan(1e-6);
            }
        }
    },
);

it("holds a drop past the model's travel at its stop, so the sprung car's longer travel never pulls the arm off its wheel", () => {
    const rest = poseCorner(0);
    const bump = poseCorner(-0.12);
    const droop = poseCorner(0.12);
    expect(bump.right.hub.y).toBeCloseTo(rest.right.hub.y + travel.bump, 6);
    expect(droop.right.hub.y).toBeCloseTo(rest.right.hub.y - travel.droop, 6);
    expect(bump.left.joint.y).toBeCloseTo(rest.left.joint.y + travel.bump, 6);
    expect(droop.left.joint.y).toBeCloseTo(rest.left.joint.y - travel.droop, 6);
});

it("spins each axle by the distance rolled over its own tyres' radius, and steers the front pair alone", () => {
    const parts = makeCar(makeFile());
    parts.wheelRadii = { front: 0.185, rear: 0.195 };
    turnWheels(parts, { rolled: 1, steerRadians: 0.3 });
    expect(parts.wheels.frontLeft.rotation.x).toBeCloseTo(-1 / 0.185, 6);
    expect(parts.wheels.frontLeft.rotation.y).toBeCloseTo(0.3, 6);
    expect(parts.wheels.rearRight.rotation.x).toBeCloseTo(-1 / 0.195, 6);
    expect(parts.wheels.rearRight.rotation.y).toBe(0);
});

it("puts a wheel back where the file holds it when the drops are left out", () => {
    const parts = makeCar(makeFile());
    parts.wheels.frontLeft.position.y = 0.015;
    turnWheels(parts, { rolled: 0, drops: [0.03, 0, 0, 0] });
    expect(parts.wheels.frontLeft.position.y).toBeCloseTo(-0.015, 6);
    turnWheels(parts, { rolled: 0 });
    expect(parts.wheels.frontLeft.position.y).toBeCloseTo(0.015, 6);
});

it("carries each flap with its wheel's hang and carrier shift, and steers the front flaps with their wheels but never spins one", () => {
    const parts = makeCar(makeFile());
    const left = makeCornerRight("rear");
    const right = makeCornerRight("rear");
    left.wheel.position.x *= -1;
    left.arm.position.x *= -1;
    left.spring.position.x *= -1;
    parts.wheels.rearLeft = left.wheel;
    parts.wheels.rearRight = right.wheel;
    parts.suspension = {
        rear: {
            springs: [left.spring, right.spring],
            arms: [left.arm, right.arm],
            carrierReach: carriers.rear.reach,
            carrierRise: carriers.rear.rise,
            springLength: 0.2,
        },
    };
    parts.travel = travel;
    const flap = (wheel: Object3D) => {
        const made = new Object3D();
        made.position.copy(wheel.position);
        return made;
    };
    parts.flaps = {
        frontLeft: flap(parts.wheels.frontLeft),
        frontRight: flap(parts.wheels.frontRight),
        rearLeft: flap(parts.wheels.rearLeft),
        rearRight: flap(parts.wheels.rearRight),
    };
    turnWheels(parts, {
        rolled: 0.7,
        steerRadians: 0.3,
        drops: [0.01, 0, 0.04, -0.02],
    });
    for (const key of [
        "frontLeft",
        "frontRight",
        "rearLeft",
        "rearRight",
    ] as const) {
        const own = parts.flaps[key];
        expect(
            own.position.distanceTo(parts.wheels[key].position),
        ).toBeLessThan(1e-9);
        expect(own.rotation.x).toBe(0);
        expect(own.rotation.y).toBeCloseTo(
            key.startsWith("front") ? 0.3 : 0,
            6,
        );
    }
    expect(parts.flaps.rearLeft.position.y).toBeCloseTo(-0.015 - 0.04, 6);
});

/** A body's mesh holding both tail lamps' running bars on the one red
 *  material the cars share, their brake lenses on another, and its paint,
 *  as the loaded model's cache holds them. */
function makeLampFile() {
    const lampRed = new MeshStandardMaterial({
        name: "lampRed",
        emissive: "#ff0503",
    });
    lampRed.emissiveIntensity = tailLampGlow;
    const lampBrake = new MeshStandardMaterial({
        name: "lampBrake",
        emissive: "#ff0503",
    });
    lampBrake.emissiveIntensity = tailLampGlow;
    const paint = new MeshStandardMaterial({ name: "paint" });
    const body = new Group();
    for (const material of [lampRed, lampRed, lampBrake, paint])
        body.add(new Mesh(new BoxGeometry(), material));
    return { body, lampRed, lampBrake, paint };
}

/** A car's lamps by name, read from the meshes it draws. */
function readLamps(body: Group) {
    const drawnMaterials = body.children.map((item) =>
        item instanceof Mesh && item.material instanceof MeshStandardMaterial
            ? item.material
            : undefined,
    );
    return {
        bar: drawnMaterials[0],
        otherBar: drawnMaterials[1],
        lens: drawnMaterials[2],
        paint: drawnMaterials[3],
    };
}

it("gives each car one copy of each tail lamp material, the bar lit and the brake lens dark at rest, and leaves the file's alone", () => {
    const file = makeLampFile();
    const first = file.body.clone(true);
    const second = file.body.clone(true);
    const lamps = ownTailLamps(first);
    ownTailLamps(second);
    expect(lamps).toHaveLength(2);
    const mine = readLamps(first);
    expect(mine.bar).not.toBe(file.lampRed);
    expect(mine.otherBar).toBe(mine.bar);
    expect(mine.paint).toBe(file.paint);
    expect(mine.bar?.emissiveIntensity).toBeCloseTo(tailLampGlow * 0.6);
    expect(mine.lens?.emissiveIntensity).toBe(0);
    lightTailLamps({ tailLamps: lamps, tailLampGlow }, 1);
    expect(readLamps(second).lens?.emissiveIntensity).toBe(0);
    expect(file.lampRed.emissiveIntensity).toBe(tailLampGlow);
    expect(file.lampBrake.emissiveIntensity).toBe(tailLampGlow);
});

it("lights the brake lens below the bar and raises the bar from its running glow to the full glow with the braking, in the same colour, and holds the braking to 0 to 1", () => {
    const { body } = makeLampFile();
    const lamps = ownTailLamps(body);
    const { bar, lens } = readLamps(body);
    const colour = bar?.emissive.getHex();
    //  The bar runs at 60% of its glow and the lens lights to 65% of the
    //  bar's: a red past about 1.92 draws coral at the chase camera.
    lightTailLamps({ tailLamps: lamps, tailLampGlow }, 0.5);
    expect(bar?.emissiveIntensity).toBeCloseTo(tailLampGlow * 0.8);
    expect(lens?.emissiveIntensity).toBeCloseTo(tailLampGlow * 0.325);
    lightTailLamps({ tailLamps: lamps, tailLampGlow }, 3);
    expect(bar?.emissiveIntensity).toBeCloseTo(tailLampGlow);
    expect(lens?.emissiveIntensity).toBeCloseTo(tailLampGlow * 0.65);
    lightTailLamps({ tailLamps: lamps, tailLampGlow }, -1);
    expect(bar?.emissiveIntensity).toBeCloseTo(tailLampGlow * 0.6);
    expect(lens?.emissiveIntensity).toBe(0);
    expect(bar?.emissive.getHex()).toBe(colour);
    expect(lens?.emissive.getHex()).toBe(colour);
});

it("rests a body's lamps at 60% of its own full glow and brakes them to it, so the rally buggy's crimson bar runs at 1.8 and the other bodies' at 0.9", () => {
    const buggy = makeLampFile().body;
    const lamps = ownTailLamps(buggy, 3);
    expect(readLamps(buggy).bar?.emissiveIntensity).toBeCloseTo(1.8);
    lightTailLamps({ tailLamps: lamps, tailLampGlow: 3 }, 1);
    expect(readLamps(buggy).bar?.emissiveIntensity).toBeCloseTo(3);
    expect(readLamps(buggy).lens?.emissiveIntensity).toBeCloseTo(1.95);
    const hatch = makeLampFile().body;
    ownTailLamps(hatch);
    expect(readLamps(hatch).bar?.emissiveIntensity).toBeCloseTo(0.9);
});

it("keys every buggy's lift plate as one program, each lit by its own glow", () => {
    const file = makeFile();
    const left = ownThroats(file.thruster.clone(true), true);
    const right = ownThroats(file.thruster.clone(true), true);
    expect(left).toHaveLength(1);
    expect(readNodeSlots(right[0] ?? file.glow)).toEqual(
        readNodeSlots(left[0] ?? file.glow),
    );
    expect(right[0]).not.toBe(left[0]);
});
