import { Html } from "@react-three/drei";
import {
    readField,
    Text,
    useAfterPose,
    useEvent,
    useQuery,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { CargoMovedEvent } from "@spawnite/engine/carrying";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { Group } from "three";
import { useHoldClearOfMenu } from "../hud/ArrivalPointers";
import { useSelfId } from "../hud/crew";
import { useHud } from "../hud/hudStore";
import { IslandPicture } from "../hud/IslandPicture";
import { useFreshLogLines } from "../hud/useFreshLogLines";
import { readHelpers, SocketTrait } from "../juice/stations";
import { IslandAction } from "../records/islandRecord";
import { IslandWorkerTrait } from "../workers/helpers";
import { useIsSquashShown } from "./tapSquash";

/** The shop closes after the room records the hire. Remember the index
 * across that handoff and wait for the worker's model to arrive. */
export function useNewWorker() {
    const self = useSelfId();
    const world = useWorld();
    const [hire] = useFreshLogLines({
        accept: (entry) =>
            entry.playerId === self &&
            entry.action === IslandAction.Hired &&
            entry.thing === "worker",
        most: 1,
    });
    const [index, setIndex] = useState<number>();
    const [picked, setPicked] = useState(false);
    useEffect(() => {
        if (!hire) return;
        const count = readHelpers(world)?.workers;
        if (count) {
            setIndex(count - 1);
            setPicked(false);
        }
    }, [hire, world]);
    const worker = useQuery(IslandWorkerTrait).find(
        (entity) => readField(entity, IslandWorkerTrait, "index") === index,
    );
    useEvent(CargoMovedEvent, ({ record: { from, to } }) => {
        if (worker && to === worker && from?.has(SocketTrait)) setPicked(true);
    });
    useEffect(() => {
        if (index === undefined) return;
        // Leave time to see the basket fill. A worker with no ripe tree
        // still loses the marker after the walk from the dock.
        const timer = setTimeout(
            () => setIndex(undefined),
            picked ? 900 : 18000,
        );
        return () => clearTimeout(timer);
    }, [index, picked]);
    return worker;
}

interface WorkerWelcomeProps {
    worker: Entity;
}

export function WorkerWelcome({ worker }: WorkerWelcomeProps) {
    const groupRef = useRef<Group>(null);
    const markerRef = useRef<HTMLDivElement>(null);
    const clearMenu = useHoldClearOfMenu(markerRef);
    const boatAtEdge = useHud((state) => state.isBoatOutOfSight);
    const motion = useIsSquashShown();
    useAfterPose(worker, ({ rawRoot }) => {
        const group = groupRef.current;
        if (!group) return;
        rawRoot.getWorldPosition(group.position);
        group.position.y += 2;
    });
    const index = readField(worker, IslandWorkerTrait, "index");
    if (index === undefined) return null;
    return (
        <group ref={groupRef}>
            <Html
                ref={markerRef}
                center
                calculatePosition={clearMenu}
                zIndexRange={[18, 0]}
                style={{
                    pointerEvents: "none",
                    display: "flex",
                    alignItems: "center",
                    // Reserve the countdown and its hand above More when
                    // the new hire and the boat both start off screen.
                    height: boatAtEdge ? "12rem" : undefined,
                }}
            >
                <LazyMotion features={domAnimation}>
                    <m.div
                        className="island-hud relative flex size-11 -translate-y-1/2 items-center justify-center"
                        animate={
                            motion
                                ? {
                                      scale: [0.35, 1.23, 0.95, 1],
                                      rotate: [-12, 8, -4, 0],
                                  }
                                : undefined
                        }
                        transition={{ duration: 0.47 }}
                    >
                        <Text
                            as="span"
                            className="absolute -bottom-1 size-4 rotate-45 border-2 border-(--island-wood-edge) bg-(--island-sun)"
                        >
                            {null}
                        </Text>
                        <Text
                            as="span"
                            className="island-button-sun relative size-full rounded-full border-[3px] shadow-md"
                        >
                            <IslandPicture
                                picture="island-worker"
                                label={`Worker ${index + 1}`}
                                className="size-full rounded-full"
                            />
                            <Text
                                as="span"
                                aria-hidden
                                className="island-button-go island-outlined absolute -top-1 -right-2 flex size-5 items-center justify-center rounded-full border-2 leading-none"
                            >
                                {index + 1}
                            </Text>
                        </Text>
                    </m.div>
                </LazyMotion>
            </Html>
        </group>
    );
}
