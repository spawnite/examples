import { useThree } from "@react-three/fiber";
import { useActiveQualityLevel } from "@spawnite/engine";
import { useEffect, useImperativeHandle, useMemo, type Ref } from "react";
import { Matrix4, Vector3, type Object3D, type Vector3Like } from "three";
import {
    isBellyLit,
    readBellyGlow,
    writeBellyGlowPlace,
    type BellyGlowAt,
    type BellyGlowLit,
} from "./bellyGlow";
import {
    bellyGlowLayers,
    type BellyGlowLayer,
    type BellyGlowLight,
} from "./bellyGlowLayer";
import type { CarModelParts } from "../car/CarModel";
import {
    boostFire,
    clearBurst,
    createBurst,
    exhaustFire,
    jumpCore,
    jumpFire,
    jumpSmoke,
    readBurstAmounts,
    readFloorTilt,
    tickBurst,
    type CarBursts,
} from "./carBursts";
import { createCarFireLayer, type CarFireLayer } from "./carFireLayer";
import { isLowQuality } from "../effects/effectLook";
import { createSceneLayers } from "./sceneLayers";

export { createCarFireCopy } from "./carFireLayer";
export { createBellyGlowCopy } from "./bellyGlowLayer";

//  The fire a car fires as it moves itself, each gone in a few frames, from
//  the thruster under its floor: a jump's blows out in a wide low skirt
//  past the wheels round a yellow-gold core and leaves a see-through amber
//  smoke, and a flip's and a double jump's is a soft amber glow under the
//  belly, in `bellyGlow.ts`, that follows the car, with a short flame out
//  of the exhaust. The boost throws a
//  short cone of it back out of its nozzle as it lights. It is the orange of
//  burning gas whoever drives, where the boost is a long flame in the side's
//  colour. Each is laid in the world where it fired and the car flies on out
//  of it, as Rocket League leaves both behind. Every car's fire draws in its
//  scene's one fire layer.

/** Low's share of the fire. */
const lowShare = 0.6;
/** How far ahead of the thruster a jump's fire starts, and how far under
 *  it, metres: it spreads out of both sides, behind the rear wheels and not
 *  over them, low along the floor. */
const jumpAhead = 0.15;
const jumpBelow = 0.1;

/** What one frame of one car's bursts is drawn from. */
export interface CarFlashFrame extends CarBursts {
    /** The ball camera can hide a car crossing the lens. */
    isBodyShown: boolean;
    /** Whether the car was set down somewhere, where no fire follows it. */
    isSetDown: boolean;
    /** The car's velocity, m/s, a share of which its fire keeps. */
    velocity: Readonly<Vector3Like>;
    /** The running flip's direction in the world, latched at its press,
     *  which its belly glow sweeps against: zero for none. */
    flipDirection: Readonly<Vector3Like>;
    frameSeconds: number;
}

//  Scratch for where a burst fires from.
const exitMatrix = new Matrix4();
const aheadMatrix = new Matrix4().makeTranslation(0, -jumpBelow, -jumpAhead);
/** A burst opens along its exit's -y, and the booster's plume leaves
 *  along its +z. */
const plumeMatrix = new Matrix4().makeRotationX(-Math.PI / 2);

/** Writes the world matrix a burst fires from: `exit`'s, moved by
 *  `offset` in its own space. */
function readExitMatrix(exit: Object3D, offset: Readonly<Matrix4>) {
    exit.updateWorldMatrix(true, false);
    return exitMatrix.multiplyMatrices(exit.matrixWorld, offset);
}

/** Each of a car's bursts, and the amount it fires at: a core and a
 *  smoke fire with their fire, and the exhaust's flame with a flip's or a
 *  second jump's glow. The smoke comes first, so the fire draws over it. */
const amountKeys = {
    jumpSmoke: "jump",
    boost: "boost",
    jump: "jump",
    jumpCore: "jump",
    exhaust: "floor",
} as const;
const fireKeys = Object.keys(amountKeys) as (keyof typeof amountKeys)[];

/** Draws one car's bursts. */
export interface CarFlashesHandle {
    set: (frame: CarFlashFrame) => void;
}

/** Each scene's one layer of fire, and of belly glows. */
const fireLayers = createSceneLayers(createCarFireLayer);
const glowLayers = bellyGlowLayers;

/** The bursts' fire, fired from the car's thruster and booster and laid
 *  in the world. */
export function CarFlashes({
    parts,
    ref,
}: {
    parts: CarModelParts;
    ref?: Ref<CarFlashesHandle>;
}) {
    const camera = useThree((state) => state.camera);
    const scene = useThree((state) => state.scene);
    const share = isLowQuality(useActiveQualityLevel()) ? lowShare : 1;
    const fires = useMemo(
        () => ({
            jumpSmoke: {
                burst: createBurst(jumpSmoke),
                offset: aheadMatrix,
                exit: parts.thruster,
            },
            boost: {
                burst: createBurst(boostFire),
                offset: plumeMatrix,
                exit: parts.booster,
            },
            jump: {
                burst: createBurst(jumpFire),
                offset: aheadMatrix,
                exit: parts.thruster,
            },
            jumpCore: {
                burst: createBurst(jumpCore),
                offset: aheadMatrix,
                exit: parts.thruster,
            },
            exhaust: {
                burst: createBurst(exhaustFire),
                offset: plumeMatrix,
                exit: parts.booster,
            },
        }),
        [parts],
    );
    //  The belly's glow, lit by a jump, a flip or a second jump, in the
    //  scene's one glow layer, so it draws only while one burns.
    const glow = useMemo(
        (): BellyGlow => ({
            lit: { age: Number.POSITIVE_INFINITY, tilt: 0, amount: 0 },
            at: { isShown: false, sweep: 0, down: 0, brightness: 0 },
            light: { isShown: false, place: new Vector3(), brightness: 0 },
        }),
        [],
    );
    const held = useMemo<{
        layer: CarFireLayer | null;
        glows: BellyGlowLayer | null;
    }>(() => ({ layer: null, glows: null }), []);
    useEffect(() => {
        const hold = glowLayers.acquire(scene);
        const car = hold.layer.addCar(glow.light);
        held.glows = hold.layer;
        return () => {
            car.remove();
            hold.release();
            held.glows = null;
        };
    }, [glow, held, scene]);
    useEffect(() => {
        const hold = fireLayers.acquire(scene);
        const car = hold.layer.addCar(
            Object.values(fires).map(({ burst }) => burst),
        );
        held.layer = hold.layer;
        return () => {
            car.remove();
            hold.release();
            held.layer = null;
        };
    }, [fires, held, scene]);
    const handle = useMemo<CarFlashesHandle>(
        () => ({
            set({
                isBodyShown,
                isSetDown,
                velocity,
                flipDirection,
                frameSeconds,
                ...bursts
            }) {
                const amounts = readBurstAmounts(bursts);
                if (isSetDown) glow.lit.age = Number.POSITIVE_INFINITY;
                else if (isBellyLit(amounts)) {
                    glow.lit.age = 0;
                    glow.lit.tilt = readFloorTilt(bursts);
                    glow.lit.amount = Math.max(amounts.floor, amounts.jump);
                } else glow.lit.age += frameSeconds;
                layBellyGlow(glow, parts.thruster, flipDirection);
                if (!isBodyShown) glow.light.isShown = false;
                if (glow.light.isShown || held.glows?.mesh.visible)
                    held.glows?.draw(camera);
                let isBurning = false;
                for (const key of fireKeys) {
                    const { burst, offset, exit } = fires[key];
                    if (isSetDown) clearBurst(burst);
                    // Keep the fire already laid in the world.
                    const amount = isBodyShown
                        ? share * amounts[amountKeys[key]]
                        : 0;
                    const burns = tickBurst(burst, {
                        amount,
                        frameSeconds,
                        exit:
                            amount > 0
                                ? {
                                      matrix: readExitMatrix(exit, offset),
                                      velocity,
                                  }
                                : undefined,
                    });
                    isBurning ||= burns;
                }
                //  A burst that went out this frame takes its cards down.
                if (isBurning || held.layer?.mesh.visible)
                    held.layer?.draw(camera);
            },
        }),
        [camera, fires, glow, held, parts, share],
    );
    useImperativeHandle(ref, () => handle, [handle]);
    return null;
}

/** One car's belly glow: how it was lit, where it is now, and the light
 *  its scene's glow layer draws. */
interface BellyGlow {
    lit: BellyGlowLit;
    at: BellyGlowAt;
    light: BellyGlowLight;
}

/** Writes the belly's glow where it is now, under `thruster` and swept
 *  against the flip's `direction`, or hides it once it has gone out. */
function layBellyGlow(
    glow: BellyGlow,
    thruster: Object3D,
    direction: Readonly<Vector3Like>,
) {
    readBellyGlow(glow.lit, glow.at);
    glow.light.isShown = glow.at.isShown;
    if (!glow.at.isShown) return;
    thruster.updateWorldMatrix(true, false);
    writeBellyGlowPlace(glow.light.place, {
        thruster: thruster.matrixWorld,
        direction,
        at: glow.at,
    });
    glow.light.brightness = glow.at.brightness;
}
