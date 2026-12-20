import { useFrame } from "@react-three/fiber";
import {
    colorField,
    defineMapObject,
    PointLight,
    useLookDaylight,
    type MapObjectViewProps,
    type PointLightObject,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useRef } from "react";
import { Color } from "three";
import { measureOutsideDaylight, readOutsideLight } from "../cave";
import { GlowPool, useGlowMaterial } from "./glow";

export const doorGlowFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(1), z.lte(6)), 2.2)
        .check(z.describe("Metres across the pool of light on the floor.")),
    depth: z
        ._default(z.number().check(z.gte(1), z.lte(8)), 3)
        .check(z.describe("Metres the pool reaches along z, into the room.")),
    dayColor: colorField({ default: "#ffe2a8" }).check(
        z.describe("The light through the door by day."),
    ),
    nightColor: colorField({ default: "#5a78e0" }).check(
        z.describe("The light through the door by night, a dusk blue."),
    ),
});

//  Stardew Valley's mine ladder and Core Keeper's exits read as the
//  brightest patch of floor, so a player finds the way out in the dark.
//  The light keeps the hour outside: daylight by day and dusk blue by
//  night, a third as strong. The light hangs at a door's lintel: lower,
//  a dog or a character standing in the pool comes within a metre of it
//  and burns white, while the pool keeps the floor bright on its own.
export const doorGlowLight = {
    intensity: 9,
    nightShare: 0.35,
    distance: 7,
    height: 2.8,
    poolGain: 0.9,
};

const color = new Color();

/** A door's light on the floor in a cave: a pool of the hour outside and
 *  a light over it from the pool. */
function DoorGlowView({ fields }: MapObjectViewProps<typeof doorGlowFields>) {
    const lampRef = useRef<PointLightObject>(null);
    const material = useGlowMaterial("#ffffff", 1);
    const daylight = useLookDaylight();
    useFrame(() => {
        const share = measureOutsideDaylight(daylight.hour);
        const strength =
            doorGlowLight.nightShare + (1 - doorGlowLight.nightShare) * share;
        readOutsideLight(
            daylight.hour,
            fields.dayColor,
            fields.nightColor,
            color,
        );
        material.color
            .copy(color)
            .multiplyScalar(doorGlowLight.poolGain * strength);
        if (lampRef.current) {
            lampRef.current.color.copy(color);
            lampRef.current.intensity = doorGlowLight.intensity * strength;
        }
    });
    return (
        <>
            <GlowPool
                position={[0, 0.02, 0]}
                size={[fields.width, fields.depth]}
                material={material}
            />
            <PointLight
                ref={lampRef}
                position={[0, doorGlowLight.height, 0]}
                color={fields.dayColor}
                intensity={doorGlowLight.intensity}
                distance={doorGlowLight.distance}
                priority={2}
            />
        </>
    );
}

export const doorGlow = defineMapObject("door-glow", {
    category: "lights",
    icon: { glyph: "◌", color: "#ffe2a8" },
    scales: false,
    help: "The light through a cave's door, lying on the floor at its foot: daylight by day and dusk blue by night.",
    fields: doorGlowFields,
    build: ({ fields }) => ({
        bounds: {
            size: [fields.width, doorGlowLight.height, fields.depth],
            offset: [0, doorGlowLight.height / 2, 0],
        },
    }),
    view: DoorGlowView,
});
