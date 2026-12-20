import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Color, Vector3, type Group } from "three";
import {
    GlowSprite,
    InstancedModel,
    PointLight,
    Views,
    type InstancePlacement,
    type PointLightObject,
} from "@spawnite/engine";
//  The fire bowl's model, registered with the kit's iron.
import "../models";
import { LanternCore } from "../lantern/LanternCore";
import { PaintedFlame } from "../lantern/PaintedFlame";
import { useFrameSieges } from "../night/frameSieges";
import { stepBowlLight, type BowlLightPlace } from "./bowlLight";
import { readFortGlow } from "./fortGlow";
import { pineFortDimensions, pineFortSides, readFortPoint } from "./fortLayout";

//  A fire bowl in the fort's yard on each gate's line, so the fort reads
//  lit from the road and the plaza at night: its flame, a halo held through
//  the night's exposure and a far glint at every bowl, and the shading
//  pool's one light at the bowl nearest where the player looks. The light
//  casts no shadow, stands from the night's start to its end at one
//  strength, and gives way by rank to every keeper's carried lamp.

/** Where a bowl stands from its gateway, `fortDimensions.json`'s: in the
 *  yard on the gate's line, 2.4 m off its middle on the side away from
 *  the stair, so the road sees it through the opening and its light falls
 *  on the yard's ground, the walk's crib and the stair. It stands off the
 *  gate's path, the stair's lane and the Warden's ring round the trunk
 *  (test/pine/fortWays.test.ts). `bed` is the bed of coals the flame
 *  stands on, `models/pine-fort-brazier.py`'s rim. */
const { brazier } = pineFortDimensions;
const bowlAt = { across: brazier.across, inward: brazier.inward } as const;
const bedHeight = brazier.bed;
/** A fire bowl's open flame: wider and taller than a torch's. */
const bowlFlame = {
    height: 0.6,
    width: 0.55,
    intensity: 2.8,
    flicker: 0.08,
    framesPerSecond: 9,
} as const;
/** The drawn halo over the bed, held through the frame's exposure as a
 *  road post's is, so a bowl reads lit from the road. */
const bowlCore = {
    size: 1.6,
    intensity: 3.5,
    lightFlicker: 0.06,
    tint: new Color("#ff9a40"),
};
const glintColor = "#ff8a30";
const glintSize = 0.6;
const glintIntensity = 2.5;

/** One light, not two: the siege's paired profiles could not show a
 *  second under 0.5 ms of card time. It stands at the bowl
 *  nearest a point `lookAhead` metres before the camera, the player's
 *  character under the chase camera, and crosses to another bowl as
 *  `./bowlLight.ts` steps it.
 *  ponytail: the light pool ranks lights by the camera's focus, which no
 *  export reads, so a point ahead of the camera stands in for it. An
 *  export of the camera's focus would let the light follow the focus. */
const fireLights = 1;
const lookAhead = 5;
/** The light's warmth, a fire's, and its reach: the yard's ground, the
 *  gatehouse, the walk's crib and the stair's foot. */
const lightColor = "#ffb066";
const lightIntensity = 30;
const lightReach = 12;
/** Behind the default 3 by one step, so a landmark's light ranks ahead
 *  of it. Every carried lamp ranks far ahead (`carriedLightPriority`). */
const lightPriority = 4;

/** How many of the fort's lights a page draws: `?fortLights=` on a
 *  development page or one opened with `?profile`, so a profile prices
 *  the lights with no code edit between its arms; all elsewhere. */
function readFortLights() {
    if (typeof window === "undefined") return fireLights;
    const query = new URLSearchParams(window.location.search);
    const value = query.get("fortLights");
    if (value === null || (!import.meta.env.DEV && !query.has("profile")))
        return fireLights;
    if (!/^\d+$/.test(value) || Number(value) > fireLights)
        throw new Error(
            `?fortLights=${value} is no count of the fort's lights; give 0 to ${fireLights}.`,
        );
    return Number(value);
}

/** Where each bowl stands, on the ground `readHeight` reads. */
export function layFortBraziers(
    readHeight: (point: { x: number; z: number }) => number,
) {
    return pineFortSides.map((side) => {
        const { x, z } = readFortPoint(side, bowlAt);
        return {
            x,
            y: readHeight({ x, z }),
            z,
            yawRadians: side.yawRadians,
        };
    });
}

type Bowl = ReturnType<typeof layFortBraziers>[number];

/** One bowl's fire: its flame always, and its halo fading in with the
 *  lamps' share through the golden hour, none by day. */
function BowlFire({ bowl }: { bowl: Bowl }) {
    const sieges = useFrameSieges();
    const haloRef = useRef<Group>(null);
    const glowRef = useRef(0);
    useFrame(() => {
        if (!haloRef.current) return;
        const night = sieges.readLampShareAt(bowl.x, bowl.z);
        glowRef.current = readFortGlow(night);
        haloRef.current.visible = glowRef.current > 0;
    });
    const bed: [number, number, number] = [0, bedHeight, 0];
    const core: [number, number, number] = [0, bedHeight + 0.35, 0];
    return (
        <group position={[bowl.x, bowl.y, bowl.z]}>
            <PaintedFlame position={bed} {...bowlFlame} />
            <group ref={haloRef}>
                <LanternCore
                    position={core}
                    {...bowlCore}
                    readStrength={() => glowRef.current}
                />
            </group>
            <GlowSprite
                position={core}
                color={glintColor}
                intensity={glintIntensity}
                size={glintSize}
                minPixels={4}
            />
        </group>
    );
}

/** The fort's one fire light, over the bowl nearest where the player
 *  looks, faded across to another as `stepBowlLight` steps it, and by the
 *  lamps' share there, so it follows the sun as every lamp does: none by
 *  day, whole from the dusk. */
export function BowlLight({ bowls }: { bowls: readonly Bowl[] }) {
    const sieges = useFrameSieges();
    const lightRef = useRef<PointLightObject>(null);
    const placeRef = useRef<BowlLightPlace>({ at: -1, fade: 0 });
    const ahead = useMemo(() => new Vector3(), []);
    const distances = useMemo(() => bowls.map(() => 0), [bowls]);
    useFrame(({ camera }, deltaSeconds) => {
        const light = lightRef.current;
        if (!light) return;
        camera.getWorldDirection(ahead);
        const x = camera.position.x + ahead.x * lookAhead;
        const z = camera.position.z + ahead.z * lookAhead;
        bowls.forEach((bowl, index) => {
            distances[index] = Math.hypot(bowl.x - x, bowl.z - z);
        });
        const { at, fade } = stepBowlLight(
            placeRef.current,
            distances,
            deltaSeconds,
        );
        const bowl = bowls[at];
        light.position.set(bowl.x, bowl.y + bedHeight + 0.8, bowl.z);
        const night = sieges.readLampShareAt(bowl.x, bowl.z);
        light.intensity = lightIntensity * fade * night;
        //  Hidden while it gives none, so it holds no light slot by day.
        light.visible = light.intensity > 0;
    });
    return (
        <PointLight
            ref={lightRef}
            color={lightColor}
            intensity={0}
            distance={lightReach}
            decay={1}
            flicker={0.06}
            priority={lightPriority}
        />
    );
}

/** The fort's fire bowls, with no collider: each stands off every route,
 *  and a body passes it as it would a lamp. */
export function FortBraziers({ bowls }: { bowls: readonly Bowl[] }) {
    const instances = useMemo<InstancePlacement[]>(
        () =>
            bowls.map(({ x, y, z, yawRadians }) => ({
                position: [x, y, z],
                yawRadians,
            })),
        [bowls],
    );
    //  Whether this page draws the fire's light.
    const isLit = useMemo(() => readFortLights() > 0, []);
    return (
        <>
            <InstancedModel
                model="pine-fort-brazier"
                instances={instances}
                collider={false}
            />
            <Views>
                {bowls.map((bowl) => (
                    <BowlFire key={`${bowl.x},${bowl.z}`} bowl={bowl} />
                ))}
                {isLit && <BowlLight bowls={bowls} />}
            </Views>
        </>
    );
}
