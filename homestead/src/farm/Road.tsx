import {
    defineBehaviour,
    Entity,
    RunContext,
    transitionScene,
    Trigger,
    useAuthorityEffect,
    useBehaviour,
    useScenes,
    useTrait,
    useWorld,
    Views,
} from "@spawnite/engine";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { MathUtils, type Mesh, type MeshBasicMaterial } from "three";
import { coverFrame } from "../kits/diorama-village/sleep";
import { farm } from "./farm.plugin";
import { ParcelCrate } from "./ParcelCrate";
import { Signpost } from "./Signpost";
import { claimMap } from "./travel";
import {
    FarmMap,
    FarmMapTrait,
    readArrival,
    roads,
    RoadTrait,
    type Road,
} from "./maps";

export const RoadBehaviour = defineBehaviour({
    name: "road",
    trait: RoadTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/Road.tsx",
    description:
        "A road at a map's edge: the character that walks onto it travels to the map it leads to.",
});

/** Metres round the road's end the character walks onto it within. */
export const roadRadius = 1.2;

function RoadDestination({
    from,
    to,
    door,
}: Pick<Road, "from" | "to" | "door">) {
    useBehaviour(RoadBehaviour, {
        from,
        to,
        door,
        isCounted: false,
        isArmed: false,
    });
    return null;
}

//  Stardew Valley fades to black at a mine's ladder and up again on the
//  floor below, and Animal Crossing at every door; a road at a map's edge
//  cuts, as the game's walks between its maps always have.
/** Seconds a door's fade takes to lift from black on arrival. */
export const doorFadeSeconds = 0.35;

//  ponytail: `go` mounts the next map before its card paints, so the old
//  map's last frame freezes through the mount; the transition paints the
//  card first. A `go` that paints its card before the mount lifts this.
/** Switches the page to the scene of the map a road named, as the Levels
 *  page switches a level's scene once the step has chosen it, under the
 *  change's card painted first. The switch reads the map named as it
 *  runs, so a request changed while the card paints lands on the last. */
export function MapSwitch({ map }: { map: FarmMap }) {
    const world = useWorld();
    const to = useTrait(world, FarmMapTrait)?.requested;
    const { go } = useScenes();
    useEffect(() => {
        if (!to || to === map) return;
        transitionScene(() => {
            const requested = world.get(FarmMapTrait)?.requested;
            if (requested && requested !== map) go(requested);
        }).catch((error: unknown) => console.error(error));
    }, [go, map, to, world]);
    return null;
}

//  The switch waits only for the change's card to paint, as a road's
//  does, and the step that left the map took its presses out of play, so
//  no fade runs on the map left: the new scene opens on black.
/** The black over the frame after a door's crossing, lifting in the room
 *  or before the mouth the farmer arrives at. */
function DoorFade() {
    const world = useWorld();
    const cardRef = useRef<Mesh>(null);
    const materialRef = useRef<MeshBasicMaterial>(null);
    //  A scene reached through a door opens on black, which lifts.
    const [isArrivedByDoor] = useState(() => {
        const mounted = world.get(FarmMapTrait);
        return !!mounted?.door && mounted.from !== null;
    });
    useFrame(({ camera }, delta) => {
        const card = cardRef.current;
        const material = materialRef.current;
        if (!card || !material) return;
        material.opacity = MathUtils.clamp(
            material.opacity - delta / doorFadeSeconds,
            0,
            1,
        );
        card.visible = material.opacity > 0;
        if (card.visible) coverFrame(card, camera);
    });
    return (
        <mesh
            ref={cardRef}
            visible={isArrivedByDoor}
            renderOrder={10_000}
            frustumCulled={false}
        >
            <planeGeometry />
            <meshBasicMaterial
                ref={materialRef}
                color="#000"
                transparent
                opacity={isArrivedByDoor ? 1 : 0}
                depthTest={false}
                depthWrite={false}
                toneMapped={false}
                fog={false}
            />
        </mesh>
    );
}

//  A scene's effects run child by child in order, so as its first child
//  the claim lands before any of its land entities spawn and restore.
/** `map`'s roads at its edges, which the character walks onto to travel
 *  to the next map, its signpost, the claim of `map` as the scene mounts,
 *  and the switch to the next map's scene. The scene's first child. */
export function Roads({ map }: { map: FarmMap }) {
    const world = useWorld();
    useAuthorityEffect(
        (authority) => claimMap(authority, world, map),
        [map, world],
    );
    return (
        <>
            {roads
                .filter(({ from }) => from === map)
                .map(({ from, to, door, position }) => (
                    <Entity
                        key={`${to}:${door}`}
                        name={
                            door
                                ? `${door} door to the ${to}`
                                : `road to the ${to}`
                        }
                        position={position}
                    >
                        <RoadDestination from={from} to={to} door={door} />
                        <Trigger radius={roadRadius} />
                    </Entity>
                ))}
            <Signpost map={map} />
            {map === FarmMap.Farm && <ParcelCrate />}
            {/*  A mount headless has no scenes to switch. */}
            <Views>
                <MapSwitch map={map} />
                <DoorFade />
            </Views>
        </>
    );
}

/** Where the player arrives on `map`, read once as its scene mounts: the
 *  end of the road they came by, or null at a load. */
export function useArrival(map: FarmMap) {
    const world = useWorld();
    const [arrival] = useState(() => readArrival(world, map));
    return arrival;
}
