import { readDisplayCapacity } from "../hut";
import { useFrame } from "@react-three/fiber";
import {
    isMotionReduced,
    Music,
    useCharacter,
    useEvent,
    useSettings,
    useTrait,
    useWorld,
    WelcomesTrait,
    type Tick,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import { VisibleVisit } from "../../hud/VisibleVisit";
import { plateau } from "../../land/layout";
import { islandTrack } from "../../views/islandTrack";
import { aboveNames } from "../controls/MarketPlate";
import { marketSpots } from "../layout";
import { MarketAction, MarketMovedEvent, type MarketSite } from "../market";
import { useMarket } from "../useMarket";
import { drawStarter } from "./coins";
import { createBatches, drawFlight } from "./draw";
import {
    followCharacter,
    leaveTray,
    startFlight,
    type Flight,
} from "./flights";
import { SalePop } from "./SalePop";
import {
    createPaymentScale,
    playDeparture,
    playLanding,
    playPayment,
    usePourSound,
} from "./sound";

const states = {
    island: {
        url: islandTrack,
        volume: 0.52,
        loop: true,
        fadeInSeconds: 1.4,
        fadeOutSeconds: 0.6,
    },
};

export function MarketCues() {
    const welcome = useTrait(useWorld(), WelcomesTrait)?.count;
    return (
        <>
            <Music states={states} state="island" />
            <VisibleVisit>
                <Transfers key={welcome} />
            </VisibleVisit>
        </>
    );
}

interface Planting {
    site: MarketSite;
    tick: Tick;
}

function Transfers() {
    const world = useWorld();
    const character = useCharacter();
    const market = useMarket();
    const reduced = useSettings(isMotionReduced);
    const batches = useMemo(() => createBatches(), []);
    const { bottles, coins, stars, pose, meshes } = batches;
    const flightsRef = useRef<Flight[]>([]);
    const lastSaleRef = useRef<Tick | null>(null);
    const lastBuildRef = useRef<Planting | null>(null);
    const elapsedRef = useRef(0);
    const climb = useMemo(() => createPaymentScale(), []);
    usePourSound(market);
    useEffect(
        () => () => {
            for (const mesh of meshes) {
                mesh.geometry.dispose();
                mesh.material.dispose();
                mesh.dispose();
            }
        },
        [meshes],
    );

    useEvent(MarketMovedEvent, ({ record: move, tick }) => {
        if (!market) return;
        const { action } = move;
        if (action === MarketAction.Wrong || action === MarketAction.Empty) {
            if (character === move.character) playLanding(move);
            return;
        }
        if (action === MarketAction.Bottle || action === MarketAction.Freeze) {
            playLanding(move);
            return;
        }
        if (action === MarketAction.Sell) lastSaleRef.current = tick;
        if (action === MarketAction.Build)
            lastBuildRef.current = { tick, site: move.site };
        const planted =
            action === MarketAction.Pick &&
            lastBuildRef.current?.tick === tick &&
            lastBuildRef.current.site === move.site;
        const flight = startFlight(world, {
            move,
            capacity: readDisplayCapacity(market),
            planted,
            sold: tick === lastSaleRef.current,
        });
        if (!flight) return;
        if (
            planted &&
            flightsRef.current.some(
                (other) =>
                    other.move.action === MarketAction.Pick &&
                    other.move.character === move.character &&
                    other.move.site === move.site &&
                    other.seconds < 0,
            )
        ) {
            flight.seconds -= 0.055;
            flight.duration -= 0.055;
        }
        flightsRef.current = leaveTray(flightsRef.current, move);
        flightsRef.current.push(flight);
    });

    useFrame((_, delta) => {
        elapsedRef.current += delta;
        for (const mesh of meshes) mesh.count = 0;
        if (market && !market.started)
            drawStarter({
                coins,
                stars,
                pose,
                seconds: elapsedRef.current,
                reduced,
            });
        const live = flightsRef.current;
        let kept = 0;
        for (const flight of live) {
            const before = flight.seconds;
            const seconds = (flight.seconds += delta);
            if (seconds > flight.duration + flight.lingers) continue;
            live[kept++] = flight;
            if (seconds <= 0) continue;
            if (flight.follows && before < flight.duration)
                followCharacter(world, flight);
            const isOwn = flight.move.character === character;
            if (before <= 0) playDeparture(flight.move, isOwn);
            if (before < flight.duration && seconds >= flight.duration) {
                if (flight.move.action === MarketAction.Pay)
                    playPayment(climb(elapsedRef.current));
                else playLanding(flight.move, isOwn);
            }
            if (!reduced) drawFlight(batches, flight);
        }
        live.length = kept;
        for (const mesh of meshes) {
            mesh.visible = mesh.count > 0;
            if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
        }
    });
    return (
        <>
            <SalePop />
            {meshes.map((mesh) => (
                // A bottle in flight passes in front of its player's name.
                <group
                    key={mesh.name}
                    renderOrder={mesh === bottles ? aboveNames : 0}
                >
                    <primitive object={mesh} />
                </group>
            ))}
            {market && !market.started && (
                <mesh
                    rotation-x={-Math.PI / 2}
                    position={[
                        marketSpots.pile[0],
                        plateau + 0.012,
                        marketSpots.pile[1],
                    ]}
                    scale={[0.78, 0.58, 1]}
                >
                    <circleGeometry args={[1, 16]} />
                    <meshBasicMaterial
                        color="#763912"
                        transparent
                        opacity={0.34}
                        depthWrite={false}
                    />
                </mesh>
            )}
        </>
    );
}
