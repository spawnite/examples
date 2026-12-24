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
    type InstancedMesh,
    type Mesh,
    type RingGeometry,
} from "three";
import { plateau } from "../../land/layout";
import { woodworkMaterial } from "../../views/woodwork";
import { createBottleGeometry, createLimeGeometry } from "../cues/goods";
import { marketSpots } from "../layout";
import { type Market, MarketAction, MarketMovedEvent } from "../market";
import { createPressMotion, setDial, traySize } from "./pressMotion";
import { dialCentre, dialTilt } from "./workshopModels";

const bottles = createBottleGeometry();
const lime = createLimeGeometry();

interface PressCycleProps {
    market: Pick<Market, "hopper" | "spout" | "bottleAtSeconds" | "pressLevel">;
}

export function PressCycle({ market }: PressCycleProps) {
    const world = useWorld();
    const reduced = useSettings(isMotionReduced);
    const motion = useMemo(() => createPressMotion(), []);
    const fruitRef = useRef<InstancedMesh>(null);
    const outputRef = useRef<InstancedMesh>(null);
    const dialRef = useRef<RingGeometry>(null);
    const liquidRef = useRef<Mesh>(null);
    const capRef = useRef<Mesh>(null);
    useEvent(MarketMovedEvent, ({ record }) => {
        if (record.action === MarketAction.Feed)
            motion.feed(record.stockIndex, readUnixSeconds(world));
        if (record.action === MarketAction.Bottle)
            motion.bottle(readUnixSeconds(world));
    });
    useFrame(() => {
        if (
            !fruitRef.current ||
            !outputRef.current ||
            !dialRef.current ||
            !capRef.current ||
            !liquidRef.current
        )
            return;
        const reading = motion.draw({
            market,
            fruit: fruitRef.current,
            bottles: outputRef.current,
            nowSeconds: readUnixSeconds(world),
            reduced,
        });
        setDial({
            reading,
            dial: dialRef.current,
            liquid: liquidRef.current,
            cap: capRef.current,
        });
    });
    const [x, z] = marketSpots.pressBody;
    return (
        <>
            <group position={[-x, -plateau, -z]}>
                <instancedMesh
                    ref={fruitRef}
                    args={[lime, woodworkMaterial, traySize]}
                    frustumCulled={false}
                />
                <instancedMesh
                    ref={outputRef}
                    args={[bottles, woodworkMaterial, traySize]}
                    frustumCulled={false}
                />
            </group>
            <group position={dialCentre} rotation-x={dialTilt}>
                <mesh position-z={0.045}>
                    <ringGeometry
                        ref={dialRef}
                        args={[0.54, 0.635, 60, 1, Math.PI / 2, -Math.PI * 2]}
                    />
                    <meshBasicMaterial
                        color="#d6ff3a"
                        side={DoubleSide}
                        toneMapped={false}
                    />
                </mesh>
                <mesh ref={liquidRef} position-z={0.112}>
                    <boxGeometry />
                    <meshBasicMaterial color="#ffcc19" toneMapped={false} />
                </mesh>
                <mesh ref={capRef} position-z={0.13}>
                    <boxGeometry args={[0.38, 0.17, 0.07]} />
                    <meshBasicMaterial color="#ff4a2e" toneMapped={false} />
                </mesh>
            </group>
        </>
    );
}
