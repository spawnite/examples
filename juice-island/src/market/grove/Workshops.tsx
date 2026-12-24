import { useFrame } from "@react-three/fiber";
import { useSettings, isMotionReduced } from "@spawnite/engine";
import { type ReactNode, useRef } from "react";
import type { Group } from "three";
import { grow, growthSeconds } from "./growth";
import { plateau } from "../../land/layout";
import { woodworkMaterial } from "../../views/woodwork";
import { marketSpots } from "../layout";
import { type Market, isBuilt, MarketSite } from "../market";
import {
    createHut,
    createCompost,
    createPress,
    createLimeStamp,
    createBottleStamp,
} from "./workshopModels";
import { compostAnchor } from "./anchors";
import { Freezer } from "./Freezer";
import type { FreezerStock } from "./freezerMotion";

const hut = createHut();
const compost = createCompost();
const press = createPress();
const limeStamp = createLimeStamp();
const bottleStamp = createBottleStamp();

type WorkshopStock = Pick<Market, "built" | "compost" | "hopper" | "spout"> &
    FreezerStock;

interface RiseProps {
    built: boolean;
    children: ReactNode;
}

/** Raises a new purchase out of the ground. A loaded one stands already. */
function Rise({ built, children }: RiseProps) {
    const riseRef = useRef<Group>(null);
    const ageSecondsRef = useRef(built ? Infinity : 0);
    const reduced = useSettings(isMotionReduced);
    useFrame((_, deltaSeconds) => {
        if (!built) ageSecondsRef.current = 0;
        if (!riseRef.current || ageSecondsRef.current >= growthSeconds) return;
        ageSecondsRef.current = reduced
            ? growthSeconds
            : ageSecondsRef.current + deltaSeconds;
        grow(riseRef.current, ageSecondsRef.current);
    });
    if (!built) return null;
    return (
        <group position-y={plateau} ref={riseRef}>
            {children}
        </group>
    );
}

interface WorkshopsProps {
    children?: ReactNode;
    market: WorkshopStock;
}
export function Workshops({ market, children }: WorkshopsProps) {
    const { basket, pressBody, freezerBody } = marketSpots;
    return (
        <>
            {market.compost && (
                <mesh
                    position={[compostAnchor[0], plateau, compostAnchor[2]]}
                    scale-x={0.72}
                    geometry={compost}
                    material={woodworkMaterial}
                />
            )}
            <Rise built={isBuilt(market, MarketSite.Press)}>
                <mesh
                    position={[basket[0], 0, basket[1] + 3.5]}
                    geometry={hut}
                    material={woodworkMaterial}
                />
                <group position={[pressBody[0], 0, pressBody[1]]}>
                    <mesh geometry={press} material={woodworkMaterial} />
                    <mesh
                        geometry={limeStamp}
                        material={woodworkMaterial}
                        visible={market.hopper === 0}
                    />
                    <mesh
                        geometry={bottleStamp}
                        material={woodworkMaterial}
                        visible={market.spout === 0}
                    />
                    {children}
                </group>
            </Rise>
            <Rise built={isBuilt(market, MarketSite.Freezer)}>
                <group position={[freezerBody[0], 0, freezerBody[1]]}>
                    <Freezer market={market} />
                </group>
            </Rise>
        </>
    );
}
