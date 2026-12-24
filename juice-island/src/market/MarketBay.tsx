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
import { Matrix4, type InstancedMesh, type Mesh } from "three";
import { readIslandGround, useIslandSurface } from "../views/islandGround";
import { hashPoint } from "../views/scatter";
import { woodworkMaterial } from "../views/woodwork";
import { Coast, createBay, createBeach } from "./bay";
import { createBeachProps } from "./ground/beachProps";
import { createGroundTexture } from "./ground/groundTexture";
import { createGroundMaterial, createSeaMaterial } from "./ground/materials";
import { readHomeGround, readShoreStage, ShoreStage } from "./shore";
import { useMarket } from "./useMarket";
import { useShoreReveal } from "./useShoreReveal";

export const marketHour = 10;

/** Milliseconds a frame spends on the coast before it is bought. */
const prepareMilliseconds = 2.5;

interface SunlightProps {
    count: number;
    isShoreOpen: boolean;
}

function Sunlight({ count, isShoreOpen }: SunlightProps) {
    const streaks = useRef<InstancedMesh>(null);
    const matrix = useMemo(() => new Matrix4().makeRotationX(-Math.PI / 2), []);
    const reduced = useSettings(isMotionReduced);
    const spots = useMemo(
        () =>
            Array.from({ length: count }, (_, index) => {
                const width = isShoreOpen ? 60 : 42;
                const x = hashPoint(index, 3, 7) * width - 38;
                const z =
                    index % 2
                        ? 16.5 + hashPoint(index, 4, 8) * 14
                        : -10.4 - hashPoint(index, 4, 8) * 18;
                return {
                    x,
                    z,
                    phase: hashPoint(index, 2, 3) * Math.PI * 2,
                    width: 0.2 + hashPoint(index, 6, 4) * 0.65,
                };
            }),
        [count, isShoreOpen],
    );
    useFrame(({ clock }) => {
        const mesh = streaks.current;
        if (!mesh) return;
        const time = reduced ? 0 : clock.elapsedTime;
        let visible = 0;
        for (const { x, z, phase, width } of spots) {
            const beat = Math.sin(phase + time * (1 + width));
            if (beat < 0.45) continue;
            const amount = (beat - 0.45) / 0.55;

            matrix.elements[0] = amount * width;
            matrix.elements[6] = -0.105 * amount;
            matrix.setPosition(
                x + 0.18 * Math.sin(time + phase),
                0.047,
                z + 0.1 * Math.cos(time + phase),
            );
            mesh.setMatrixAt(visible++, matrix);
        }
        mesh.count = visible;
        mesh.instanceMatrix.needsUpdate = true;
    });
    return (
        <instancedMesh
            name="sun on the bay"
            ref={streaks}
            args={[undefined, undefined, count]}
            frustumCulled={false}
        >
            <circleGeometry args={[1, 6, 0, Math.PI * 2]} />
            <meshBasicMaterial
                color="#ddffff"
                transparent
                opacity={0.64}
                depthWrite={false}
            />
        </instancedMesh>
    );
}

function createMarketGround() {
    const pattern = createGroundTexture();
    const beach = createGroundMaterial(pattern);
    const sea = createSeaMaterial(pattern);
    return {
        beach,
        sea,
        dispose() {
            pattern.dispose();
            beach.dispose();
            sea.material.dispose();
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
    useEffect(() => () => paint.dispose(), [paint]);
    const props = useMemo(
        () => createBeachProps(readHomeGround(ground)),
        [ground],
    );
    useEffect(() => () => props.dispose(), [props]);
    const water = useRef<Mesh>(null);
    const isMovingRef = useRef(false);
    useFrame(({ clock }) => {
        paint.sea.seconds.value = reduced ? 0 : clock.elapsedTime;
        if (water.current)
            water.current.position.y = reduced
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
                ref={water}
                geometry={shape?.sea}
                material={paint.sea.material}
            />
            {!coarse && (
                <Sunlight
                    count={quality === QualityLevel.Low ? 144 : 208}
                    isShoreOpen={isShoreOpen}
                />
            )}
        </>
    );
}
