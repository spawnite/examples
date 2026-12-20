import { useFrame } from "@react-three/fiber";
import { GroundTrait, useQueryFirst, useTrait } from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, FrontSide } from "three";
import {
    attribute,
    cameraPosition,
    clamp,
    color,
    dot,
    exp,
    Fn,
    float,
    If,
    max,
    min,
    positionWorld,
    smoothstep,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { readSmokeFractal } from "./noise";

//  The dark as a fog volume lying on the ground: an annulus from the
//  lantern's edge out, `height` metres deep, with a hard flat top. Its
//  surfaces are the volume's inner wall at the edge and its top; each
//  pixel of them works out, along the eye's ray, how far the ray runs
//  inside the volume before it leaves by the top, the ground, the outer
//  wall or back into the pool, and hides that much of what lies behind.
//  ponytail: no scene depth reaches a draw in the scene's own pass, so a
//  trunk standing inside the volume is hidden by the whole path rather
//  than the part in front of it, and a camera inside the volume sees
//  none of it; an engine fog volume that reads the depth lifts both.

/** What the dark's material is made from. */
export type DarkLook = Pick<
    DarkProps,
    "centre" | "inner" | "outer" | "depth" | "density" | "colour" | "warm"
>;

/** The dark's material, and the clock it drifts by, in seconds. */
export function createDarkMaterial({
    centre,
    inner,
    outer,
    depth,
    density,
    colour,
    warm,
}: DarkLook) {
    const time = uniform(0);
    const middle = vec2(centre.x, centre.z);
    const shade = Fn(() => {
        const world = positionWorld;
        const ground = attribute<"float">("ground", "float");
        const ray = world.sub(cameraPosition).normalize();
        const run = float(120).toVar();
        const top = ground.add(depth);
        If(ray.y.greaterThan(1e-4), () => {
            run.assign(min(run, max(top.sub(world.y).div(ray.y), 0)));
        });
        If(ray.y.lessThan(-1e-4), () => {
            run.assign(
                min(run, max(world.y.sub(ground).div(ray.y.negate()), 0)),
            );
        });
        const from = world.xz.sub(middle);
        const a = dot(ray.xz, ray.xz);
        If(a.greaterThan(1e-6), () => {
            const b = dot(from, ray.xz);
            const outside = b
                .mul(b)
                .sub(a.mul(dot(from, from).sub(outer * outer)));
            If(outside.greaterThan(0), () => {
                const leave = b.negate().add(outside.sqrt()).div(a);
                If(leave.greaterThan(0), () => run.assign(min(run, leave)));
            });
            const inside = b
                .mul(b)
                .sub(a.mul(dot(from, from).sub(inner * inner)));
            If(inside.greaterThan(0), () => {
                const back = b.negate().sub(inside.sqrt()).div(a);
                If(back.greaterThan(1e-3), () => run.assign(min(run, back)));
            });
        });
        //  The body drifts: its thickness along the ray, sampled at three
        //  points, swings between about half and one and a half times.
        const drift = vec3(time.mul(0.035), time.mul(0.01), time.mul(0.025));
        const sample = (index: number) =>
            readSmokeFractal(
                world
                    .add(ray.mul(run).mul((index + 0.5) / 3))
                    .mul(vec3(0.22, 0.6, 0.22))
                    .add(drift),
            );
        const body = sample(0).add(sample(1)).add(sample(2)).div(3);
        const thickness = body.mul(1.3).add(0.35).mul(run).mul(density);
        const alpha = float(1).sub(exp(thickness.negate()));
        //  The lantern's light reaches a little way into the dark's face.
        //  Its face takes the lantern's light where it meets the pool, in
        //  the drifting wisps more than between them, and the sky's
        //  faintly near its top, so it reads as a body of smoke rather
        //  than a wall.
        const reach = max(from.length().sub(inner), 0);
        const rise = clamp(world.y.sub(ground).div(depth), 0, 1);
        const wisp = readSmokeFractal(
            world.mul(vec3(0.9, 2.2, 0.9)).add(drift.mul(3)),
        );
        const lit = exp(reach.mul(-1.4))
            .mul(rise.mul(-0.7).add(1))
            .mul(wisp.mul(1.2).add(0.4));
        const sky = vec3(0.025, 0.035, 0.07)
            .mul(smoothstep(0.5, 1, rise))
            .mul(wisp);
        return vec4(sky.add(color(colour)).add(color(warm).mul(lit)), alpha);
    });
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        //  It writes its surface's depth, as the classic material did, so a
        //  transparent draw behind it that sorts after it stays hidden.
        //  The scene's fog lays the air in front of it from each pixel's
        //  own distance.
        depthWrite: true,
        side: FrontSide,
    });
    material.colorNode = shade();
    return { material, time };
}

export interface DarkProps {
    /** The lantern's foot, the volume's centre. */
    centre: { x: number; z: number };
    /** Metres from the centre to the volume's inner wall on average. */
    inner: number;
    /** The inner wall's radius at each angle: the pool's edge. */
    innerAt: (angle: number) => number;
    /** Metres from the centre to its outer wall. */
    outer: number;
    /** Metres the volume stands above the ground: its hard top. */
    depth: number;
    /** How much of the light a metre of it takes. */
    density: number;
    colour: string;
    /** The lantern's light on the dark's face at the edge. */
    warm: string;
}

const rings = 40;
const segments = 180;

/** The dark lying past the lantern's edge. */
export function Dark({
    centre,
    inner,
    innerAt,
    outer,
    depth,
    density,
    colour,
    warm,
}: DarkProps) {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const geometry = useMemo(() => {
        if (!surface) return undefined;
        const heightAt = (x: number, z: number) =>
            surface.readHeightAt({ x, z });
        const positions: number[] = [];
        const grounds: number[] = [];
        const indices: number[] = [];
        const add = (x: number, y: number, z: number, ground: number) => {
            positions.push(x, y, z);
            grounds.push(ground);
            return grounds.length - 1;
        };
        //  The top, finer near the edge where the eye meets it.
        const top: number[][] = [];
        for (let ring = 0; ring <= rings; ring++) {
            const row: number[] = [];
            for (let step = 0; step < segments; step++) {
                const angle = (step / segments) * Math.PI * 2;
                const edge = innerAt(angle);
                const radius = edge + (outer - edge) * (ring / rings) ** 1.7;
                const x = centre.x + Math.cos(angle) * radius;
                const z = centre.z + Math.sin(angle) * radius;
                const ground = heightAt(x, z);
                row.push(add(x, ground + depth, z, ground));
            }
            top.push(row);
        }
        for (let ring = 0; ring < rings; ring++)
            for (let step = 0; step < segments; step++) {
                const next = (step + 1) % segments;
                const a = top[ring][step];
                const b = top[ring][next];
                const c = top[ring + 1][step];
                const d = top[ring + 1][next];
                indices.push(a, b, c, b, d, c);
            }
        //  The inner wall, facing the pool, from under the ground to the top.
        const low: number[] = [];
        const high: number[] = [];
        for (let step = 0; step < segments; step++) {
            const angle = (step / segments) * Math.PI * 2;
            const edge = innerAt(angle);
            const x = centre.x + Math.cos(angle) * edge;
            const z = centre.z + Math.sin(angle) * edge;
            const ground = heightAt(x, z);
            low.push(add(x, ground - 0.4, z, ground));
            high.push(add(x, ground + depth, z, ground));
        }
        for (let step = 0; step < segments; step++) {
            const next = (step + 1) % segments;
            indices.push(low[step], low[next], high[step]);
            indices.push(high[step], low[next], high[next]);
        }
        const made = new BufferGeometry();
        made.setAttribute(
            "position",
            new BufferAttribute(new Float32Array(positions), 3),
        );
        made.setAttribute(
            "ground",
            new BufferAttribute(new Float32Array(grounds), 1),
        );
        made.setIndex(indices);
        made.computeBoundingSphere();
        return made;
    }, [surface, centre.x, centre.z, innerAt, outer, depth]);
    useEffect(() => () => geometry?.dispose(), [geometry]);

    const { material, time } = useMemo(
        () =>
            createDarkMaterial({
                centre,
                inner,
                outer,
                depth,
                density,
                colour,
                warm,
            }),
        [centre.x, centre.z, inner, outer, depth, density, colour, warm],
    );
    useEffect(() => () => material.dispose(), [material]);
    useFrame(({ clock }) => {
        time.value = clock.elapsedTime;
    });

    if (!geometry) return null;
    return (
        <mesh
            geometry={geometry}
            material={material}
            frustumCulled={false}
            renderOrder={2}
        />
    );
}
