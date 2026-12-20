import { Billboard } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import {
    PointLight,
    useLookDaylight,
    usePixelTexture,
    type PixelTexture,
    type PointLightObject,
    type PointLightProps,
    type Position,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    AdditiveBlending,
    Color,
    DataTexture,
    LinearFilter,
    MeshBasicMaterial,
    MeshLambertMaterial,
    MathUtils,
} from "three";
import { flameFrames } from "../painters/fire";

/** What a flame's light is: `PointLight`'s own values. */
export type FlameLight = Required<
    Pick<
        PointLightProps,
        "color" | "intensity" | "distance" | "flicker" | "priority"
    >
>;

/** What `Flame` takes. */
export interface FlameProps {
    /** The middle of the flame's foot. */
    position: Position;
    /** Metres across and up a frame of `atlas`. */
    size: readonly [width: number, height: number];
    /** The flame's frames, side by side. */
    atlas: PixelTexture;
    light: FlameLight;
    /** Where the light stands over the flame's foot. */
    lightHeight: number;
    /** The halo's width as a share of the flame's height. */
    haloScale: number;
    /** Sets which frame the flame starts on, so two fires burn apart. */
    seed: number;
    /** Its light's share by day. @defaultValue 1 */
    dayShare?: number;
}

//  The reference's fire is a camera-yaw card at 16 texels a metre and 12
//  frames a second, its hottest band lit at 2.4 so it blooms, behind an
//  additive glow card of `#ff8a3a` at 0.5, a quarter of it by day, that
//  flickers 0.82 to 1. The engine has no flame: this one could move there
//  whole, beside a lantern's or a window's halo that wants the same card.
export const flameProportions = {
    framesPerSecond: 12,
    coreGain: 1.6,
    //  The halo's middle over the flame's foot, a share of its height.
    haloRise: 0.4,
    haloNight: 0.5,
    haloDay: 0.125,
};

/** The halo's `emissiveIntensity`: a quarter by day of its night's, by
 *  the look's `nightShare`, times 60% of its lamp's flicker, as the
 *  engine's lantern glass takes, held to the reference's 0.82 to 1. */
export const measureHaloIntensity = (
    nightShare: number,
    flickerFactor: number,
) =>
    MathUtils.lerp(
        flameProportions.haloDay,
        flameProportions.haloNight,
        Math.min(1, nightShare),
    ) * MathUtils.clamp(1 + 0.6 * (flickerFactor - 1), 0.82, 1);

/** A soft round falloff, white at its middle, for a halo's glow: one a
 *  flame, which the flame disposes. */
export function createHaloTexture() {
    const size = 32;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1)
        for (let x = 0; x < size; x += 1) {
            const reach =
                Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
            const glow = Math.max(0, 1 - reach) ** 2;
            data.set(
                [255 * glow, 255 * glow, 255 * glow, 255],
                (y * size + x) * 4,
            );
        }
    const texture = new DataTexture(data, size, size);
    texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** What a flame at `position` reaches: its card and the halo behind it,
 *  which turn to the camera about the flame's middle, as the least and
 *  greatest corner of a box in its object's metres. */
export function measureFlameReach({
    position,
    size: [width, height],
    haloScale,
}: Pick<FlameProps, "position" | "size" | "haloScale">) {
    const halo = (height * haloScale) / 2;
    const reach = Math.max(width / 2, halo);
    const middle = position[1] + height * flameProportions.haloRise;
    return {
        min: [
            position[0] - reach,
            Math.min(position[1], middle - halo),
            position[2] - reach,
        ],
        max: [
            position[0] + reach,
            Math.max(position[1] + height, middle + halo),
            position[2] + reach,
        ],
    };
}

/** A flame on a card that turns about y to the camera, its frames on
 *  their own phase, with a halo behind it and a light from the pool. */
export function Flame({
    position,
    size: [width, height],
    atlas,
    light,
    lightHeight,
    haloScale,
    seed,
    dayShare = 1,
}: FlameProps) {
    const lampRef = useRef<PointLightObject>(null);
    const { map } = usePixelTexture(atlas);
    //  A frame of the shared atlas each, so two flames burn apart.
    const frames = useMemo(() => {
        const own = map.clone();
        own.repeat.set(1 / flameFrames, 1);
        return own;
    }, [map]);
    const flame = useMemo(
        () =>
            new MeshBasicMaterial({
                map: frames,
                alphaTest: 0.5,
                toneMapped: false,
                color: new Color(1, 1, 1).multiplyScalar(
                    flameProportions.coreGain,
                ),
            }),
        [frames],
    );
    const haloTexture = useMemo(() => createHaloTexture(), []);
    const halo = useMemo(
        () =>
            new MeshLambertMaterial({
                color: 0x000000,
                emissive: light.color,
                emissiveMap: haloTexture,
                blending: AdditiveBlending,
                transparent: true,
                depthWrite: false,
                toneMapped: false,
            }),
        [light.color, haloTexture],
    );
    useEffect(
        () => () => {
            frames.dispose();
            flame.dispose();
            halo.dispose();
        },
        [frames, flame, halo],
    );
    useEffect(() => () => haloTexture.dispose(), [haloTexture]);
    //  By the look's night share, not the lamp's day level: a fire's lamp
    //  burns whole all day, where its glow shows a quarter.
    const daylight = useLookDaylight();
    const phase = (seed % 1000) / 83;
    const clockRef = useRef(phase);
    useFrame((_, seconds) => {
        clockRef.current += seconds;
        const frame =
            Math.floor(clockRef.current * flameProportions.framesPerSecond) %
            flameFrames;
        frames.offset.x = frame / flameFrames;
        halo.emissiveIntensity = measureHaloIntensity(
            daylight.nightShare,
            lampRef.current?.flickerFactor ?? 1,
        );
    });
    const haloSize = height * haloScale;
    return (
        <group position={position}>
            <Billboard lockX lockZ>
                <mesh position-y={height / 2} material={flame}>
                    <planeGeometry args={[width, height]} />
                </mesh>
                <mesh
                    position={[0, height * flameProportions.haloRise, -0.02]}
                    material={halo}
                    renderOrder={1}
                >
                    <planeGeometry args={[haloSize, haloSize]} />
                </mesh>
            </Billboard>
            {/*  Fires burn by day and by night, as the reference's do,
                 unless a fire turns its day share down. */}
            <PointLight
                ref={lampRef}
                position={[0, lightHeight, 0]}
                color={light.color}
                intensity={light.intensity}
                distance={light.distance}
                flicker={light.flicker}
                priority={light.priority}
                dayShare={dayShare}
            />
        </group>
    );
}
