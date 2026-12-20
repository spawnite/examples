import { useModel, useWorld } from "@spawnite/engine";
import { inverseExposure } from "@spawnite/engine/nodes";
import { useEffect, useMemo } from "react";
import { Color, type BufferGeometry } from "three";
import {
    abs,
    dot,
    float,
    mix,
    normalView,
    positionViewDirection,
    pow,
    uniform,
    vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { partySidePaints } from "../../lobby/menuContent";
import models from "../../models.json";
import { readAppliedTuning } from "../../tuning/tuning";
import { carBody, readCarSeat } from "../../views/car/carBodies";
import { mergeGhostShape } from "./ghostShape";
import { readRestCentre } from "./restCentre";
import type { StageSeat } from "./stageModel";

//  A bot's seat on the private setup's stage: the stock car in tinted
//  glass of its side's colour, where the bot will start. One merged
//  shape for the car, so each ghost is one draw at every quality level.

/** The ghost's look: a dark glass body in its side's colour, brighter
 *  and more solid at the rim, so it reads on lit sand and in shadow
 *  alike. Estimates for the look check. */
const ghostLook = {
    bodyShade: 0.35,
    rimShade: 1.6,
    bodyOpacity: 0.32,
    rimOpacity: 0.55,
    rimPower: 2,
};

/** The stock car's meshes as one shape, in the car's own frame. */
function useGhostShape(): BufferGeometry {
    const { scene } = useModel(models[carBody].path);
    const shape = useMemo(() => mergeGhostShape(scene), [scene]);
    useEffect(() => () => shape.dispose(), [shape]);
    return shape;
}

/** The ghost's glass material in `color`, held through the frame's
 *  exposure as the plumes are, so it keeps its shade by night and day. */
function createGhostMaterial(color: string) {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        name: "StageGhost",
    });
    const tint = uniform(new Color(color));
    const facing = abs(dot(normalView, positionViewDirection));
    const rim = pow(float(1).sub(facing), ghostLook.rimPower);
    const shade = mix(
        float(ghostLook.bodyShade),
        float(ghostLook.rimShade),
        rim,
    );
    material.colorNode = vec4(
        tint.mul(shade).mul(inverseExposure),
        mix(
            float(ghostLook.bodyOpacity),
            float(1),
            rim.mul(ghostLook.rimOpacity),
        ),
    );
    return material;
}

/** One bot seat's ghost car. */
function Ghost({ seat, shape }: { seat: StageSeat; shape: BufferGeometry }) {
    const world = useWorld();
    const tuning = readAppliedTuning(world);
    const { centre, yaw } = useMemo(
        () => readRestCentre(tuning, seat.side, seat.seat),
        [tuning, seat.side, seat.seat],
    );
    const material = useMemo(
        () => createGhostMaterial(partySidePaints[seat.side]),
        [seat.side],
    );
    useEffect(() => () => material.dispose(), [material]);
    return (
        <group position={centre} rotation={[0, yaw, 0]}>
            <mesh
                geometry={shape}
                material={material}
                position={readCarSeat(carBody)}
            />
        </group>
    );
}

/** The ghosts of every bot seat on the stage. */
export function StageGhosts({ seats }: { seats: readonly StageSeat[] }) {
    const shape = useGhostShape();
    return (
        <>
            {seats
                .filter((seat) => seat.memberId === null)
                .map((seat) => (
                    <Ghost
                        key={`${seat.side}-${seat.seat}`}
                        seat={seat}
                        shape={shape}
                    />
                ))}
        </>
    );
}
