import { renderHook } from "@testing-library/react";
import { Group, Mesh, Object3D, Vector3 } from "three";
import { expect, it } from "vitest";
import {
    readSkinFrame,
    readTrailWheels,
    useExhaustMounts,
} from "../../../src/views/car/carSkinFrame";
import type { CarModelParts } from "../../../src/views/car/CarModel";
import {
    standInWheelRadius,
    standInWheelWidth,
} from "../../../src/views/car/drawnCar";
import { CarSkin, apexGt } from "../../../src/views/carEffects/carSkins";

function mountCar() {
    const exhausts = [new Object3D(), new Object3D()] as const;
    exhausts[0].rotateY(-0.2);
    exhausts[1].rotateY(0.2);
    const parts: CarModelParts = {
        exhausts,
        wheels: {
            frontLeft: new Object3D(),
            frontRight: new Object3D(),
            rearLeft: new Object3D(),
            rearRight: new Object3D(),
        },
        booster: new Object3D(),
        thruster: new Object3D(),
        wheelRadii: { front: 0.13, rear: 0.13 },
        throats: { booster: [], thruster: [] },
        tailLamps: [],
        tailLampGlow: 0,
    };
    const { result, unmount } = renderHook(() => useExhaustMounts(parts));
    return { parts, exhausts, mounts: result.current, unmount };
}

it("gives the showroom and match the same twin mounts on separate models", () => {
    const match = mountCar();
    const showroom = mountCar();
    expect(showroom.mounts).toHaveLength(2);
    for (const [index, exit] of showroom.exhausts.entries()) {
        const mount = showroom.mounts?.[index]?.parts.booster;
        const other = match.mounts?.[index]?.parts.booster;
        expect(mount?.parent).toBe(exit);
        expect(other?.parent).toBe(match.exhausts[index]);
        expect(mount?.scale).toEqual(other?.scale);
        const { across, along } = apexGt.plumeScale;
        expect(mount?.scale).toEqual(new Vector3(across, across, along));
        const way = exit.getWorldDirection(new Vector3());
        way.y += apexGt.plumeRise;
        expect(
            mount?.getWorldDirection(new Vector3()).distanceTo(way.normalize()),
        ).toBeCloseTo(0, 6);
        expect(mount?.quaternion.toArray()).toEqual(
            other?.quaternion.toArray(),
        );
    }
    showroom.unmount();
    for (const exit of showroom.exhausts) expect(exit.children).toHaveLength(0);
    for (const exit of match.exhausts) expect(exit.children).toHaveLength(1);
    match.unmount();
});

it("lays each trail from the turned model and its own flame", () => {
    const { parts, exhausts, mounts, unmount } = mountCar();
    const model = new Group();
    model.position.set(3, 1, 4);
    model.rotateY(Math.PI / 2);
    model.add(
        parts.wheels.rearLeft,
        parts.wheels.rearRight,
        ...exhausts,
        parts.booster,
    );
    parts.wheels.rearLeft.position.set(-0.3, 0, 0.5);
    parts.wheels.rearRight.position.set(0.3, 0, 0.5);
    const attitude = model.quaternion;
    const wheels = readTrailWheels(parts, attitude);
    for (const [i, sign] of [-1, 1].entries()) {
        const expected = new Vector3(
            3.5,
            1 - standInWheelRadius * 0.55,
            4 - sign * (0.3 + standInWheelWidth / 2),
        );
        expect(wheels[i]?.distanceTo(expected)).toBeCloseTo(0, 6);
    }
    const plume = (length: number) => {
        const boost = new Mesh();
        boost.scale.y = length;
        return {
            boost,
            lift: new Mesh(),
            liftMount: new Group(),
            thrust: { boost: 1, lift: 0 },
        };
    };
    const pose = {
        parts,
        attitude,
        wheels,
        seconds: 1,
        playSeconds: 1 / 60,
        speed: 2,
        glow: 1,
        litSeconds: 1,
        plumes: plume(0.5),
        isBoostShown: true,
    };
    const { exits } = readSkinFrame({
        ...pose,
        skin: CarSkin.ApexGt,
        twin: plume(0.8),
        exitParts: mounts,
    });
    for (const [index, length] of [0.5, 0.8].entries()) {
        const expected = mounts?.[index]?.parts.booster.localToWorld(
            new Vector3(0, 0, length * apexGt.trail.from),
        );
        expect(exits?.[index]?.flameEnd).toEqual(expected);
    }
    const { stream } = readSkinFrame({
        ...pose,
        skin: CarSkin.NightTide,
        twin: null,
        exitParts: null,
    });
    expect(stream?.at).toEqual(model.position);
    expect(stream?.way.distanceTo(new Vector3(1, 0, 0))).toBeCloseTo(0, 6);
    unmount();
});
