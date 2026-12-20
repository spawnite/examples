import {
    findSeaHeightUnder,
    readTrait,
    useAfterPose,
    useEvent,
    useEntity,
    useWorld,
    useWorldRead,
    type Entity,
    type World,
} from "@spawnite/engine";
import { createPortal, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { Vector3, type Mesh, type Object3D } from "three";
import { OrderEndedEvent, OrderTrait } from "@spawnite/engine/orders";
import { readSenderColour } from "../hud/crew";
import { useHud, type LitWorker } from "../hud/hudStore";

//  A ring at an islander's feet, a worker's or a player's own, in its
//  sender's colour while it holds an order, as an RTS rings a unit it ordered; lit brighter and wider once
//  a second tap on the thing it works asks who is coming. It reads the
//  order's trait alone, since the workers' module loads after the scene
//  that mounts it. The ring draws at the scene's root, wherever it is
//  mounted, so it follows the posed model's feet in the world's frame
//  each frame: a view under an NPC mounts at the root, and one under the
//  player's character inside the group that stands at it.

/** Metres across the ring, wide enough to read from the opening view's
 *  80 m, and above the ground, clear of the grass. */
const innerRadius = 0.6;
const outerRadius = 0.85;
const lift = 0.04;
/** How much wider and how opaque the lit ring draws. */
const litScale = 1.25;
const opacity = 0.65;

//  Written in place each frame.
const feet = new Vector3();

/** Stands `ring` over `feet`, on the floor, or flat on the sea's surface
 *  where a wading islander's floor lies under the opaque sea. */
export function placeRing(world: World, feet: Vector3, ring: Object3D) {
    const sea = findSeaHeightUnder(world, feet, {
        radius: outerRadius * litScale,
    });
    const floor = sea === undefined ? feet.y : Math.max(feet.y, sea);
    ring.position.set(feet.x, floor + lift, feet.z);
}

/** Whether a tap lit `order`'s worker on this same order: its kind and its
 *  station as the tap read them. */
export function isRingLit(litWorkers: readonly LitWorker[], order: LitWorker) {
    return litWorkers.some(
        ({ worker, kind, station }) =>
            worker === order.worker &&
            kind === order.kind &&
            station === order.station,
    );
}

/** The ring under the worker the nearest Entity is. */
export function WorkerRing() {
    return <IslanderRing islander={useEntity()} />;
}

interface IslanderRingProps {
    islander: Entity;
}

/** The ring under `islander`, a worker or a player's own islander. */
export function IslanderRing({ islander: worker }: IslanderRingProps) {
    const world = useWorld();
    const scene = useThree((state) => state.scene);
    const ringRef = useRef<Mesh>(null);
    useAfterPose(worker, ({ rawRoot: root }) => {
        const ring = ringRef.current;
        if (!ring) return;
        root.getWorldPosition(feet);
        placeRing(world, feet, ring);
    });
    const litWorkers = useHud((state) => state.litWorkers);
    const unlightWorker = useHud((state) => state.unlightWorker);
    useEvent(OrderEndedEvent, () => unlightWorker(worker.id()), {
        entity: worker,
    });
    const look = useWorldRead((world) => {
        const order = readTrait(worker, OrderTrait);
        if (!order) return null;
        return {
            colour: readSenderColour(world, worker),
            isLit: isRingLit(litWorkers, {
                worker: worker.id(),
                kind: order.kind,
                station: order.station,
            }),
        };
    });
    if (!look) return null;
    const { colour, isLit } = look;
    return createPortal(
        <mesh
            ref={ringRef}
            rotation-x={-Math.PI / 2}
            scale={isLit ? litScale : 1}
            renderOrder={1}
        >
            <ringGeometry args={[innerRadius, outerRadius, 40]} />
            <meshBasicMaterial
                color={colour}
                transparent
                opacity={isLit ? 1 : opacity}
                depthWrite={false}
            />
        </mesh>,
        scene,
    );
}
