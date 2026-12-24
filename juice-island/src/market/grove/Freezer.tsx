import { useFrame } from "@react-three/fiber";
import {
    isMotionReduced,
    readUnixSeconds,
    useEvent,
    useSettings,
    useWorld,
} from "@spawnite/engine";
import { useMemo, useRef } from "react";
import {
    DoubleSide,
    type Group,
    type InstancedMesh,
    type Mesh,
    type RingGeometry,
} from "three";
import { plateau } from "../../land/layout";
import { woodworkMaterial } from "../../views/woodwork";
import { createLimeGeometry } from "../cues/goods";
import { createPopGeometry } from "../cues/pop";
import { marketSpots } from "../layout";
import { MarketAction, MarketMovedEvent, MarketSite } from "../market";
import {
    createFlake,
    createFreezer,
    createFreezerLimeStamp,
    createFreezerShade,
    createFrost,
    createLid,
    createMold,
    createPopFill,
    createPopStamp,
    flakeCentre,
    lidRest,
    readFillCount,
    windowCentre,
    windowRadius,
} from "./freezerModel";
import {
    createFreezerMotion,
    freezerTraySize,
    frostCount,
    type FreezerStock,
} from "./freezerMotion";
import { dialTilt } from "./workshopModels";

const body = createFreezer();
const lid = createLid();
const mold = createMold();
const fill = createPopFill();
const flake = createFlake();
const limeStamp = createFreezerLimeStamp();
const popStamp = createPopStamp();
const frost = createFrost();
const shade = createFreezerShade();
const lime = createLimeGeometry();
const pop = createPopGeometry();
const flakeTurn = 2.4;

interface FreezerProps {
    market: FreezerStock;
}

export function Freezer({ market }: FreezerProps) {
    const world = useWorld();
    const reduced = useSettings(isMotionReduced);
    const motion = useMemo(() => createFreezerMotion(), []);
    const fruitRef = useRef<InstancedMesh>(null);
    const popsRef = useRef<InstancedMesh>(null);
    const frostRef = useRef<InstancedMesh>(null);
    const bodyRef = useRef<Group>(null);
    const lidRef = useRef<Mesh>(null);
    const flakeRef = useRef<Mesh>(null);
    const dialRef = useRef<RingGeometry>(null);
    useEvent(MarketMovedEvent, ({ record }) => {
        if (record.site !== MarketSite.Freezer) return;
        if (record.action === MarketAction.Feed)
            motion.feed(record.stockIndex, readUnixSeconds(world));
        if (
            record.action === MarketAction.Freeze ||
            record.action === MarketAction.Build
        )
            motion.freeze(readUnixSeconds(world));
    });
    useFrame((_, deltaSeconds) => {
        if (
            !fruitRef.current ||
            !popsRef.current ||
            !frostRef.current ||
            !bodyRef.current ||
            !lidRef.current ||
            !flakeRef.current ||
            !dialRef.current
        )
            return;
        const {
            share,
            fill: frozen,
            lift,
            shake,
            bounce,
            working,
        } = motion.draw({
            market,
            fruit: fruitRef.current,
            pops: popsRef.current,
            frost: frostRef.current,
            nowSeconds: readUnixSeconds(world),
            reduced,
        });
        const { thetaSegments } = dialRef.current.parameters;
        dialRef.current.setDrawRange(0, Math.round(share * thetaSegments) * 6);
        fill.setDrawRange(0, readFillCount(frozen));
        bodyRef.current.scale.set(1 - bounce * 0.6, 1 + bounce, 1);
        bodyRef.current.rotation.z = shake * 0.008;
        // The lid tips west, off the pop's way up and the lime's way in.
        lidRef.current.position.set(
            lidRest[0] - lift * 0.85,
            lidRest[1] + lift * 0.8,
            lidRest[2],
        );
        lidRef.current.rotation.set(-lift * 0.3, 0, lift + shake * 0.075);
        if (working && !reduced)
            flakeRef.current.rotation.z -= deltaSeconds * flakeTurn;
    });
    const [x, z] = marketSpots.freezerBody;
    return (
        <>
            <mesh geometry={shade}>
                <meshBasicMaterial
                    color="#341b15"
                    vertexColors
                    transparent
                    opacity={0.5}
                    depthWrite={false}
                />
            </mesh>
            <group ref={bodyRef}>
                <mesh geometry={body} material={woodworkMaterial} />
                <mesh
                    ref={lidRef}
                    geometry={lid}
                    material={woodworkMaterial}
                    position={lidRest}
                />
                <mesh
                    geometry={limeStamp}
                    material={woodworkMaterial}
                    visible={market.freezerFruit === 0}
                />
                <mesh
                    geometry={popStamp}
                    material={woodworkMaterial}
                    visible={market.frozenPops === 0}
                />
                <mesh ref={flakeRef} geometry={flake} position={flakeCentre}>
                    <meshBasicMaterial
                        vertexColors
                        side={DoubleSide}
                        toneMapped={false}
                    />
                </mesh>
                <group position={windowCentre} rotation-x={dialTilt}>
                    <mesh geometry={mold}>
                        <meshBasicMaterial
                            vertexColors
                            side={DoubleSide}
                            toneMapped={false}
                        />
                    </mesh>
                    <mesh geometry={fill}>
                        <meshBasicMaterial
                            vertexColors
                            side={DoubleSide}
                            toneMapped={false}
                        />
                    </mesh>
                    <mesh position-z={0.055}>
                        <ringGeometry
                            ref={dialRef}
                            args={[
                                windowRadius - 0.09,
                                windowRadius,
                                60,
                                1,
                                Math.PI / 2,
                                -Math.PI * 2,
                            ]}
                        />
                        <meshBasicMaterial
                            color="#54f0ff"
                            side={DoubleSide}
                            toneMapped={false}
                        />
                    </mesh>
                </group>
            </group>
            <group position={[-x, -plateau, -z]}>
                <instancedMesh
                    ref={fruitRef}
                    args={[lime, woodworkMaterial, freezerTraySize]}
                    frustumCulled={false}
                />
                <instancedMesh
                    ref={popsRef}
                    args={[pop, woodworkMaterial, freezerTraySize]}
                    frustumCulled={false}
                />
                <instancedMesh
                    ref={frostRef}
                    args={[frost, woodworkMaterial, frostCount]}
                    frustumCulled={false}
                />
            </group>
        </>
    );
}
