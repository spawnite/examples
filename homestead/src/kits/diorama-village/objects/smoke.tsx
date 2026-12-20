import { useFrame } from "@react-three/fiber";
import { Emitter, useLookDaylight, type Position } from "@spawnite/engine";
import { useMemo, useRef, useState } from "react";
import { Color, Vector3, type Group } from "three";
import { risingSmoke } from "../particles";

/** What `Smoke` takes. */
export interface SmokeProps {
    /** Where the plume starts, in its object's metres. */
    position: Position;
    /** × the preset's puffs a second.
     *  @defaultValue `1` */
    rateMultiplier?: number;
}

//  By day the preset's grey warmed as the low sun warms the reference's
//  plume; by night the moonlit blue-grey of its chimneys, since
//  three.quarks 0.18.0 lights no billboard.
const daySmoke = new Color("#f0d8bc");
const nightSmoke = new Color("#3c4660");
//  The night share moves the colour in steps this fine, so a dusk renders
//  it a few dozen times rather than every frame.
const colorSteps = 32;

//  A plume between the camera and the character, such as a near chimney's,
//  rises through the view as large puffs that cover the character and the
//  door behind them, so it lays fewer puffs from the far distance in and
//  none from the near one. Unity's particle renderer caps a particle's
//  share of the screen for the same reason.
//  ponytail: the whole plume thins by its emitter's distance; a fade per
//  puff by its own distance needs the engine's particle material.
const nearMetres = 14;
const farMetres = 18;
//  The rate moves in quarters, so a walk past a chimney renders it a few
//  times rather than every frame.
const rateSteps = 4;
const emitterAt = new Vector3();
const cameraAt = new Vector3();

/** The kit's smoke, rising from a chimney or a fire and darkening with
 *  the hour. The scene's `Particles` must hold `risingSmoke`. */
export function Smoke({ position, rateMultiplier = 1 }: SmokeProps) {
    const daylight = useLookDaylight();
    const mountRef = useRef<Group>(null);
    const [step, setStep] = useState(-1);
    const [rateStep, setRateStep] = useState(-1);
    useFrame(({ camera }) => {
        const share = Math.min(1, Math.max(0, daylight.nightShare));
        const next = Math.round(share * colorSteps);
        if (next !== step) setStep(next);
        if (!mountRef.current) return;
        emitterAt.setFromMatrixPosition(mountRef.current.matrixWorld);
        cameraAt.setFromMatrixPosition(camera.matrixWorld);
        const reach =
            (emitterAt.distanceTo(cameraAt) - nearMetres) /
            (farMetres - nearMetres);
        const nextRate = Math.round(
            Math.min(1, Math.max(0, reach)) * rateSteps,
        );
        if (nextRate !== rateStep) setRateStep(nextRate);
    });
    const color = useMemo(
        () =>
            new Color().lerpColors(
                daySmoke,
                nightSmoke,
                Math.max(0, step) / colorSteps,
            ),
        [step],
    );
    //  The first frame knows the hour and the camera; until then, no plume.
    return (
        <group ref={mountRef} position={position}>
            {step >= 0 && rateStep >= 0 && (
                <Emitter
                    effect={risingSmoke}
                    color={color}
                    rateMultiplier={(rateMultiplier * rateStep) / rateSteps}
                />
            )}
        </group>
    );
}
