import { defineTrait, measureLength } from "@spawnite/engine/core";
import { lineRadius, pinePosition } from "../lantern/claims";
import { type NightClock, NightPhase } from "./clock";

//  The one answer to "is this point in the light", with no renderer, so the
//  room's rules and the drawn dark read the same field at the same tick:
//  past the line the Deep is dark at every hour; inside it the dark pours
//  in from the line at dusk, lies on the ground all night except inside
//  each light, and withdraws to the line at dawn. A first bell's dusk lays
//  a column of its own dark round its lantern at any hour.

/** The Pine's place on the ground, where the line is measured from, and
 *  the line's radius: the lantern's own, so a lantern may stand wherever
 *  the day holds. */
export const pine = pinePosition;
export { lineRadius };

/** A circle of light the dark stops at: a lantern or a flare's ring. */
export interface LightCircle {
    x: number;
    z: number;
    radius: number;
}

/** A carried lamp where it stands: its glow, the circle the dark stops
 *  at. */
export type LampLight = LightCircle;

/** The lit land at one moment: the lights, the carried lamps, the circles
 *  of dark the day does not reach, and the radius round the Pine inside
 *  which the dark has not reached yet. */
export interface LightField {
    /** Every light but a carried lamp: a claim's, a flare's. */
    lights: readonly LightCircle[];
    lamps: readonly LampLight[];
    /** Each first bell's column of dark: inside one the day holds no land,
     *  and every light still lights its own. */
    darks: readonly LightCircle[];
    /** Metres from the Pine the land is still lit by day: the line's
     *  radius by day, shrinking to 0 as the dark pours, 0 all night. */
    dayRadius: number;
}

/** Metres from the Pine the day still holds at `clock`: the line by day,
 *  falling to nothing over the dusk as the dark pours in, nothing at
 *  night, and back out to the line over the dawn. */
export function readDayRadius({
    phase,
    phaseSeconds,
    phaseSecondsLeft,
}: NightClock) {
    switch (phase) {
        case NightPhase.Day:
            return lineRadius;
        case NightPhase.Night:
            return 0;
        case NightPhase.Dusk:
            return (
                (lineRadius * phaseSecondsLeft) /
                (phaseSeconds + phaseSecondsLeft)
            );
        case NightPhase.Dawn:
            return (
                (lineRadius * phaseSeconds) / (phaseSeconds + phaseSecondsLeft)
            );
    }
}

/** How far `x`, `z` lies inside the land the day still holds, in metres,
 *  negative where the dark has reached it: past the day's circle round the
 *  Pine, or inside a column of dark. */
export function readDayDistance(
    { darks, dayRadius }: Pick<LightField, "darks" | "dayRadius">,
    x: number,
    z: number,
) {
    //  No day left at all is dark everywhere, the Pine's own foot too.
    if (dayRadius <= 0) return -Infinity;
    let distance = dayRadius - measureLength(x - pine.x, z - pine.z);
    for (const dark of darks)
        distance = Math.min(
            distance,
            measureLength(x - dark.x, z - dark.z) - dark.radius,
        );
    return distance;
}

/** How far `x`, `z` lies inside the lit land, in metres, negative in the
 *  dark: the day, every light and every carried lamp's glow. */
export function readLightDistance(field: LightField, x: number, z: number) {
    return Math.max(
        readSettledLightDistance(field, x, z),
        readNearestEdge(field.lamps, x, z),
    );
}

/** How far `x`, `z` lies inside a light no player carries, a lantern's, or
 *  the day: negative outside them. */
export function readSettledLightDistance(
    field: LightField,
    x: number,
    z: number,
) {
    return Math.max(
        readDayDistance(field, x, z),
        readNearestEdge(field.lights, x, z),
    );
}

/** How far `x`, `z` lies inside the nearest of `circles`, negative outside
 *  all of them. */
function readNearestEdge(
    circles: readonly LightCircle[],
    x: number,
    z: number,
) {
    let distance = -Infinity;
    for (const circle of circles)
        distance = Math.max(
            distance,
            circle.radius - measureLength(x - circle.x, z - circle.z),
        );
    return distance;
}

/** Whether `x`, `z` stands in any light. */
export const isInLight = (field: LightField, x: number, z: number) =>
    readLightDistance(field, x, z) >= 0;

/** On the night's entity where the scene draws the Deep and the dark rim,
 *  so a page in a room draws the dark the room opened. */
export const DeepDarkTrait = defineTrait("nightDeepDark", {});
