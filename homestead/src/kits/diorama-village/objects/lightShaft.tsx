import { Billboard } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import {
    colorField,
    defineMapObject,
    SpotLight,
    useLookDaylight,
    type MapObjectViewProps,
    type SpotLightObject,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useEffect, useMemo, useRef } from "react";
import {
    AdditiveBlending,
    Color,
    DataTexture,
    LinearFilter,
    MeshBasicMaterial,
} from "three";
import { measureOutsideDaylight } from "../cave";
import { GlowPool, useGlowMaterial } from "./glow";

export const lightShaftFields = z.strictObject({
    height: z
        ._default(z.number().check(z.gte(2), z.lte(16)), 7)
        .check(
            z.describe(
                "Metres from the floor up to the crack in the roof it falls from.",
            ),
        ),
    width: z
        ._default(z.number().check(z.gte(0.4), z.lte(4)), 1.4)
        .check(z.describe("Metres across the shaft at the floor.")),
    color: colorField({ default: "#fff0c4" }).check(
        z.describe("The daylight's colour."),
    ),
});

//  Forager's and Roots of Pacha's crystal rooms set a landmark under a
//  beam from a crack overhead. The shaft is the day's: whole by day,
//  gone by night, easing through the twilight.
export const lightShaftProportions = {
    /** The shaft's width at the roof, a share of its foot's. */
    topShare: 0.55,
    cardGain: 0.55,
    poolGain: 1.1,
    light: { intensity: 22, angleRadians: 0.42, penumbra: 0.6 },
};

/** A soft beam's falloff: clear at its sides and fading toward its foot,
 *  white over it, for an additive card. */
function createBeamTexture() {
    const width = 16;
    const height = 32;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
            const across = 1 - Math.abs((x + 0.5) / width - 0.5) * 2;
            const along = 0.35 + 0.65 * ((y + 0.5) / height);
            const value = 255 * across ** 1.5 * along;
            data.set([value, value, value, 255], (y * width + x) * 4);
        }
    const texture = new DataTexture(data, width, height);
    texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** A shaft of daylight falling from a crack in a cave's roof onto the
 *  floor, with the pool it lights there, by the hour outside. */
function LightShaftView({
    fields,
}: MapObjectViewProps<typeof lightShaftFields>) {
    const { height, width } = fields;
    const lampRef = useRef<SpotLightObject>(null);
    const daylight = useLookDaylight();
    const pool = useGlowMaterial("#ffffff", 1);
    const beam = useMemo(() => {
        const map = createBeamTexture();
        return new MeshBasicMaterial({
            map,
            blending: AdditiveBlending,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
        });
    }, []);
    useEffect(
        () => () => {
            beam.map?.dispose();
            beam.dispose();
        },
        [beam],
    );
    const color = useMemo(() => new Color(fields.color), [fields.color]);
    useFrame(() => {
        const share = measureOutsideDaylight(daylight.hour);
        beam.color
            .copy(color)
            .multiplyScalar(lightShaftProportions.cardGain * share);
        pool.color
            .copy(color)
            .multiplyScalar(lightShaftProportions.poolGain * share);
        if (lampRef.current)
            lampRef.current.intensity =
                lightShaftProportions.light.intensity * share;
    });
    //  The card tapers from its foot to the crack, a trapezoid turned to
    //  the camera about the vertical.
    const geometry = useMemo(() => {
        const top = (width * lightShaftProportions.topShare) / 2;
        const foot = width / 2;
        const positions = new Float32Array([
            -foot,
            0,
            0,
            foot,
            0,
            0,
            top,
            height,
            0,
            -top,
            height,
            0,
        ]);
        return { positions, uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) };
    }, [width, height]);
    return (
        <>
            <Billboard lockX lockZ>
                <mesh material={beam} renderOrder={1}>
                    <bufferGeometry>
                        <bufferAttribute
                            attach="attributes-position"
                            args={[geometry.positions, 3]}
                        />
                        <bufferAttribute
                            attach="attributes-uv"
                            args={[geometry.uvs, 2]}
                        />
                        <bufferAttribute
                            attach="index"
                            args={[new Uint16Array([0, 1, 2, 0, 2, 3]), 1]}
                        />
                    </bufferGeometry>
                </mesh>
            </Billboard>
            <GlowPool
                position={[0, 0.03, 0]}
                size={[width * 1.6, width * 1.6]}
                material={pool}
            />
            <SpotLight
                ref={lampRef}
                position={[0, height, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                color={fields.color}
                intensity={lightShaftProportions.light.intensity}
                distance={height + 3}
                angleRadians={lightShaftProportions.light.angleRadians}
                penumbra={lightShaftProportions.light.penumbra}
                priority={0}
            />
        </>
    );
}

export const lightShaft = defineMapObject("light-shaft", {
    category: "lights",
    icon: { glyph: "⇣", color: "#fff0c4" },
    scales: false,
    help: "A shaft of daylight falling from a crack in a cave's roof onto the floor, gone by night.",
    fields: lightShaftFields,
    build: ({ fields }) => ({
        bounds: {
            size: [fields.width * 1.6, fields.height, fields.width * 1.6],
            offset: [0, fields.height / 2, 0],
        },
    }),
    view: LightShaftView,
});
