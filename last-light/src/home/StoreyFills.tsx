import { useFrame, useThree } from "@react-three/fiber";
import {
    PointLight,
    requireHeightfieldSurface,
    TransformTrait,
    useLookDaylight,
    useWorld,
    type PointLightObject,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    createQuery,
    readEach,
    ReadOnly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useRef, useState } from "react";
import type { Vector3 } from "three";
import { readSunFillIntensity } from "../forest/SunFill";
import { readStoreyFill } from "./fill";
import {
    PieceSweepState,
    readDrawnPieceSweep,
    readDrawnSweeps,
} from "./HomeFadeViews";
import { readHomePieceSnapshot } from "./pieceSnapshot";
import { HomePiece } from "./pieces";
import { readFloorsUnder, type FloorUnderOptions } from "./storeyFloors";
import { HomeHeldTrait } from "./traits";

//  The sunlit ground's light a home takes in by day, through its door and
//  under its eaves, under each piece that roofs a storey: one town-wide
//  indexed component that mounts `<PointLight name="homeFill" cue ... />`
//  only within camera range and updates active lights in one `useFrame`
//  callback.
//  ponytail: a light for each roofed block stands in for an interior's
//  ambient, the sky each point sees, which a sky visibility grid makes an
//  engine term; the lights go then.

/** Metres of room under a floor from which it roofs a storey: two thirds
 *  of a storey's 3 m, past the half metre a floor on a slope steps. A roof
 *  lights any room at all, such as a low wall's 1.5 m. */
const roomUnder = { floor: 2, roof: 0.5 };

//  Roblox lights a space the sky cannot see by its Lighting.Ambient, apart
//  from the OutdoorAmbient in the open; Unity and Unreal light one by
//  baked or Lumen bounce, and without either by the open sky's ambient, as
//  this engine does now (from memory).
/** The home's fill: its candela at the noon look's hour, and the metres
 *  from the camera it burns within. At 6 a one-storey home's walls read a
 *  luma of 90 from the sky fill's 67, grey-brown where they read blue-grey,
 *  at Low and High alike. Within 20 m a settlement of 18 roofs lit 6 fills
 *  from the track, where all 18 cost its Low scene pass about 0.65 ms more
 *  on an RTX 2070. */
export const homeFill = {
    color: "#e8dcc4",
    intensity: 6,
    cameraRange: 20,
} as const;

/** One computed storey fill standing under a cover piece. */
export interface HomeStoreyFill {
    readonly entity: Entity;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly distance: number;
}

interface CoverPiece {
    readonly entity: Entity;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly foot: number;
    readonly leastRoom: number;
}

interface StoreyFillCache {
    version: number;
    fills: HomeStoreyFill[];
    isBuilt: boolean;
}

const caches = new WeakMap<World, StoreyFillCache>();
const pieces = createQuery(ReadOnly(PieceTrait), ReadOnly(TransformTrait));

/** Computes all standing storey fills on `world` using `storeyFloors`'s floor
 *  index, rebuilding only when the shared piece snapshot version moves. */
export function readHomeStoreyFills(world: World): readonly HomeStoreyFill[] {
    let cache = caches.get(world);
    if (!cache) {
        cache = {
            version: -1,
            fills: [],
            isBuilt: false,
        };
        caches.set(world, cache);
    }
    const snapshot = readHomePieceSnapshot(world);
    if (cache.isBuilt && cache.version === snapshot.version) return cache.fills;

    cache.version = snapshot.version;
    cache.fills.length = 0;
    cache.isBuilt = true;
    if (!snapshot.ground) return cache.fills;

    const heightfield = requireHeightfieldSurface(snapshot.ground);
    const covers: CoverPiece[] = [];

    readEach(world, pieces, ([piece, { position }], entity) => {
        if (piece.isStored || entity.has(HomeHeldTrait)) return;
        const kind = piece.piece;
        if (kind === HomePiece.Floor) {
            covers.push({
                entity,
                x: position.x,
                y: position.y,
                z: position.z,
                foot: -0.25,
                leastRoom: roomUnder.floor,
            });
        } else if (kind === HomePiece.Roof || kind === HomePiece.GableRoof) {
            covers.push({
                entity,
                x: position.x,
                y: position.y,
                z: position.z,
                foot: 0,
                leastRoom: roomUnder.roof,
            });
        }
    });

    const floorQueries: FloorUnderOptions[] = [];
    for (const item of covers) {
        floorQueries.push({
            x: item.x,
            z: item.z,
            cover: item.y + item.foot,
            ground: heightfield.readHeightAt(item),
        });
    }
    const floors = readFloorsUnder(world, floorQueries);
    for (let index = 0; index < covers.length; index++) {
        const item = covers[index];
        const fill = readStoreyFill({
            cover: floorQueries[index].cover,
            floor: floors[index],
            leastRoom: item.leastRoom,
        });
        if (!fill) continue;
        cache.fills.push({
            entity: item.entity,
            x: item.x,
            y: fill.height,
            z: item.z,
            distance: fill.distance,
        });
    }

    return cache.fills;
}

const cameraRangeSq = homeFill.cameraRange * homeFill.cameraRange;

interface FilterInRangeOptions {
    readonly fills: readonly HomeStoreyFill[];
    readonly cameraPosition: Vector3;
    readonly destination: HomeStoreyFill[];
}

function filterInRangeInto({
    fills,
    cameraPosition,
    destination,
}: FilterInRangeOptions): HomeStoreyFill[] {
    destination.length = 0;
    for (const fill of fills) {
        const distanceX = fill.x - cameraPosition.x;
        const distanceY = fill.y - cameraPosition.y;
        const distanceZ = fill.z - cameraPosition.z;
        if (
            distanceX * distanceX +
                distanceY * distanceY +
                distanceZ * distanceZ <
            cameraRangeSq
        ) {
            destination.push(fill);
        }
    }
    return destination;
}

function areActiveFillsEqual(
    first: readonly HomeStoreyFill[],
    second: readonly HomeStoreyFill[],
): boolean {
    if (first.length !== second.length) return false;
    for (let index = 0; index < first.length; index++) {
        if (
            first[index].entity !== second[index].entity ||
            first[index].x !== second[index].x ||
            first[index].y !== second[index].y ||
            first[index].z !== second[index].z ||
            first[index].distance !== second[index].distance
        ) {
            return false;
        }
    }
    return true;
}

/** Town-wide indexed storey fills: mounts `<PointLight name="homeFill" cue />`
 *  only for fills within `homeFill.cameraRange` and updates all active lights
 *  in one `useFrame` callback matching `SunFill`. */
export function HomeStoreyFills() {
    const world = useWorld();
    const daylight = useLookDaylight();
    const initialCamera = useThree((state) => state.camera);
    const [active, setActive] = useState<readonly HomeStoreyFill[]>(() =>
        filterInRangeInto({
            fills: readHomeStoreyFills(world),
            cameraPosition: initialCamera.position,
            destination: [],
        }),
    );
    const activeRef = useRef<readonly HomeStoreyFill[]>(active);
    activeRef.current = active;
    const scratchRef = useRef<HomeStoreyFill[]>([]);
    const nextEntitiesRef = useRef(new Set<Entity>());
    const lightsRef = useRef(new Map<Entity, PointLightObject>());

    useFrame(({ camera, clock }, delta) => {
        readDrawnSweeps(world, clock.elapsedTime, delta);
        const next = filterInRangeInto({
            fills: readHomeStoreyFills(world),
            cameraPosition: camera.position,
            destination: scratchRef.current,
        });
        const nextEntities = nextEntitiesRef.current;
        nextEntities.clear();
        for (const fill of next) nextEntities.add(fill.entity);
        //  Zero every mounted handle leaving the active set on the same frame,
        //  before React commits its unmount, so no departing fill burns for a
        //  frame at its previous intensity.
        for (const [entity, light] of lightsRef.current) {
            if (!nextEntities.has(entity)) light.intensity = 0;
        }
        if (!areActiveFillsEqual(activeRef.current, next)) {
            const copy = next.slice();
            activeRef.current = copy;
            setActive(copy);
        }
        const sunDirectionY = daylight.sunDirection.y;
        for (const fill of next) {
            const light = lightsRef.current.get(fill.entity);
            if (!light) continue;
            //  Synchronize moved or resized active fills before React commits,
            //  so position, reach and intensity stay coherent on the same frame.
            light.position.set(fill.x, fill.y, fill.z);
            light.distance = fill.distance;
            if (
                readDrawnPieceSweep(world, fill.entity)?.state ===
                PieceSweepState.Gone
            ) {
                light.intensity = 0;
                continue;
            }
            const distanceFromCamera = Math.hypot(
                fill.x - camera.position.x,
                fill.y - camera.position.y,
                fill.z - camera.position.z,
            );
            light.intensity = readSunFillIntensity({
                sunDirectionY,
                distanceFromCamera,
                intensity: homeFill.intensity,
                cameraRange: homeFill.cameraRange,
            });
        }
    });

    const sunDirectionY = daylight.sunDirection.y;
    const cameraPosition = initialCamera.position;
    return (
        <>
            {active.map((fill) => {
                const distanceFromCamera = Math.hypot(
                    fill.x - cameraPosition.x,
                    fill.y - cameraPosition.y,
                    fill.z - cameraPosition.z,
                );
                const initialIntensity =
                    readDrawnPieceSweep(world, fill.entity)?.state ===
                    PieceSweepState.Gone
                        ? 0
                        : readSunFillIntensity({
                              sunDirectionY,
                              distanceFromCamera,
                              intensity: homeFill.intensity,
                              cameraRange: homeFill.cameraRange,
                          });
                return (
                    <PointLight
                        key={fill.entity}
                        ref={(handle) => {
                            if (handle)
                                lightsRef.current.set(fill.entity, handle);
                            else lightsRef.current.delete(fill.entity);
                        }}
                        name="homeFill"
                        position={[fill.x, fill.y, fill.z]}
                        color={homeFill.color}
                        intensity={initialIntensity}
                        distance={fill.distance}
                        decay={2}
                        cue
                    />
                );
            })}
        </>
    );
}
