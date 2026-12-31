import { useFrame } from "@react-three/fiber";
import {
    isMotionReduced,
    QualityLevel,
    setLightingHour,
    useActiveQualityLevel,
    useSettings,
    useWorld,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import type { Mesh } from "three";
import { readIslandGround, useIslandSurface } from "../views/islandGround";
import { woodworkMaterial } from "../views/woodwork";
import { Coast, createBay, createBeach } from "./bay";
import { createBeachProps } from "./ground/beachProps";
import { createGroundTexture } from "./ground/groundTexture";
import { createGroundMaterial, createSeaMaterial } from "./ground/materials";
import { ferryHull, ferryRollSpeed } from "./layout";
import { readHomeGround, readShoreStage, ShoreStage } from "./shore";
import { useMarket } from "./useMarket";
import { useShoreReveal } from "./useShoreReveal";

export const marketHour = 10;

/** Milliseconds a frame spends on the coast before it is bought. */
const prepareMilliseconds = 2.5;

function createMarketGround() {
    const pattern = createGroundTexture();
    const beach = createGroundMaterial(pattern);
    return {
        beach,
        dispose() {
            pattern.dispose();
            beach.dispose();
        },
    };
}

export function MarketBay() {
    const world = useWorld();
    // Keep the crew in the same daylight as the painted beach, even in
    // a room that has been serving shoppers for a full day.
    useEffect(() => {
        setLightingHour(world, marketHour);
        return () => setLightingHour(world, null);
    }, [world]);
    useIslandSurface();
    const ground = readIslandGround(world);
    const quality = useActiveQualityLevel();
    const coarse = quality === QualityLevel.Minimum;
    const reduced = useSettings(isMotionReduced);
    const stage = readShoreStage(useMarket());
    const isShoreOpen = stage === ShoreStage.Open;
    const { secondsRef } = useShoreReveal(stage);
    const home = useMemo(
        () =>
            isShoreOpen
                ? null
                : {
                      beach: createBeach(readHomeGround(ground), coarse),
                      sea: createBay(coarse),
                  },
        [ground, coarse, isShoreOpen],
    );
    useEffect(
        () => () => {
            home?.beach.dispose();
            home?.sea.dispose();
        },
        [home],
    );
    const isShown = stage !== ShoreStage.Home;
    const coast = useMemo(
        () => (isShown ? new Coast({ ground, coarse }) : null),
        [ground, coarse, isShown],
    );
    useEffect(() => () => coast?.dispose(), [coast]);
    const shape = home ?? coast?.readShape();
    const paint = useMemo(() => createMarketGround(), []);
    const sea = useMemo(
        () => createSeaMaterial(coarse, reduced),
        [coarse, reduced],
    );
    useEffect(
        () => () => {
            sea.material.dispose();
            sea.ripples?.dispose();
        },
        [sea],
    );
    useEffect(() => () => paint.dispose(), [paint]);
    const props = useMemo(
        () => createBeachProps(readHomeGround(ground)),
        [ground],
    );
    useEffect(() => () => props.dispose(), [props]);
    const waterRef = useRef<Mesh>(null);
    const isMovingRef = useRef(false);
    useFrame(({ clock }) => {
        const { ripples, seconds } = sea;
        if (ripples) {
            // Each time the ferry rolls through level, the descending
            // side pushes water away from the bow, beam and stern.
            const roll = (time: number) =>
                Math.floor((time * ferryRollSpeed) / Math.PI);
            const halfTurn = roll(clock.elapsedTime);
            if (halfTurn !== roll(seconds.value)) {
                const x = ferryHull[0] + (halfTurn % 2 ? 0.83 : -0.83);
                for (const offset of [-0.86, 0, 0.86]) {
                    ripples.splash({
                        x,
                        z: ferryHull[1] + offset,
                        radius: 0.53,
                        speed: -1.25,
                    });
                }
            }
            ripples.advance(Math.max(0, clock.elapsedTime - seconds.value));
        }
        seconds.value = reduced ? 0 : clock.elapsedTime;
        if (waterRef.current)
            waterRef.current.position.y = reduced
                ? 0
                : 0.04 * Math.sin(clock.elapsedTime * 1.4);
        if (!isShoreOpen) coast?.prepare(prepareMilliseconds);
        else if (secondsRef.current < Infinity) coast?.draw(secondsRef.current);
        else if (isMovingRef.current) coast?.draw(Infinity);
        isMovingRef.current = secondsRef.current < Infinity;
    });
    return (
        <>
            <mesh
                name="market beach"
                geometry={shape?.beach}
                material={paint.beach}
            />
            <mesh
                name="beach props"
                geometry={props}
                material={woodworkMaterial}
                receiveShadow
            />
            <mesh
                name="market bay"
                ref={waterRef}
                geometry={shape?.sea}
                material={sea.material}
            />
        </>
    );
}
