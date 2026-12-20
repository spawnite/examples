import {
    setLightingHour,
    useControlled,
    useTrait,
    useWorld,
    type MoonPath,
} from "@spawnite/engine";
import { useLayoutEffect, useMemo } from "react";
import { CarTrait } from "../../car/car";
import { Side, SideTrait } from "../../rules/sides";
import { lobbyLight } from "./lobbyLight";
import { matchLight } from "./matchLight";

/** The engine's night rig gives the court a single shadowed key.
 * Hold the clock still and set the path to reach the beach sun at this hour. */
export const courtHour = 22;

const riseHour = 18;
const setHour = 6;
const phase = (Math.PI * (courtHour - riseHour)) / (24 - riseHour + setHour);
const [sunX, sunY, sunZ] = lobbyLight.sun.direction;

/** The bearing turns from +z toward +x. At night alone, the key
 * represents the nearer bank of floods behind each team's left shoulder. */
export function readCourtMoonPath(side: Side): MoonPath {
    const behind = side === Side.Orange ? -Math.PI / 2 : Math.PI / 2;
    return {
        riseHour,
        setHour,
        bearingRadians: matchLight.sunlit
            ? Math.atan2(sunX, sunZ)
            : behind - matchLight.flood.bearingOffsetRadians,
        peakElevationRadians: matchLight.sunlit
            ? Math.asin(sunY) / Math.sin(phase)
            : matchLight.flood.peakElevationRadians,
        bearingSpanRadians: 0,
    };
}

/** Unit vector from the ground to the live key in world space.
 * The zero-span engine path rises through a half circle over 12 hours. */
export function readCourtKeyDirection(side: Side) {
    const { bearingRadians, peakElevationRadians } = readCourtMoonPath(side);
    const elevation = peakElevationRadians * Math.sin(phase);
    const across = Math.cos(elevation);
    return {
        x: across * Math.sin(bearingRadians),
        y: Math.sin(elevation),
        z: across * Math.cos(bearingRadians),
    };
}

/** Only the night comparison needs the page's side. An unseated
 * player sees the orange end in practice. */
export function useCourtMoonPath(): MoonPath {
    const [car] = useControlled(CarTrait);
    const side = useTrait(car, SideTrait)?.side ?? Side.Orange;
    return useMemo(() => readCourtMoonPath(side), [side]);
}

/** Holds this page's light, sky and moon at `courtHour`. */
export function CourtNight() {
    const world = useWorld();
    useLayoutEffect(() => {
        setLightingHour(world, courtHour);
        return () => setLightingHour(world, null);
    }, [world]);
    return null;
}
