import { useFrame } from "@react-three/fiber";
import {
    PointLight,
    useWorld,
    type PointLightObject,
    type PointLightProps,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import {
    useCallback,
    useLayoutEffect,
    useRef,
    useSyncExternalStore,
    type Ref,
} from "react";
import { useFrameSieges } from "../night/frameSieges";

//  A lamp's light as the world's lamps throw it: the engine's point light
//  at its night strength times the frame's one lamp share
//  (`readLampShare` in `src/night/clock.ts`), none by day, rising through
//  the dusk and whole at night. A torch, a kiln and a yard's lamp each burn
//  at every hour; the sun outshines what they throw. One frame callback
//  on the page writes every lamp, `LampLights`, and while no first bell's
//  column stands and the share holds, as all day and all night, it visits
//  none. The world's first lamp mounts it, inside the scene, and it moves
//  to another lamp when that one goes, so every scene that stands a lamp
//  writes it and none needs to mount the writer.

/** Writes `light` at `intensity` times `share` where the share differs
 *  from `written`, the share last written, and answers the share it holds
 *  now. Hidden while it gives none, so it holds no light slot. A flame's
 *  flicker round the written intensity reads each write as its new
 *  middle. */
export function writeLampLight(
    light: Pick<PointLightObject, "intensity" | "visible">,
    intensity: number,
    share: number,
    written: number,
): number {
    if (share === written) return written;
    light.intensity = intensity * share;
    light.visible = share > 0;
    return share;
}

/** One lamp the page writes: its light, its night strength and the share
 *  last written, -1 before the first. */
interface Lamp {
    light: PointLightObject;
    intensity: number;
    written: number;
}

/** A world's lamps, and the world's share they were all last written at,
 *  NaN where one joined or changed since. */
interface WorldLamps {
    lamps: Set<Lamp>;
    share: number;
    /** The lamp that mounts the world's one writer, null with none. */
    driver: Lamp | null;
    /** The lamps' renders waiting on a change of `driver`. */
    listeners: Set<() => void>;
}

const worlds = new WeakMap<World, WorldLamps>();

function readWorldLamps(world: World) {
    let held = worlds.get(world);
    if (!held) {
        held = {
            lamps: new Set(),
            share: Number.NaN,
            driver: null,
            listeners: new Set(),
        };
        worlds.set(world, held);
    }
    return held;
}

/** Hands the world's writer to its first lamp where its driver is gone,
 *  and tells the lamps' renders. */
function electDriver(held: WorldLamps) {
    if (held.driver && held.lamps.has(held.driver)) return;
    held.driver = held.lamps.values().next().value ?? null;
    for (const listener of held.listeners) listener();
}

/** Writes each of `world`'s lamps at its share: the world's `share` for
 *  all of them where no column stands, or each one's `readShareAt` where
 *  `hasColumns`. With no column and the share as last written, it visits
 *  no lamp. */
export function writeLamps(
    world: World,
    share: number,
    hasColumns: boolean,
    readShareAt: (x: number, z: number) => number,
) {
    const held = readWorldLamps(world);
    if (!hasColumns && share === held.share) return;
    held.share = hasColumns ? Number.NaN : share;
    for (const lamp of held.lamps) {
        //  Where the light stood at the last draw, its matrix read, not
        //  walked: a lamp stands still or rides what carries it.
        const at = lamp.light.matrixWorld.elements;
        lamp.written = writeLampLight(
            lamp.light,
            lamp.intensity,
            hasColumns ? readShareAt(at[12], at[14]) : share,
            lamp.written,
        );
    }
}

/** A world's one writer of its lamps, which the lamp that drives it
 *  mounts inside the scene. */
function LampLights() {
    const world = useWorld();
    const sieges = useFrameSieges();
    useFrame(() => {
        const hasColumns = sieges.readFirstDusks().length > 0;
        writeLamps(
            world,
            hasColumns ? Number.NaN : sieges.readLampShareAt(0, 0),
            hasColumns,
            sieges.readLampShareAt,
        );
    });
    return null;
}

/** A `PointLight` that throws its light by the lamp share where it stands:
 *  `intensity` is its strength at night. `LampLights` writes it. */
export function LampLight({
    ref,
    intensity = 1,
    ...props
}: PointLightProps & { ref?: Ref<PointLightObject> }) {
    const world = useWorld();
    const lampRef = useRef<Lamp | null>(null);
    //  The strength a light that joins takes, so a ref that attaches again
    //  at the same strength keeps it.
    const intensityRef = useRef(intensity);
    const mount = useCallback(
        (light: PointLightObject | null) => {
            const held = readWorldLamps(world);
            if (lampRef.current) held.lamps.delete(lampRef.current);
            lampRef.current = null;
            if (light) {
                //  Dark until the first write, so it never shows by day.
                light.visible = false;
                lampRef.current = {
                    light,
                    intensity: intensityRef.current,
                    written: -1,
                };
                held.lamps.add(lampRef.current);
                held.share = Number.NaN;
            }
            electDriver(held);
            if (typeof ref === "function") ref(light);
            else if (ref) ref.current = light;
        },
        [world, ref],
    );
    useLayoutEffect(() => {
        intensityRef.current = intensity;
        const lamp = lampRef.current;
        if (!lamp) return;
        lamp.intensity = intensity;
        lamp.written = -1;
        readWorldLamps(world).share = Number.NaN;
    }, [world, intensity]);
    const held = readWorldLamps(world);
    const isDriver = useSyncExternalStore(
        useCallback(
            (listener: () => void) => {
                held.listeners.add(listener);
                return () => held.listeners.delete(listener);
            },
            [held],
        ),
        () => held.driver !== null && held.driver === lampRef.current,
    );
    return (
        <>
            <PointLight ref={mount} intensity={intensity} {...props} />
            {isDriver && <LampLights />}
        </>
    );
}
