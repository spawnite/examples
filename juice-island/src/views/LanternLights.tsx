import { useFrame } from "@react-three/fiber";
import {
    calculateDaylight,
    findTimeOfDay,
    type InstancePlacement,
    PointLight,
    type PointLightObject,
    useWorld,
} from "@spawnite/engine";
import { useMemo, useRef } from "react";
import type { MeshStandardMaterial } from "three";
import { useIsRiseStarted } from "./Rising";

//  The lanterns light from sunset to sunrise, as Hay Day's and Township's
//  farm lamps do and as a Roblox tycoon turns `PointLight.Enabled` on from
//  `Lighting.ClockTime`: on by the engine's own night, so the sunset and
//  the sunrise are the island's daylight's and no second pair of hours.
//  Each is the engine's `PointLight`, and the Game's pool lights those
//  nearest the camera's focus, as many as the quality level's
//  `shadingLights`, which the app sets.

/** How far into the night `hour` is, from 0 by day to 1 once twilight is
 *  over: the engine's night share, so the lanterns come on as the sun
 *  sets, are whole by the end of dusk, and are out as it rises. */
export function readLampShare(hour: number) {
    return calculateDaylight(hour).nightShare;
}

/** Every lantern's glass, which glows by night alone. */
const lanternGlass = new Set<MeshStandardMaterial>();
/** The glass's glow at full night. */
const lanternGlassGlow = 2.4;

/** Adds a lantern's glass to the set the night lights. */
export function addLanternGlass(glass: MeshStandardMaterial) {
    glass.emissiveIntensity = 0;
    lanternGlass.add(glass);
}

/** A lantern's light: warm, as the frame's lamps are, bright enough to
 *  pool on the ground three metres under it and gone by eight metres, so
 *  two lanterns' pools barely meet. */
const lampColour = "#ffb764";
const lampCandela = 40;
const lampReach = 10;

/** Where the light sits in a lantern placed by its lowest point: its
 *  glass, up from that point and out from the post along its turn, at the
 *  island's scale of two. */
const glassRise = 0.6;
const glassReach = 0.46;

interface LanternLightsProps {
    lanterns: InstancePlacement[];
}

/** The lanterns' glow and light, eased in at sunset and out at sunrise.
 *  Each lantern is a `PointLight` of the engine's pool, dark by day, and
 *  the pool lights the ones nearest the camera's focus: two on a phone and
 *  six on a desktop, the game's `shadingLights`. The lights mount with the scene, dark by day; a dark slot
 *  costs no fragment. */
export function LanternLights({ lanterns }: LanternLightsProps) {
    const world = useWorld();
    //  Dark while the structure it hangs on waits for its rise.
    const isLit = useIsRiseStarted();
    const lights = useRef<(PointLightObject | null)[]>([]);
    const glasses = useMemo(
        () =>
            lanterns.map(
                ({ position: [x, y, z], yawRadians: turn = 0 }) =>
                    [
                        x + Math.sin(turn) * glassReach,
                        y + glassRise,
                        z + Math.cos(turn) * glassReach,
                    ] as const,
            ),
        [lanterns],
    );
    //  The night share alone lights them, whatever the weather: the
    //  engine's `dayShare` lifts a lamp under overcast, and the island's
    //  lanterns stay dark by day.
    useFrame(() => {
        const hour = findTimeOfDay(world);
        const share = hour === undefined ? 0 : readLampShare(hour);
        for (const glass of lanternGlass)
            glass.emissiveIntensity = lanternGlassGlow * share;
        for (const light of lights.current)
            if (light) light.intensity = isLit ? lampCandela * share : 0;
    });
    return glasses.map((position, index) => (
        <PointLight
            key={position.join(",")}
            ref={(light) => {
                lights.current[index] = light;
            }}
            name="lantern"
            position={position}
            color={lampColour}
            intensity={0}
            distance={lampReach}
        />
    ));
}
