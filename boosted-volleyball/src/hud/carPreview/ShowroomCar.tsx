import { cosine, sine } from "@spawnite/engine/core";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { LoadingBoundary, PointLight } from "@spawnite/engine";
import {
    useLayoutEffect,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { MathUtils, type Group } from "three";
import { useActiveQualityLevel } from "@spawnite/engine";
import { isLowQuality } from "../../views/effects/effectLook";
import { CarSkin, readBackfire } from "../../views/carEffects/carSkins";
import {
    useExhaustMounts,
    readSkinFrame,
    readTrailWheels,
} from "../../views/car/carSkinFrame";
import {
    skinBloomedGlow,
    useSkinLayer,
} from "../../views/carEffects/skinLayer";
import { lightThroats, turnWheels } from "../../views/car/carParts";
import { keyBodies, readCarSeat } from "../../views/car/carBodies";
import { CarModel, type CarModelParts } from "../../views/car/CarModel";
import {
    Plumes,
    setPlumes,
    type PlumeMeshes,
} from "../../views/carEffects/Plumes";
import { commitStudioCar, isStudioBusy } from "./studioOpening";
import { readKeyTurn } from "./showroomPlay";
import { readShowroomLook } from "./showroomLook";
import { Studio, StudioCar, TyreShade } from "./Studio";
import type { ShowroomSetup } from "./showroomSetup";
import { readBoostYaw } from "./showroomShot";
import { sprungSpawnHeight } from "../../car/rideHeight";
import { readHubs } from "../../views/car/carShadow";
import {
    addTurn,
    advanceTurn,
    boostPreviewMs,
    useGarageView,
    useShowroom,
    readRunDistance,
    readStudioWake,
    previewSpeed,
} from "./showroomState";

// Stock is on Home. StudioFiles reads the skins once Home is in view.
CarModel.preload(keyBodies.stock);

//  The showroom's car in the dusk studio, drawn in the game's canvas while
//  the shop or the garage shows: the shared car model in the previewed
//  body and colors, turned by the player, its boost run on a press.

/** Radians a second the car eases to the player's turn. */
const turnEase = 10;

function readShortTurn(angle: number) {
    const full = Math.PI * 2;
    return ((((angle + Math.PI) % full) + full) % full) - Math.PI;
}
/** Radians a pixel of drag turns the car. */
const dragTurn = 0.012;
/** The height of the column a drag on the car takes hold of, metres. */
const holdHeight = 1.2;
const holdRadius = 0.87;

interface CarDrag {
    pointerId: number;
    clientX: number;
}

/** A drag on the car turns it. The press
 *  lands on the car's column, and the drag follows the pointer anywhere
 *  until it lifts. */
function useDragTurn() {
    const dragRef = useRef<CarDrag | null>(null);
    useEffect(() => {
        const move = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            addTurn((event.clientX - drag.clientX) * dragTurn);
            drag.clientX = event.clientX;
        };
        const clear = () => {
            dragRef.current = null;
        };
        const lift = (event: PointerEvent) => {
            if (dragRef.current?.pointerId === event.pointerId) clear();
        };
        window.addEventListener("blur", clear);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", lift);
        window.addEventListener("pointercancel", lift);
        return () => {
            window.removeEventListener("blur", clear);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", lift);
            window.removeEventListener("pointercancel", lift);
        };
    }, []);
    return (event: ThreeEvent<PointerEvent>) => {
        const { pointerId, clientX, button } = event.nativeEvent;
        if (isStudioBusy() || dragRef.current || button !== 0) return;
        event.stopPropagation();
        dragRef.current = { pointerId, clientX };
    };
}

interface ShowroomCarProps {
    setup: ShowroomSetup;
    /** Left out while the car's file is on its way: the set stands alone. */
    hasCar?: boolean;
}

export function ShowroomCar({ setup, hasCar = true }: ShowroomCarProps) {
    const look = useShowroom((state) => state.look);
    const isTrailFaded = useGarageView({ stockOnly: true });
    const { x, y, z } = setup.place;
    const { studio } = setup;
    // React sets the opening rotation once. After that, only the frame
    // loop moves it, including the short ease from the door to Body.
    const [openingYaw] = useState(() =>
        MathUtils.degToRad(90 + setup.yawDegrees),
    );
    // Keep the exhaust clear of the editor at every heading.
    const boostYaw = readBoostYaw(setup);
    const shown = readShowroomLook(look);
    const lastRunRef = useRef(0);
    const runRef = useRef<Group>(null);
    const turnRef = useRef<Group>(null);
    const [parts, setParts] = useState<CarModelParts | null>(null);
    // All showroom bodies share the same running gear. Keep the first
    // four contact points across model loads so the tyre shade stays in place.
    const [hubs, setHubs] = useState<ReturnType<typeof readHubs> | null>(null);
    const bindCar = useCallback((next: CarModelParts | null) => {
        setParts(next);
        if (next) setHubs((current) => current ?? readHubs(next));
    }, []);
    useLayoutEffect(() => {
        if (hasCar && !(parts && hubs)) return undefined;
        return commitStudioCar(look, hasCar);
    }, [parts, hubs, look, setup, hasCar]);
    const plumesRef = useRef<PlumeMeshes>(null);
    const twinRef = useRef<PlumeMeshes>(null);
    const exitParts = useExhaustMounts(parts);
    const layer = useSkinLayer();
    const glow = isLowQuality(useActiveQualityLevel()) ? 1 : skinBloomedGlow;
    const startDrag = useDragTurn();
    useFrame(({ clock, camera }, frameSeconds) => {
        advanceTurn(frameSeconds, readKeyTurn());
        const state = useShowroom.getState();
        const { turnRadians, boostUntil, effectUntil } = state;
        const now = performance.now();
        const boosting = now < boostUntil;
        const restDegrees = state.turnOriginDegrees ?? setup.yawDegrees;
        const parked = MathUtils.degToRad(90 + restDegrees) + turnRadians;
        const wake = boostUntil ? readStudioWake(state, now) : 0;
        const target = parked + readShortTurn(boostYaw - parked) * wake;
        const turn = turnRef.current;

        const run = runRef.current;
        if (turn && run) {
            // Keep the studio mounted across a cut to the beach replay.
            run.visible = now >= effectUntil;
            if (!run.visible) {
                layer.rest();
                return;
            }
            //  The short way round, so a turn past half a circle never
            //  spins the car back the long way.
            const away = readShortTurn(target - turn.rotation.y);
            const behind = readRunDistance(boostUntil);
            if (boostUntil !== lastRunRef.current) {
                layer.clear();
                lastRunRef.current = boostUntil;
            }
            turn.rotation.y += away * (1 - Math.exp(-frameSeconds * turnEase));
            run.position.set(
                behind * sine(boostYaw),
                0,
                behind * cosine(boostYaw),
            );
            if (parts) turnWheels(parts, { rolled: -behind, steerRadians: 0 });
        }
        const plumes = plumesRef.current;
        if (!parts || !turn || !plumes) {
            // A skin's light on the floor goes with its car.
            layer.rest();
            return;
        }
        const twin = twinRef.current;
        const remaining = boostUntil - now;
        const boost =
            boosting && Math.cos(turn.rotation.y - boostYaw) > 0.97 ? 1 : 0;
        const litSeconds = boost ? (boostPreviewMs - remaining) / 1000 : -1;
        const pop =
            shown.skin === CarSkin.ApexGt && boost
                ? readBackfire(litSeconds)
                : 0;
        const seconds = clock.elapsedTime;
        lightThroats(parts, { boost, lift: 0 });
        setPlumes(plumes, { boost, lift: 0, seconds, pop });
        if (twin)
            setPlumes(twin, { boost, lift: 0, seconds: seconds + 0.37, pop });
        if (shown.skin === CarSkin.Stock) {
            layer.rest();
            return;
        }
        const attitude = turn.quaternion;
        const frame = readSkinFrame({
            skin: shown.skin,
            seconds,
            playSeconds: frameSeconds,
            wheels: readTrailWheels(parts, attitude),
            speed: boost * previewSpeed,
            glow,
            litSeconds,
            parts,
            exitParts,
            attitude,
            plumes,
            twin,
            isBoostShown: plumes.boost.visible && plumes.thrust.boost > 0,
        });
        // The showroom previews one car at full detail on every quality level.
        frame.isShowroom = true;
        if (setup.isGarage) frame.sparkClearance = 0.1;
        frame.isOnStudioFloor = true;
        layer.update(frame, camera, false);
    });
    const car = (
        <group position={readCarSeat(shown.body)}>
            <CarModel
                isShowroom
                body={shown.body}
                bodyColor={shown.bodyColor}
                paintColor={shown.paintColor}
                decalColor={shown.decalColor}
                glowColor={shown.glowColor}
                markColor={shown.markColor}
                number={shown.number}
                ref={bindCar}
            />
        </group>
    );
    return (
        <group position={[x, y, z]}>
            {/* Carry the studio through the boost shot.
                The lights and drag target travel without turning. */}
            <group ref={runRef}>
                <Studio tint={studio} />
                <mesh
                    position={[0, holdHeight / 2, 0]}
                    visible={false}
                    onPointerDown={startDrag}
                >
                    <cylinderGeometry
                        args={[holdRadius, holdRadius, holdHeight, 16]}
                    />
                </mesh>
                <PointLight {...setup.key} priority={0} />
                <PointLight {...setup.secondary} priority={0} />
                <group
                    ref={turnRef}
                    position={[0, sprungSpawnHeight, 0]}
                    rotation={[0, openingYaw, 0]}
                >
                    {hasCar && (
                        <LoadingBoundary name="studio car">
                            {hubs && (
                                <group position-y={-sprungSpawnHeight}>
                                    <TyreShade hubs={hubs} tint={studio} />
                                </group>
                            )}
                            <StudioCar key={shown.body} tint={studio}>
                                {car}
                            </StudioCar>
                            {parts && (
                                <Plumes
                                    parts={exitParts?.[0]?.parts ?? parts}
                                    kind={shown.plumeKind}
                                    core={shown.plumeCore}
                                    color={shown.glowColor}
                                    isTrailFaded={isTrailFaded}
                                    ref={plumesRef}
                                />
                            )}
                            {exitParts?.[1] && (
                                <Plumes
                                    parts={exitParts[1].parts}
                                    kind={shown.plumeKind}
                                    color={shown.glowColor}
                                    core={shown.plumeCore}
                                    ref={twinRef}
                                />
                            )}
                        </LoadingBoundary>
                    )}
                </group>
            </group>
        </group>
    );
}
