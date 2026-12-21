import { isMotionReduced, useSettings } from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import { Group, Vector3, type QuaternionLike } from "three";
import type { CarModelParts } from "./CarModel";
import { apexGt, CarSkin } from "../carEffects/carSkins";
import { standInWheelRadius, standInWheelWidth } from "./drawnCar";
import type { PlumeMeshes } from "../carEffects/Plumes";
import type { SkinFrame } from "../carEffects/skinTrails";

/** The twin mounts belong to this copy of the model, for as long as it is drawn. */
export function useExhaustMounts(parts: CarModelParts | null) {
    const exitParts = useMemo(() => {
        if (!parts?.exhausts) return null;
        return parts.exhausts.map((exhaust) => {
            //  Under the exit, whose +z runs out along the pipe, as the
            //  booster's plume leaves along its +z.
            const mount = new Group();
            mount.name = `${exhaust.name} boost`;
            const { across, along } = apexGt.plumeScale;
            mount.scale.set(across, across, along);
            //  Lifted off the pipe's line, in the model's frame, then
            //  turned back into the exit's own.
            const way = new Vector3(0, 0, 1).applyQuaternion(
                exhaust.quaternion,
            );
            way.y += apexGt.plumeRise;
            mount.quaternion.setFromUnitVectors(
                new Vector3(0, 0, 1),
                way
                    .normalize()
                    .applyQuaternion(exhaust.quaternion.clone().invert()),
            );
            return { parts: { ...parts, booster: mount }, exhaust };
        });
    }, [parts]);
    useEffect(() => {
        if (!exitParts) return;
        for (const exit of exitParts) exit.exhaust.add(exit.parts.booster);
        return () => {
            for (const exit of exitParts) exit.parts.booster.removeFromParent();
        };
    }, [exitParts]);
    return exitParts;
}

// Scratch for one car. The layer consumes the frame before the next car draws.
const trailWheels = [new Vector3(), new Vector3()] as const;
const outward = new Vector3();
const downward = new Vector3();
const carRight = new Vector3();
const carUp = new Vector3();
const carBack = new Vector3();
const streamAt = new Vector3();
const streamWay = new Vector3();
const flameEnds = [new Vector3(), new Vector3()] as const;

export function readTrailWheels(
    parts: CarModelParts,
    attitude: QuaternionLike,
) {
    //  Each rear tyre's outer edge, low on it, by the car's own
    //  axes, so a car on its side lays them where its tyres are.
    downward.set(0, -1, 0).applyQuaternion(attitude);
    for (const [side, wheel] of [
        parts.wheels.rearLeft,
        parts.wheels.rearRight,
    ].entries()) {
        const at = trailWheels[side === 0 ? 0 : 1];
        wheel.getWorldPosition(at);
        outward.set(side === 0 ? -1 : 1, 0, 0).applyQuaternion(attitude);
        at.addScaledVector(outward, standInWheelWidth / 2).addScaledVector(
            downward,
            standInWheelRadius * 0.55,
        );
    }

    return trailWheels;
}

interface SkinPose extends Pick<
    SkinFrame,
    | "skin"
    | "seconds"
    | "playSeconds"
    | "wheels"
    | "speed"
    | "glow"
    | "litSeconds"
> {
    parts: CarModelParts;
    exitParts: ReturnType<typeof useExhaustMounts>;
    attitude: QuaternionLike;
    plumes: PlumeMeshes | null;
    twin: PlumeMeshes | null;
    isBoostShown: boolean;
}

export function readSkinFrame({
    skin,
    seconds,
    playSeconds,
    wheels,
    speed,
    glow,
    litSeconds,
    parts,
    exitParts,
    attitude,
    plumes,
    twin,
    isBoostShown,
}: SkinPose): SkinFrame {
    carRight.set(1, 0, 0).applyQuaternion(attitude);
    carUp.set(0, 1, 0).applyQuaternion(attitude);
    carBack.set(0, 0, 1).applyQuaternion(attitude);
    const frame: SkinFrame = {
        skin,
        seconds,
        playSeconds,
        wheels,
        right: carRight,
        up: carUp,
        back: carBack,
        speed,
        glow,
        boost: isBoostShown ? (plumes?.thrust.boost ?? 0) : 0,
        heatGain: parts.heatGain,
        reducedMotion:
            parts.heatGain !== undefined &&
            isMotionReduced(useSettings.getState()),
        litSeconds,
    };
    if (skin === CarSkin.NightTide && plumes) {
        parts.booster.getWorldPosition(streamAt);
        parts.booster.getWorldDirection(streamWay);
        frame.stream = {
            at: streamAt,
            way: streamWay,
            length: plumes.boost.scale.y,
        };
    }
    if (exitParts && plumes && twin)
        frame.exits = exitParts.map((exit, index) => {
            const meshes = index === 0 ? plumes : twin;
            const end = flameEnds[index === 0 ? 0 : 1];
            const isLit = isBoostShown && meshes.boost.visible;
            if (isLit)
                exit.parts.booster.localToWorld(
                    end.set(0, 0, meshes.boost.scale.y * apexGt.trail.from),
                );
            return {
                node: exit.exhaust,
                flameEnd: isLit ? end : null,
            };
        });

    return frame;
}
