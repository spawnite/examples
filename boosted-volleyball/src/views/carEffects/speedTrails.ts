import { useThree } from "@react-three/fiber";
import { setExposureWeight } from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
    Vector3,
    type Camera,
} from "three";
import { readTrailFade } from "./boostTrail";
import { createSceneLayers } from "./sceneLayers";

//  The thin trails off a car's rear wheels at top speed: two ribbons laid
//  in the world where the outer edges of the rear tyres pass, white at the
//  wheel and violet down their length, gone after a few tenths of a second.
//  Rocket League draws the same pair once a car is supersonic, apart from
//  its boost's flame, so a player reads top speed without a gauge. One mesh
//  holds every car's trails in a scene, one draw for them all, drawn only
//  while a point is laid.

/** The fewest metres between two laid points; the head follows the wheel
 *  between. A longer trail spaces its points wider, so its points last
 *  its whole length. */
export const trailSpacing = 0.3;
/** How far under the switch's speed a lit trail holds, m/s, so a car at
 *  its top speed does not flicker it on and off. Rocket League keeps a car
 *  supersonic down to 21 of its 23 m/s. */
export const trailLetGo = 1;
/** The points a trail holds at most: the panel's longest, 1.5 s at
 *  23 m/s, at the fewest metres between, with the head and room to spare. */
const mostPoints = 128;

/** Metres between a trail's laid points at `speed` that lasts
 *  `lifeSeconds`: the fewest, or wider where its points would not last its
 *  length. */
function readSpacing(speed: number, lifeSeconds: number) {
    return Math.max(trailSpacing, (speed * lifeSeconds) / (mostPoints - 4));
}
/** A trail's width beside the wheel and before the tail taper, metres. */
const headWidth = 0.035;
const tailWidth = 0.015;
/** The trail's light at the wheel and down its length: violet, as Rocket
 *  League's supersonic trails are, and under 1 so the bloom leaves it a
 *  thin line under the boost rather than a white court line. */
export const trailColors = {
    head: new Color(0.62, 0.36, 1),
    tail: new Color(0.3, 0.16, 0.62),
} as const;

let material: MeshBasicMaterial | undefined;

/** The trails' one material: added, held through the frame's exposure. */
function readTrailMaterial() {
    if (!material) {
        material = new MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            blending: AdditiveBlending,
            depthWrite: false,
            side: DoubleSide,
            toneMapped: false,
            forceSinglePass: true,
        });
        setExposureWeight(material, 0);
    }
    return material;
}

/** Whether a car going `speed` lays its trails, where `wasLit` says
 *  whether it did a frame ago and `from` is the switch's speed. */
export function isTrailLit(wasLit: boolean, speed: number, from: number) {
    return speed >= (wasLit ? from - trailLetGo : from);
}

/** One wheel's trail: its laid points, the newest first, each one's age,
 *  and where the wheel let go and lit again, so the runs either side of the
 *  stretch it laid nothing are drawn apart. */
interface Trail {
    places: Vector3[];
    ages: Float32Array;
    /** 1 where point `index` starts a newer run than point `index + 1`,
     *  with no ribbon between them. */
    breaks: Uint8Array;
    count: number;
}

function createTrail(): Trail {
    return {
        places: Array.from({ length: mostPoints }, () => new Vector3()),
        ages: new Float32Array(mostPoints),
        breaks: new Uint8Array(mostPoints),
        count: 0,
    };
}

/** Lays a new head at `place`, the older points moved back by one. */
function layHead(trail: Trail, place: Readonly<Vector3>) {
    trail.count = Math.min(trail.count + 1, mostPoints);
    for (let index = trail.count - 1; index > 0; index--) {
        trail.places[index]?.copy(trail.places[index - 1] ?? place);
        trail.ages[index] = trail.ages[index - 1] ?? 0;
        trail.breaks[index] = trail.breaks[index - 1] ?? 0;
    }
    trail.places[0]?.copy(place);
    trail.ages[0] = 0;
    trail.breaks[0] = 0;
}

/** Whether a ribbon joins point `index` of `trail` to the older one
 *  behind it. */
function isJoined(trail: Trail, index: number) {
    return index + 1 < trail.count && trail.breaks[index] !== 1;
}

/** Moves `trail` on by a frame: older, its expired points dropped, and,
 *  while lit, its head on the wheel, with a new point every spacing. A
 *  trail lit again starts a new run at the wheel, apart from the older
 *  runs, which fade out on their own. */
function stepTrail(
    trail: Trail,
    wheel: Readonly<Vector3>,
    { isLit, isRelit, speed, lifeSeconds, frameSeconds }: TrailStep,
) {
    for (let index = 0; index < trail.count; index++)
        trail.ages[index] = (trail.ages[index] ?? 0) + frameSeconds;
    while (trail.count > 0 && (trail.ages[trail.count - 1] ?? 0) >= lifeSeconds)
        trail.count--;
    if (!isLit) return;
    if (isRelit || !isJoined(trail, 0)) {
        layHead(trail, wheel);
        if (trail.count > 1) trail.breaks[0] = 1;
        layHead(trail, wheel);
        return;
    }
    trail.places[0]?.copy(wheel);
    trail.ages[0] = 0;
    const second = trail.places[1];
    if (second && second.distanceTo(wheel) >= readSpacing(speed, lifeSeconds))
        layHead(trail, wheel);
}

interface TrailStep {
    isLit: boolean;
    /** Whether the trail lights this frame after a frame it did not. */
    isRelit: boolean;
    speed: number;
    lifeSeconds: number;
    frameSeconds: number;
}

/** What one frame of a car's trails is stepped from. */
export interface SpeedTrailFrame {
    /** Where each rear tyre's outer edge stands, in the world. */
    wheels: readonly [Readonly<Vector3>, Readonly<Vector3>];
    /** The car's speed, m/s, and the speed its trails light from. */
    speed: number;
    from: number;
    /** How long a laid point lasts. */
    lifeSeconds: number;
    frameSeconds: number;
}

/** One car's trails, one a rear wheel. */
export interface CarSpeedTrails {
    /** Moves both trails on by a frame; answers whether either is laid. */
    update: (frame: SpeedTrailFrame) => boolean;
    /** How long the newest run of the wheel at `side`, 0 or 1, is,
     *  metres. */
    readLength: (side: number) => number;
    /** Drops every laid point: the car was set down elsewhere. */
    clear: () => void;
}

/** A car's trails with what the layer draws them by. */
interface LaidCar {
    trails: readonly [Trail, Trail];
    lifeSeconds: number;
}

/** The trails each car draws: one a rear wheel. */
const carStrips = 2;

/** The cars a layer is first made for; it grows past them. */
const firstCars = 4;

//  Scratch, written in place.
const along = new Vector3();
const toEye = new Vector3();
const across = new Vector3();
const tint = new Color();

/** Whether `trail` holds a ribbon to draw. */
function isLaid(trail: Trail) {
    for (let index = 0; index < trail.count - 1; index++)
        if (isJoined(trail, index)) return true;
    return false;
}

/** Every car's trails in one mesh, the cars it holds, and the call that
 *  draws them all facing a camera. */
export function createSpeedTrailLayer() {
    const cars = new Set<LaidCar>();
    const geometry = new BufferGeometry();
    const mesh = new Mesh(geometry, readTrailMaterial());
    mesh.name = "speed trails";
    mesh.frustumCulled = false;
    mesh.visible = false;
    let capacity = 0;
    let place = new BufferAttribute(new Float32Array(0), 3);
    let color = new BufferAttribute(new Float32Array(0), 4);
    let index = new BufferAttribute(new Uint32Array(0), 1);
    /** Makes room for `count` cars' trails. */
    const holdCars = (count: number) => {
        if (count <= capacity) return;
        capacity = Math.max(count, capacity * 2, firstCars);
        const strips = capacity * carStrips;
        place = new BufferAttribute(
            new Float32Array(strips * mostPoints * 6),
            3,
        );
        color = new BufferAttribute(
            new Float32Array(strips * mostPoints * 8),
            4,
        );
        const indices = strips * (mostPoints - 1) * 6;
        index = new BufferAttribute(
            strips * mostPoints * 2 > 0xffff
                ? new Uint32Array(indices)
                : new Uint16Array(indices),
            1,
        );
        geometry.dispose();
        geometry.setAttribute("position", place);
        geometry.setAttribute("color", color);
        geometry.setIndex(index);
        geometry.setDrawRange(0, 0);
    };
    holdCars(firstCars);

    /** Writes `trail`'s ribbon at `first`, its first vertex, and its
     *  triangles at `firstIndex`; answers the indices written. */
    const drawTrail = (
        trail: Trail,
        { first, firstIndex }: { first: number; firstIndex: number },
        { camera, lifeSeconds }: { camera: Camera; lifeSeconds: number },
    ) => {
        const { places, ages, count } = trail;
        if (!isLaid(trail)) return 0;
        let fromHead = 0;
        for (let point = 0; point < count; point++) {
            const here = places[point];
            if (!here) continue;
            //  A run's end points lean on their own run alone.
            const ahead =
                (point > 0 && isJoined(trail, point - 1)
                    ? places[point - 1]
                    : here) ?? here;
            const behind =
                (isJoined(trail, point) ? places[point + 1] : here) ?? here;
            along.subVectors(ahead, behind);
            toEye.subVectors(camera.position, here);
            across.crossVectors(along, toEye);
            const share = Math.min((ages[point] ?? 0) / lifeSeconds, 1);
            // The live head can coincide with its first laid point.
            // Taper by distance so a duplicate never leaves a square end.
            fromHead = ahead === here ? 0 : fromHead + here.distanceTo(ahead);
            const taper = isJoined(trail, point)
                ? Math.min(1, fromHead / trailSpacing)
                : 0;
            const width = (headWidth + (tailWidth - headWidth) * share) * taper;
            across.setLength(across.lengthSq() > 0 ? width / 2 : 0);
            const fade =
                (1 - share) ** 1.5 * taper * readTrailFade(toEye.lengthSq());
            tint.copy(trailColors.head)
                .lerp(trailColors.tail, share)
                .multiplyScalar(fade);
            for (const [side, sign] of [1, -1].entries()) {
                const vertex = first + point * 2 + side;
                place.setXYZ(
                    vertex,
                    here.x + across.x * sign,
                    here.y + across.y * sign,
                    here.z + across.z * sign,
                );
                color.setXYZW(vertex, tint.r, tint.g, tint.b, 1);
            }
        }
        let written = 0;
        for (let segment = 0; segment < count - 1; segment++) {
            if (!isJoined(trail, segment)) continue;
            const near = first + segment * 2;
            index.array.set(
                [near, near + 1, near + 2, near + 1, near + 3, near + 2],
                firstIndex + written,
            );
            written += 6;
        }
        return written;
    };

    /** Draws every car's trails facing `camera`; answers the indices
     *  drawn. */
    const draw = (camera: Camera) => {
        let written = 0;
        let strip = 0;
        const drawStrip = (trail: Trail, lifeSeconds: number) => {
            written += drawTrail(
                trail,
                { first: strip * mostPoints * 2, firstIndex: written },
                { camera, lifeSeconds },
            );
            strip++;
        };
        for (const { trails, lifeSeconds } of cars)
            for (const trail of trails) drawStrip(trail, lifeSeconds);
        mesh.visible = written > 0;
        geometry.setDrawRange(0, written);
        if (mesh.visible) {
            place.needsUpdate = true;
            color.needsUpdate = true;
            index.needsUpdate = true;
        }
        return written;
    };

    return {
        mesh,
        draw,
        /** Adds a car's trails to the layer. */
        addCar(): CarSpeedTrails & { remove: () => void } {
            const car: LaidCar = {
                trails: [createTrail(), createTrail()],
                lifeSeconds: 1,
            };
            cars.add(car);
            holdCars(cars.size);
            let isLit = false;
            return {
                update(frame) {
                    const wasLit = isLit;
                    isLit = isTrailLit(isLit, frame.speed, frame.from);
                    car.lifeSeconds = frame.lifeSeconds;
                    const isRelit = isLit && !wasLit;
                    let isAnyLaid = false;
                    for (const [side, trail] of car.trails.entries()) {
                        const wheel = frame.wheels[side];
                        if (!wheel) continue;
                        stepTrail(trail, wheel, { ...frame, isLit, isRelit });
                        isAnyLaid ||= isLaid(trail);
                    }
                    return isAnyLaid;
                },
                readLength(side) {
                    const trail = car.trails[side];
                    if (!trail) return 0;
                    let length = 0;
                    for (let point = 0; isJoined(trail, point); point++) {
                        const here = trail.places[point];
                        const behind = trail.places[point + 1];
                        if (here && behind) length += here.distanceTo(behind);
                    }
                    return length;
                },
                clear() {
                    for (const trail of car.trails) trail.count = 0;
                    isLit = false;
                },
                remove() {
                    cars.delete(car);
                },
            };
        },
    };
}

/** A layer of every car's trails, as `createSpeedTrailLayer` makes it. */
export type SpeedTrailLayer = ReturnType<typeof createSpeedTrailLayer>;

/** A copy of the trails' mesh for the loading screen to build its shader
 *  with, drawing its empty ribbons with the shared material, which it
 *  keeps. */
export function createSpeedTrailCopy() {
    const { mesh } = createSpeedTrailLayer();
    //  A mesh that draws no triangles builds no pipeline.
    mesh.geometry.setDrawRange(0, Infinity);
    return mesh;
}

/** Each scene's one layer of trails. */
const trailLayers = createSceneLayers(createSpeedTrailLayer);

/** One car's trails in its scene's shared layer, held from the car's effect
 *  setup to its cleanup. Each car's frame steps its own trails and draws the
 *  whole layer again, so the layer holds every car's step of this frame by
 *  the last car's draw. */
export function useSpeedTrails() {
    const scene = useThree((state) => state.scene);
    const held = useMemo(() => {
        let layer: SpeedTrailLayer | null = null;
        let car: ReturnType<SpeedTrailLayer["addCar"]> | null = null;
        return {
            hold() {
                const hold = trailLayers.acquire(scene);
                layer = hold.layer;
                car = layer.addCar();
                return () => {
                    car?.remove();
                    hold.release();
                    car = null;
                    layer = null;
                };
            },
            /** Steps this car's trails and draws the layer facing
             *  `camera`. */
            update(frame: SpeedTrailFrame, camera: Camera) {
                if (!car || !layer) return;
                car.update(frame);
                layer.draw(camera);
            },
            clear() {
                car?.clear();
            },
        };
    }, [scene]);
    useEffect(() => held.hold(), [held]);
    return held;
}
