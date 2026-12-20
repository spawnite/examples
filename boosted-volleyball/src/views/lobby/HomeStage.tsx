import { lobbyLight } from "../light/lobbyLight";
import { PointLight } from "@spawnite/engine";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { LeaverCar } from "./LeaverCar";
import { useHomeStage } from "../venue/useSceneWhere";
import { homeStage } from "./lobbyStage";
import { readHomeSand, StageSand } from "./homeSand";
import { useAppliedArena } from "../court/useAppliedArena";

// The key and rim pick out the cars against the beach. The ground
// itself takes the same light as the surrounding shore.
const own = homeStage.lineups[0][0];
const ParkingBays = lazy(() => import("./ParkingBays"));

/** Light reflected off the beach fills the front of the car. The sun lights the roof and fenders. */
export const stageLights = {
    key: {
        color: "#ffede0",
        at: { x: own.x - 1.95, y: 1.26, z: own.z + 0.75 },
        intensity: 50 * lobbyLight.sand.gain,
        distance: 7,
    },
    rim: {
        color: lobbyLight.sun.color,
        at: {
            x: own.x + 12 * lobbyLight.sun.direction[0],
            y: 12 * lobbyLight.sun.direction[1],
            z: own.z + 12 * lobbyLight.sun.direction[2],
        },
        intensity: 7.4 * 12 ** 2 * lobbyLight.sun.gain,
        distance: 28,
    },
} as const;

function HomeSand({ shown }: { shown: boolean }) {
    const numbers = useAppliedArena();
    const patch = useMemo(() => numbers && readHomeSand(numbers), [numbers]);
    useEffect(() => () => patch?.dispose(), [patch]);
    return patch && <StageSand geometry={patch} shown={shown} />;
}

/** The beach foreground and the lights on the lobby's parked cars. */
export function HomeStage() {
    const { isShown: isLobbyShown, localBody } = useHomeStage();
    // A direct join creates no beach. Once opened, keep the program
    // and buffers until this world leaves, even while playing.
    const [visited, setVisited] = useState(false);
    useEffect(() => {
        if (isLobbyShown) setVisited(true);
    }, [isLobbyShown]);
    if (!visited && !isLobbyShown) return null;
    const { key, rim } = stageLights;
    return (
        <group name="home stage">
            <Suspense fallback={null}>
                <HomeSand shown={isLobbyShown} />
            </Suspense>
            <Suspense fallback={null}>
                {localBody && <LeaverCar bodyKey={localBody} />}
            </Suspense>
            {isLobbyShown && (
                <>
                    <Suspense fallback={null}>
                        <ParkingBays solo={Boolean(localBody)} />
                    </Suspense>
                    <group position={[key.at.x, key.at.y, key.at.z]}>
                        <PointLight
                            color={key.color}
                            intensity={key.intensity}
                            distance={key.distance}
                            decay={2}
                            priority={0}
                        />
                    </group>
                    <group position={[rim.at.x, rim.at.y, rim.at.z]}>
                        <PointLight
                            color={rim.color}
                            specularScale={4.8}
                            intensity={rim.intensity}
                            distance={rim.distance}
                            decay={2}
                            priority={0}
                        />
                    </group>
                </>
            )}
        </group>
    );
}
