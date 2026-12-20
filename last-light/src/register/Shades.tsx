import { useFrame } from "@react-three/fiber";
import {
    GroundTrait,
    useQueryFirst,
    useTrait,
    createSeededRandom,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    CanvasTexture,
    Color,
    DoubleSide,
    type Group,
    PlaneGeometry,
    type Texture,
    Vector2,
} from "three";
import {
    cameraPosition,
    color,
    cross,
    Fn,
    float,
    max,
    mix,
    modelWorldMatrix,
    positionGeometry,
    positionWorld,
    smoothstep,
    step,
    texture,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { readSmokeFractal } from "./noise";

//  A shade as drifting smoke: a stooped figure of dark translucent air
//  that turns to face the eye about its upright, its edge and body eaten
//  by noise rising through it, and a branch it copied standing inside as
//  a flat black shape. Inside the lantern's light it is half there.

/** What a shade's material is made from. */
export type ShadeLook = Pick<
    ShadesProps,
    "colour" | "litColour" | "lantern" | "radius" | "fray"
> & {
    /** The branch inside, its red channel its share of a texel. */
    branch: Texture;
};

/** A shade's material, and the clock it drifts by, in seconds. */
export function createShadeMaterial({
    colour,
    litColour,
    lantern,
    radius,
    fray,
    branch,
}: ShadeLook) {
    const time = uniform(0);
    /** Metres across and up the figure stands. */
    const size = uniform(new Vector2(1, 1));
    /** Offsets the noise, so no two shades waver alike. */
    const seed = uniform(0);
    //  The plane turns to face the eye about its upright, standing on its
    //  foot.
    const centre = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
    const toEye = cameraPosition.sub(centre).mul(vec3(1, 0, 1));
    const ahead = toEye.add(vec3(1e-4, 0, 0)).normalize();
    const across = cross(vec3(0, 1, 0), ahead).normalize();
    //  In the plane's own space, which its group only moves: the group
    //  turns and scales nothing.
    const turned = across
        .mul(positionGeometry.x.mul(size.x))
        .add(vec3(0, 1, 0).mul(positionGeometry.y.add(0.5).mul(size.y)));
    const shade = Fn(() => {
        const y = uv().y;
        //  The figure wavers: its outline is pushed sideways by slow noise.
        const sway = readSmokeFractal(
            vec3(uv().mul(vec2(2, 3)), time.mul(0.35).add(seed)),
        ).sub(0.5);
        const x = uv().x.sub(0.5).mul(2).add(sway.mul(0.45));
        //  A faceless stooped figure: narrow at the foot, widest at the
        //  shoulders, a hooded head.
        const shoulders = smoothstep(0, 0.62, y)
            .mul(float(1).sub(smoothstep(0.72, 0.82, y)))
            .mul(0.42);
        const head = smoothstep(0.74, 0.8, y)
            .mul(float(1).sub(smoothstep(0.9, 0.98, y)))
            .mul(0.2);
        const width = max(shoulders.add(float(1).sub(y).mul(0.1)), head);
        const figure = float(1)
            .sub(smoothstep(width.mul(0.5), width, x.abs()))
            .mul(smoothstep(0, 0.12, y));
        //  Smoke rising through it in vertical strands.
        const smoke = readSmokeFractal(
            vec3(
                uv().x.mul(7),
                y.mul(2.2).sub(time.mul(0.32)),
                time.mul(0.08).add(seed),
            ),
        );
        //  The noise must pass a threshold that rises toward the edge,
        //  toward the foot, and most where the lantern's light touches it,
        //  so the core holds, the edge and foot tatter, and the lit side
        //  frays into strands and flecks.
        const inLight = float(1).sub(
            smoothstep(
                radius - 0.25,
                radius + 0.25,
                positionWorld.xz.sub(vec2(lantern.x, lantern.z)).length(),
            ),
        );
        const threshold = float(0.1)
            .add(float(1).sub(figure).mul(0.45))
            .add(inLight.mul(fray))
            .add(
                float(1)
                    .sub(smoothstep(0.05, 0.45, y))
                    .mul(0.3),
            );
        const smokeAlpha = step(0.02, figure).mul(
            smoothstep(threshold, threshold.add(0.07), smoke),
        );
        //  The copied branch inside, a flat black shape.
        const limb = texture(branch, vec2(uv().x.add(sway.mul(0.05)), y)).r;
        const alpha = max(
            smokeAlpha,
            limb.mul(figure).mul(inLight.mul(-0.45).add(0.95)),
        );
        //  The smoke catches a little of the sky's light at its thin edge
        //  and darkens toward its core; the branch inside is black.
        const dark = color(new Color(colour));
        const smokeColour = mix(
            dark,
            dark.mul(0.12),
            smoothstep(0.35, 0.85, figure.mul(smoke)),
        );
        const lit = mix(smokeColour, color(new Color(litColour)), inLight);
        return vec4(mix(lit, vec3(0), limb), alpha.mul(0.92));
    });
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        //  Its body writes its depth, as the classic material did, so a
        //  transparent draw behind it that sorts after it stays hidden.
        depthWrite: true,
        side: DoubleSide,
        //  The thin smoke draws no depth: only the body past this writes
        //  it, 0.2 of the smoke's own alpha before its 0.92.
        alphaTest: 0.2 * 0.92,
    });
    //  A position node, not a vertex node, so the fog and every other
    //  read of the world position see the turned figure.
    material.positionNode = turned;
    material.colorNode = shade();
    return { material, time, size, seed };
}

/** A branch drawn as a black silhouette on a canvas: a crooked stem that
 *  forks upward. Its red channel is the branch's share of a texel. */
function drawBranch(seed: number): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Shades: no 2D canvas to draw a branch on.");
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#fff";
    context.lineCap = "round";
    const draw = createSeededRandom(seed);
    const limb = (
        x: number,
        y: number,
        angle: number,
        length: number,
        width: number,
        depth: number,
    ) => {
        const endX = x + Math.cos(angle) * length;
        const endY = y - Math.sin(angle) * length;
        context.lineWidth = width;
        context.beginPath();
        context.moveTo(x, y);
        context.quadraticCurveTo(
            (x + endX) / 2 + (draw() - 0.5) * length * 0.4,
            (y + endY) / 2,
            endX,
            endY,
        );
        context.stroke();
        if (depth === 0) return;
        const forks = draw() < 0.5 ? 2 : 3;
        for (let fork = 0; fork < forks; fork++)
            limb(
                endX,
                endY,
                angle + (fork - (forks - 1) / 2) * 0.55 + (draw() - 0.5) * 0.3,
                length * (0.62 + draw() * 0.15),
                Math.max(width * 0.62, 1),
                depth - 1,
            );
    };
    //  From the figure's chest up into its head and shoulders.
    limb(64, 205, Math.PI / 2 + (draw() - 0.5) * 0.2, 60, 7, 4);
    const texture = new CanvasTexture(canvas);
    return texture;
}

export interface ShadeSpot {
    x: number;
    z: number;
    height: number;
    phase: number;
}

export interface ShadesProps {
    shades: readonly ShadeSpot[];
    lantern: { x: number; z: number };
    radius: number;
    colour: string;
    /** The shade's colour where the lantern's light falls on it. */
    litColour: string;
    /** How far the light frays a shade into strands, 0 to 1. */
    fray: number;
}

const plane = new PlaneGeometry(1, 1);

function Shade({
    spot,
    lantern,
    radius,
    colour,
    litColour,
    fray,
}: Omit<ShadesProps, "shades"> & { spot: ShadeSpot }) {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const groupRef = useRef<Group>(null);
    const branch = useMemo(
        () => drawBranch(11 + spot.phase * 10),
        [spot.phase],
    );
    const { material, time, size, seed } = useMemo(
        () =>
            createShadeMaterial({
                colour,
                litColour,
                lantern: { x: lantern.x, z: lantern.z },
                radius,
                fray,
                branch,
            }),
        [lantern.x, lantern.z, radius, colour, litColour, fray, branch],
    );

    useEffect(
        () => () => {
            material.dispose();
            branch.dispose();
        },
        [material, branch],
    );
    //  Each drifts on a slow loop of its own about its spot.
    useFrame(({ clock }) => {
        const seconds = clock.elapsedTime;
        time.value = seconds;
        size.value.set(spot.height * 0.62, spot.height);
        seed.value = spot.phase * 3.7;
        if (!groupRef.current || !surface) return;
        const x = spot.x + Math.sin(seconds * 0.17 + spot.phase) * 0.9;
        const z = spot.z + Math.cos(seconds * 0.13 + spot.phase) * 0.6;
        const y =
            surface.readHeightAt({ x, z }) +
            Math.sin(seconds * 0.5 + spot.phase) * 0.06 -
            0.1;
        groupRef.current.position.set(x, y, z);
    });
    return (
        <group ref={groupRef} position={[spot.x, 0, spot.z]}>
            <mesh
                geometry={plane}
                material={material}
                frustumCulled={false}
                renderOrder={1}
            />
        </group>
    );
}

/** The shades, each a smoke figure drifting about its spot. */
export function Shades({ shades, ...rest }: ShadesProps) {
    return (
        <>
            {shades.map((spot) => (
                <Shade key={`${spot.x},${spot.z}`} spot={spot} {...rest} />
            ))}
        </>
    );
}
