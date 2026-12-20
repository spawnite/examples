// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import { Quaternion, Vector3, type Object3D } from "three";
import { expect, it, vi } from "vitest";
import { ShowroomCar } from "../../../src/hud/carPreview/ShowroomCar";
import { inspectionSetups } from "../../../src/hud/shop/inspectionSetups";
import { stockSetup } from "../../../src/hud/carPreview/showroomSetup";
import {
    addTurn,
    turnByPress,
    useShowroom,
} from "../../../src/hud/carPreview/showroomState";

vi.mock("@spawnite/engine", async (load) => ({
    ...(await load<typeof import("@spawnite/engine")>()),
    runAfterLoadingScreen: vi.fn(),
    useActiveQualityLevel: () => "high",
    PointLight: ({ position }: { position: [number, number, number] }) => (
        <pointLight position={position} />
    ),
}));
vi.mock("../../../src/views/car/CarModel", () => ({
    CarModel: Object.assign(() => <group name="car" />, { preload: vi.fn() }),
}));
const skinLayer = vi.hoisted(() => ({ clear: vi.fn(), rest: vi.fn() }));
vi.mock("../../../src/views/carEffects/skinLayer", () => ({
    skinBloomedGlow: 0.7,
    useSkinLayer: () => skinLayer,
}));

function groundPosition(object: Object3D) {
    const { x, z } = object.getWorldPosition(new Vector3());
    return [x, z];
}

it("eases between the door and body views until the player chooses an angle", async () => {
    const door = { ...stockSetup, yawDegrees: 29 };
    // The store still has the previous visit's angle when the canvas opens.
    const renderer = await create(<ShowroomCar setup={door} />);
    try {
        const car = renderer.scene.findByProps({ name: "car" }).instance;
        const heading = () => car.getWorldQuaternion(new Quaternion());
        const opening = heading();
        const expected = new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            ((90 + door.yawDegrees) * Math.PI) / 180,
        );
        expect(opening.angleTo(expected)).toBeLessThan(0.001);
        await renderer.update(<ShowroomCar setup={stockSetup} />);
        expect(heading().angleTo(opening)).toBeLessThan(0.001);
        await renderer.advanceFrames(60, 1 / 60);
        expect(heading().angleTo(opening)).toBeCloseTo(Math.PI / 10);
        addTurn(0.4);
        await renderer.advanceFrames(60, 1 / 60);
        const manual = heading();
        await act(async () => {
            useShowroom.setState({ setup: door });
        });
        await renderer.update(<ShowroomCar setup={door} />);
        await renderer.advanceFrames(60, 1 / 60);
        expect(heading().angleTo(manual)).toBeLessThan(0.001);
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
    }
});

it("eases each press of the turn over several frames, the way it was asked", async () => {
    const renderer = await create(<ShowroomCar setup={stockSetup} />);
    try {
        const car = renderer.scene.findByProps({ name: "car" }).instance;
        const heading = () => car.getWorldQuaternion(new Quaternion());
        const rest = heading();
        const eighth = Math.PI / 4;
        expect(turnByPress()).toBe(true);
        await renderer.advanceFrames(1, 1 / 60);
        const first = heading().angleTo(rest);
        expect(first).toBeGreaterThan(0.05);
        expect(first).toBeLessThan(eighth / 2);
        await renderer.advanceFrames(17, 1 / 60);
        expect(heading().angleTo(rest)).toBeGreaterThan(0.9 * eighth);
        await renderer.advanceFrames(60, 1 / 60);
        expect(
            heading().angleTo(
                new Quaternion()
                    .setFromAxisAngle(new Vector3(0, 1, 0), eighth)
                    .multiply(rest),
            ),
        ).toBeLessThan(0.001);
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
    }
});

it("keeps the car seated on its stage with the drag target and lights throughout boost", async () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(1000);
    const renderer = await create(
        <ShowroomCar setup={useShowroom.getState().setup} />,
    );
    try {
        const car = renderer.scene.findByProps({ name: "car" }).instance;
        const deck = renderer.scene.findByProps({ name: "studio" }).instance;
        const drag = renderer.scene.findByType("Mesh").instance;
        const lights = renderer.scene.findAllByType("PointLight");
        expect(lights).toHaveLength(2);
        const moving = [
            car,
            deck,
            drag,
            ...lights.map((light) => light.instance),
        ];
        const parked = moving.map(groundPosition);
        const height = car.getWorldPosition(new Vector3()).y;
        useShowroom.setState({ boostUntil: 2500 });
        await renderer.advanceFrames(1, 1 / 60);
        const [dx, dz] = groundPosition(car).map(
            (value, i) => value - parked[0][i],
        );
        expect(Math.hypot(dx, dz)).toBeCloseTo(4.2);
        for (const [i, object] of moving.entries()) {
            const [x, z] = groundPosition(object);
            expect(x - parked[i][0]).toBeCloseTo(dx);
            expect(z - parked[i][1]).toBeCloseTo(dz);
        }
        deck.traverseAncestors((parent) => expect(parent.visible).toBe(true));
        expect(deck.visible).toBe(true);
        expect(car.getWorldPosition(new Vector3()).y).toBeCloseTo(height);
        time.mockReturnValue(2500);
        await renderer.advanceFrames(1, 1 / 60);
        expect(moving.map(groundPosition)).toEqual(parked);
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
        time.mockRestore();
    }
});

it("clears the car and stand for a point replay and restores both when it ends", async () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(1000);
    const renderer = await create(
        <ShowroomCar setup={useShowroom.getState().setup} />,
    );
    try {
        const visible = () => {
            const names: string[] = [];
            renderer.scene.instance.traverseVisible((object) => {
                if (object.name) names.push(object.name);
            });
            return names;
        };
        useShowroom.setState({ effectUntil: 2500 });
        await renderer.advanceFrames(1, 1 / 60);
        expect(visible()).not.toContain("studio");
        expect(visible()).not.toContain("car");
        time.mockReturnValue(2500);
        await renderer.advanceFrames(1, 1 / 60);
        expect(visible()).toEqual(expect.arrayContaining(["car", "studio"]));
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
        time.mockRestore();
    }
});

it("keeps the lit stage and draws no part of a car whose file is not there", async () => {
    const renderer = await create(
        <ShowroomCar setup={useShowroom.getState().setup} hasCar={false} />,
    );
    try {
        expect(renderer.scene.findAllByProps({ name: "car" })).toHaveLength(0);
        expect(renderer.scene.findAllByProps({ name: "shade" })).toHaveLength(
            0,
        );
        expect(renderer.scene.findByProps({ name: "studio" })).toBeTruthy();
        expect(renderer.scene.findAllByType("PointLight")).toHaveLength(2);
        // The skin before it lit the floor from under its doors.
        skinLayer.rest.mockClear();
        await renderer.advanceFrames(1, 1 / 60);
        expect(skinLayer.rest).toHaveBeenCalled();
    } finally {
        await renderer.unmount();
    }
});

vi.mock("../../../src/hud/carPreview/Studio", () => ({
    TyreShade: () => <group name="shade" />,
    Studio: () => <group name="studio" />,
    StudioCar: ({ children }: { children: React.ReactNode }) => (
        <group>{children}</group>
    ),
}));

it("keeps the studio centred on the car through a boost without the beach deck", async () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(1000);
    useShowroom.setState({ setup: inspectionSetups.predator });
    const renderer = await create(
        <ShowroomCar setup={useShowroom.getState().setup} />,
    );
    try {
        const car = renderer.scene.findByProps({ name: "car" }).instance;
        const studio = renderer.scene.findByProps({ name: "studio" }).instance;
        const parked = groundPosition(studio);
        const offset = () =>
            car
                .getWorldPosition(new Vector3())
                .sub(studio.getWorldPosition(new Vector3()));
        const rest = offset();
        useShowroom.setState({ boostUntil: 2500 });
        await renderer.advanceFrames(1, 1 / 60);
        expect(groundPosition(studio)).not.toEqual(parked);
        expect(offset().distanceTo(rest)).toBeCloseTo(0);
        time.mockReturnValue(2500);
        await renderer.advanceFrames(1, 1 / 60);
        expect(groundPosition(studio)).toEqual(parked);
        expect(offset().distanceTo(rest)).toBeCloseTo(0);
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
        time.mockRestore();
    }
});

it("eases into the studio run and holds the angle through the last spray before returning", async () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(1000);
    useShowroom.setState({ setup: inspectionSetups.predator });
    const renderer = await create(
        <ShowroomCar setup={useShowroom.getState().setup} />,
    );
    try {
        const car = renderer.scene.findByProps({ name: "car" }).instance;
        const heading = () => car.getWorldQuaternion(new Quaternion());
        const parked = heading();
        useShowroom.setState({ boostUntil: 2600 });
        const advanceTo = async (elapsed: number) => {
            time.mockReturnValue(1000 + elapsed);
            await renderer.advanceFrames(6, 1 / 60);
        };
        await advanceTo(100);
        expect(heading().angleTo(parked)).toBeLessThan(0.1);
        for (let ms = 200; ms <= 1600; ms += 100) await advanceTo(ms);
        const boosting = heading();
        expect(boosting.angleTo(parked)).toBeGreaterThan(1);
        await advanceTo(1700);
        expect(heading().angleTo(boosting)).toBeLessThan(0.1);
        for (let ms = 1800; ms <= 2500; ms += 100) await advanceTo(ms);
        expect(heading().angleTo(parked)).toBeLessThan(0.1);
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
        time.mockRestore();
    }
});

it("keeps a touch drag with the first finger until it lifts or cancels", async () => {
    const renderer = await create(
        <ShowroomCar setup={useShowroom.getState().setup} />,
    );
    const drag = renderer.scene.findByType("Mesh");
    const press = (pointerId: number, clientX: number) =>
        renderer.fireEvent(drag, "pointerDown", {
            nativeEvent: { pointerId, clientX, button: 0 },
        });
    const move = (pointerId: number, clientX: number) =>
        window.dispatchEvent(
            new PointerEvent("pointermove", { pointerId, clientX }),
        );
    const read = () => useShowroom.getState().turnRadians;
    try {
        await press(1, 180);
        await press(2, 350);
        move(2, 390);
        expect(read()).toBe(0);
        window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 2 }));
        move(1, 200);
        expect(read()).toBeGreaterThan(0);
        const held = read();
        window.dispatchEvent(
            new PointerEvent("pointercancel", { pointerId: 1 }),
        );
        move(1, 300);
        expect(read()).toBe(held);
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
    }
});
