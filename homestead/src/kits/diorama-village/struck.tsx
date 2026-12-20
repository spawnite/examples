import { use, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import {
    sine,
    defineTrait,
    readTrait,
    type Entity,
    type Position,
} from "@spawnite/engine";
import { KitStillContext } from "./kitMesh";

/** A map object's blows, which a game's rules write and the kit's objects
 *  answer with a shake, a swing, a flicker, a damaged stage or a broken
 *  look: the blows it has taken, the stage they brought it down to, whether
 *  it broke, the way the last blow went, each span's blows where it breaks
 *  a span at a time, and whether what fell from it has settled. */
export const StruckTrait = defineTrait("struck", {
    hits: 0,
    /** 0 whole; each stage a step further down. */
    stage: 0,
    isBroken: false,
    aimX: 0,
    aimZ: 1,
    /** Blows each span took, for a fence or a rail, by its collider's
     *  index. */
    spans: (): readonly number[] => [],
    /** The colliders' indexes of the spans that broke. */
    brokenSpans: (): readonly number[] => [],
    /** Its fallen part or its debris has settled into a flat mark. */
    isSettled: false,
});

/** Seconds a struck object shakes after a blow. */
export const struckShakeSeconds = 0.4;

/** How far a struck object leans in its shake `seconds` after the blow, 1
 *  at most: a damped wobble of three swings, as a prop knocked in Hades
 *  rocks and settles. */
export function measureStruckShake(seconds: number) {
    if (seconds < 0 || seconds >= struckShakeSeconds) return 0;
    const left = 1 - seconds / struckShakeSeconds;
    return left * left * sine((seconds / struckShakeSeconds) * Math.PI * 6);
}

/** What `StruckShake` takes. */
export interface StruckShakeProps {
    /** The map object whose `StruckTrait` it answers. */
    entity: Entity;
    /** Its lean at the blow, about the view's z, across the camera. */
    leanRadians: number;
    /** Where it leans about, in the object's own metres.
     *  @defaultValue its foot */
    pivot?: Position;
    children: ReactNode;
}

/** Rocks `children` about `pivot` for a moment after each blow `entity`
 *  takes. They cast live while they rock and stand in the still shadow
 *  cache, the one sun shadow Low and Minimum draw, once they are upright. */
export function StruckShake({
    entity,
    leanRadians,
    pivot = [0, 0, 0],
    children,
}: StruckShakeProps) {
    const groupRef = useRef<Group>(null);
    const seenRef = useRef({ hits: -1, seconds: struckShakeSeconds });
    const isStill = use(KitStillContext);
    const [isShaking, setIsShaking] = useState(false);
    useFrame((_state, deltaSeconds) => {
        const seen = seenRef.current;
        const hits = readTrait(entity, StruckTrait)?.hits ?? 0;
        if (seenRef.current.hits >= 0 && hits > seenRef.current.hits) {
            seen.seconds = 0;
            setIsShaking(true);
        }
        //  Mended, it stands upright at once.
        else if (hits < seen.hits) seen.seconds = struckShakeSeconds;
        //  It leans only once it has left the cache, which sees a move some
        //  frames late.
        else if (isShaking) seen.seconds += deltaSeconds;
        seen.hits = hits;
        if (groupRef.current)
            groupRef.current.rotation.z =
                leanRadians * measureStruckShake(seen.seconds);
        if (isShaking && seen.seconds >= struckShakeSeconds)
            setIsShaking(false);
    });
    return (
        <group position={pivot}>
            <group ref={groupRef}>
                <group position={[-pivot[0], -pivot[1], -pivot[2]]}>
                    <KitStillContext value={isStill && !isShaking}>
                        {children}
                    </KitStillContext>
                </group>
            </group>
        </group>
    );
}

/** Seconds a broken thing that topples takes from upright to the ground,
 *  falling faster as it goes. */
export const toppleSeconds = 0.9;
