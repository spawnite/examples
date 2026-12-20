import { useThree } from "@react-three/fiber";
import { cosine, sine } from "@spawnite/engine/core";
import {
    PointLight,
    QualityLevel,
    useActiveQualityLevel,
    useIsWarmCopy,
} from "@spawnite/engine";
import {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    type ReactNode,
} from "react";
import {
    Mesh,
    MeshStandardMaterial,
    PlaneGeometry,
    type Group,
    type Scene,
} from "three";
import {
    attribute,
    float,
    fwidth,
    mix,
    pmremTexture,
    reflector,
    smoothstep,
    texture,
    uv,
    vec2,
} from "three/tsl";
import { MeshBasicNodeMaterial, NodeUpdateType } from "three/webgpu";
import { reflectionShareScale } from "../../views/car/carReflection";
import type { WheelPlace } from "../../views/car/carShadow";
import {
    contactMap,
    floorMap,
    floorDepth,
    stageWidth,
    sunDisc,
    sunMap,
    sunReach,
    wallHeight,
    studioMap,
    wallMap,
} from "./studioMaps";
import { seeStudioDraw } from "./studioOpening";

const quarterTurn = Math.PI / 2;

// A quarter circle rolls the floor into the wall. Its lower edge
// meets the rear of the floor at z = -1.5.
function makeCove() {
    const wall = new PlaneGeometry(stageWidth, wallHeight, 1, 80);
    const points = wall.attributes.position;
    for (let i = 0; i < points.count; i++) {
        const y = points.getY(i) + wallHeight / 2;
        const angle = Math.min(y / 0.3, quarterTurn);
        points.setY(i, 0.3 * (1 - cosine(angle)) + y - 0.3 * angle);
        points.setZ(i, -1.5 - 0.3 * sine(angle));
    }
    return wall;
}

/** The wall's dusk, with the sun's edge drawn at the screen's own pixels. */
function makeWash(tint: string) {
    const map = wallMap(tint);
    const face = sunMap(tint);
    const material = new MeshBasicNodeMaterial({ fog: false });
    const spot = uv()
        .sub(vec2(0.5, 0))
        .mul(vec2(stageWidth, wallHeight))
        .sub(vec2(sunDisc.x, sunDisc.y));
    const past = spot.length().sub(sunDisc.radius);
    const pixel = fwidth(past).max(1e-4).mul(0.75);
    const sky = smoothstep(pixel.negate(), pixel, past);
    const sun = texture(face, spot.div(2 * sunReach).add(0.5));
    material.colorNode = mix(sun.rgb, texture(map).rgb, sky);
    return material;
}

/** Draws a mirror at the sample count of the view it lies in, so what it
 *  shows wears the programs that view has built. Three keys them by it, and
 *  the mirror's first draw would otherwise build the whole scene again. */
function drawAtViewSamples(mirror: ReturnType<typeof reflector>["reflector"]) {
    const draw = mirror.updateBefore.bind(mirror);
    mirror.updateBefore = (frame) => {
        const samples = frame.renderer?.getRenderTarget()?.samples ?? 0;
        Object.assign(mirror, { samples });
        return draw(frame);
    };
}

interface FloorLook {
    tint: string;
    high: boolean;
    isEffect: boolean;
    isWarm: boolean;
}

function makeFloor({ tint, high, isEffect, isWarm }: FloorLook) {
    const map = floorMap(tint, !high, isEffect);
    const material = new MeshBasicNodeMaterial({ fog: false });
    const base = texture(map).rgb;
    // Only High renders a second view. The mip level rises towards
    // the viewer, smearing the reflection away from the contact patch.
    const mirror = high
        ? reflector({
              resolutionScale: 0.4,
              generateMipmaps: true,
              bounces: false,
          })
        : null;
    if (mirror) {
        // A hidden copy only builds the program. A mirror that draws itself
        // during that build leaves the renderer on an offscreen target, and
        // the game's picture stops.
        if (isWarm) mirror.reflector.updateBeforeType = NodeUpdateType.NONE;
        else drawAtViewSamples(mirror.reflector);
        const distance = uv().y.oneMinus().mul(floorDepth).sub(1.5).abs();
        const fade = smoothstep(0.2, 1.36, distance);
        mirror.levelNode = float(1.25).add(fade.mul(3));
        material.colorNode = base.add(
            mirror.rgb.mul(fade.oneMinus().mul(0.31)),
        );
    } else material.colorNode = base;
    return {
        material,
        mirror,
        dispose() {
            mirror?.dispose();
            material.dispose();
        },
    };
}

/** A fixed set in the moving car's frame, so only the wake recedes. */
export function Studio({
    tint,
    isEffect = false,
}: {
    tint: string;
    isEffect?: boolean;
}) {
    const high = useActiveQualityLevel() === QualityLevel.High;
    const isWarm = useIsWarmCopy();
    const wall = useMemo(() => makeCove(), []);
    const wash = useMemo(() => makeWash(tint), [tint]);
    const floor = useMemo(
        () => makeFloor({ tint, high, isEffect, isWarm }),
        [tint, high, isEffect, isWarm],
    );
    useEffect(() => () => wall.dispose(), [wall]);
    useEffect(() => () => wash.dispose(), [wash]);
    useEffect(() => () => floor.dispose(), [floor]);
    return (
        <group scale={isEffect ? 4.9 : 1}>
            <mesh geometry={wall} material={wash} />
            <mesh
                rotation-x={-quarterTurn}
                position-z={floorDepth / 2 - 1.5}
                material={floor.material}
                onBeforeRender={isWarm ? undefined : seeStudioDraw}
            >
                <planeGeometry args={[stageWidth, floorDepth]} />
                {floor.mirror && <primitive object={floor.mirror.target} />}
            </mesh>
            {!isEffect && (
                <PointLight
                    position={[1.15, 0.9, 1.3]}
                    intensity={5.5}
                    color="#d8e3ff"
                    distance={4}
                    priority={1}
                />
            )}
        </group>
    );
}

// ponytail: Three leaves a placeholder cube on the GPU per sampler.
// Reuse one for the studio car on the screen until Three frees it. A copy
// that only warms builds the same programs under whichever sky it holds.
const studioLighting = new WeakMap<Scene, ReturnType<typeof pmremTexture>>();

/** Fit a local reflection to this copy of the car. Paint and livery
 * belong to the model instance. Glass and trim are shared, so give them
 * private copies before replacing the beach environment. */
export function StudioCar({
    tint,
    children,
}: {
    tint: string;
    children: ReactNode;
}) {
    const scene = useThree((state) => state.scene);
    const isWarm = useIsWarmCopy();
    const rootRef = useRef<Group>(null);
    useLayoutEffect(() => {
        if (!rootRef.current) return;
        const map = studioMap(tint);
        let lighting = studioLighting.get(scene);
        if (lighting) {
            if (!isWarm) lighting.value = map;
        } else {
            lighting = pmremTexture(map);
            studioLighting.set(scene, lighting);
        }
        const originals = new Map<Mesh, MeshStandardMaterial>();
        const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>();
        rootRef.current.traverse((mesh) => {
            if (
                !(mesh instanceof Mesh) ||
                !(mesh.material instanceof MeshStandardMaterial)
            )
                return;
            const source = mesh.material;
            if (
                !["paint", "livery", "trim", "glass", "gear"].includes(
                    source.name,
                )
            )
                return;
            originals.set(mesh, source);
            let material = copies.get(source);
            if (!material) {
                material = source.clone();
                // Three clones the standard fields but omits our shader
                // nodes for chipped paint, crowned panels and decals.
                for (const key of Object.keys(source)) {
                    if (key.endsWith("Node") && key !== "envNode")
                        Reflect.set(material, key, Reflect.get(source, key));
                }
                // Keep the live team's colour and the livery's vertex tint.
                material.color = source.color;
                material.envMap = map;
                // Every finish uses this one prefilter, including glass
                // and gear without a reflection mask. Its generator owns
                // a render target separate from the map.
                Object.assign(material, { envNode: lighting });
                material.envMapIntensity =
                    source.name === "glass"
                        ? 4.4
                        : source.name === "paint"
                          ? 2.45
                          : 1.45;
                // The car file packs each part's reflection share into red.
                // Keep the crease dark where each crowned panel ends.
                const mask = source.roughnessMap;
                if (
                    mask &&
                    (source.name === "paint" || source.name === "trim")
                ) {
                    const share = texture(mask, uv())
                        .level(float(0))
                        .r.mul(reflectionShareScale);
                    let envNode = lighting.mul(share);
                    if (source.name === "paint") {
                        const crown = attribute<"vec3">("_crown", "vec3");
                        const fold = smoothstep(0.032, 0.107, crown.length());
                        envNode = envNode.mul(fold.mul(0.74).oneMinus());
                    }
                    Object.assign(material, { envNode });
                }
                copies.set(source, material);
            }
            mesh.material = material;
        });
        return () => {
            for (const [mesh, material] of originals) mesh.material = material;
            for (const copy of copies.values()) copy.dispose();
        };
    }, [scene, tint, isWarm]);
    return <group ref={rootRef}>{children}</group>;
}

export function TyreShade({
    hubs,
    tint,
}: {
    hubs: readonly WheelPlace[];
    tint: string;
}) {
    const high = useActiveQualityLevel() === QualityLevel.High;
    const map = useMemo(
        () => contactMap(hubs, tint, !high),
        [hubs, tint, high],
    );
    useEffect(() => () => map.dispose(), [map]);
    return (
        <mesh rotation-x={-quarterTurn} position-y={0.002}>
            <planeGeometry args={[2, 2]} />
            <meshBasicMaterial
                transparent
                depthWrite={false}
                map={map}
                fog={false}
            />
        </mesh>
    );
}
