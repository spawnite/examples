import {
    IdleMotion,
    IdleMotionKind,
    PointLight,
    useEmissive,
    type PointLightObject,
    type PointLightProps,
    type Position,
    createSeededRandom,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import { MeshLambertMaterial } from "three";
import { drawBetween } from "../palette";

/** The kit's lamp iron, shared by every lantern and lamppost. */
export const iron = new MeshLambertMaterial({ color: "#1c1b24" });

/** What a lantern's light is: `PointLight`'s own values. */
export type LanternLight = Required<
    Pick<
        PointLightProps,
        "color" | "intensity" | "distance" | "flicker" | "priority"
    >
>;

/** What `Lantern` takes. */
export interface LanternProps {
    position: Position;
    light: LanternLight;
    /** Its light's share by day. @defaultValue 0.05 */
    dayShare?: number;
    /** Metres its light stands out past the glass, along +z.
     *  @defaultValue 0 */
    lightOut?: number;
    /** Whether the glass flickers with its light, as a lamppost's does; a
     *  house's door lantern's glows steady by night alone.
     *  @defaultValue `true` */
    glassFlickers?: boolean;
    /** The glass's own colour, under its glow.
     *  @defaultValue `"#ffe2b0"` */
    glassColor?: string;
    /** Swings about its hook, its cap's top, from this seed: its peak and
     *  its period drawn from Luminati's ranges, its phase its own. Left
     *  out, it hangs still. Its light stays where it hangs, so the pool
     *  on the ground holds and only its flicker moves it. */
    swingSeed?: number;
}

//  Luminati's hanging lantern sways ±0.04 to 0.07 rad about its hook over
//  3 to 4 s, its phase seeded, its light's flicker apart. Side to side,
//  across the camera, where the diorama's view reads a swing.
export const lanternSwing = {
    angleRadians: [0.04, 0.07],
    periodSeconds: [3, 4],
    //  Its cap's top, where the chain or the arm takes it.
    hook: 0.24,
} as const;

/** A swing's peak, period and start from `seed`. */
export function measureLanternSwing(seed: number) {
    const random = createSeededRandom(seed);
    return {
        angleRadians: drawBetween(random, ...lanternSwing.angleRadians),
        periodSeconds: drawBetween(random, ...lanternSwing.periodSeconds),
        seed: Math.floor(random() * 2 ** 31),
    };
}

/** A lantern hanging at `position`: an iron cap and base about a box of
 *  glass that glows with its own light from the pool, at 2.4 by night as
 *  Luminati's lantern glass does, and burns at its day share by day. */
export function Lantern({
    position,
    light,
    dayShare = 0.05,
    lightOut = 0,
    glassFlickers = true,
    glassColor = "#ffe2b0",
    swingSeed,
}: LanternProps) {
    const lampRef = useRef<PointLightObject>(null);
    const glass = useMemo(
        () =>
            new MeshLambertMaterial({
                color: glassColor,
                emissive: light.color,
            }),
        [glassColor, light.color],
    );
    useEffect(() => () => glass.dispose(), [glass]);
    useEmissive(glass, {
        night: 2.4,
        ...(glassFlickers && { light: lampRef }),
    });
    const body = (
        <>
            <mesh material={glass}>
                <boxGeometry args={[0.24, 0.3, 0.24]} />
            </mesh>
            <mesh position-y={0.2} material={iron} castShadow>
                <boxGeometry args={[0.34, 0.08, 0.34]} />
            </mesh>
            <mesh position-y={-0.18} material={iron}>
                <boxGeometry args={[0.28, 0.05, 0.28]} />
            </mesh>
        </>
    );
    return (
        <group position={position}>
            {swingSeed === undefined ? (
                body
            ) : (
                <IdleMotion
                    kind={IdleMotionKind.Sway}
                    axis={[0, 0, 1]}
                    pivot={[0, lanternSwing.hook, 0]}
                    {...measureLanternSwing(swingSeed)}
                >
                    {body}
                </IdleMotion>
            )}
            <PointLight
                ref={lampRef}
                position={[0, 0, lightOut]}
                dayShare={dayShare}
                {...light}
            />
        </group>
    );
}
