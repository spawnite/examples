import { useActiveQualityLevel, useModel } from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    BackSide,
    type Camera,
    Color,
    type Group,
    type Material,
    Mesh,
    MeshStandardMaterial,
    OrthographicCamera,
    Vector3,
} from "three";
import {
    cameraProjectionMatrix,
    cross,
    dot,
    float,
    Fn,
    length,
    max,
    min,
    mix,
    modelViewMatrix,
    normalize,
    normalView,
    normalWorld,
    positionLocal,
    positionViewDirection,
    pow,
    saturate,
    smoothstep,
    select,
    texture,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import models from "../../models.json";
import { tuningDefaults } from "../../tuning/defaults";
import {
    outlinePixelSpan,
    readBallRimShare,
    readBallShown,
    readOutlinePixels,
} from "./ballNear";
import { isLowQuality } from "../effects/effectLook";
import {
    belowCourtBloom,
    courtBloomThreshold,
    readBloomScale,
} from "../light/courtBloom";
import { useCameraSettings } from "../../settings/cameraSettings";

//  The paneled volleyball, drawn round its centre. The file is the
//  default ball, 0.9 m in radius; a tuned radius scales it, evenly, so it
//  stays round at every size and speed.

const modelPath = models.volleyball.path;
/** The radius the file is built at, metres. */
const fileRadius = 0.9;
/** How much of its own colour the ball gives off. */
const ballGlow = 0.32;
/** The dark outline round the ball. */
const outlineColor = "#0b0d14";
/** The pale rim inside the outline far off, and how much light it gives
 *  when whole: a warm off-white, so it reads on the blue board and on
 *  the darker windows without matching the lit ones. */
const rimColor = "#fff6e6";
const rimGlow = 1.1;

/** How much of the ball shows at the player's own camera distance. */
const readShown = (distance: number, radius: number) =>
    readBallShown(distance, radius, useCameraSettings.getState().distance);

export interface BallModelProps {
    /** The ball's radius, metres: the tuning's `ballRadius`. */
    radius?: number;
}

/** The volleyball at `radius`. */
export function BallModel({
    radius = tuningDefaults.ballRadius,
}: BallModelProps) {
    const { scene } = useModel(modelPath);
    const low = isLowQuality(useActiveQualityLevel());
    const ballRef = useRef<Group>(null);
    //  The eye that draws the ball, read at each draw rather than each
    //  frame, so a shot's or a reflection's own camera fades it as well.
    const readEyeDistance = useMemo(() => {
        const centre = new Vector3();
        const eye = new Vector3();
        return (camera: Camera) => {
            const group = ballRef.current;
            if (!group) return Infinity;
            centre.setFromMatrixPosition(group.matrixWorld);
            eye.setFromMatrixPosition(camera.matrixWorld);
            return centre.distanceTo(eye);
        };
    }, []);
    //  The outline: the ball's own mesh drawn from inside, each vertex
    //  pushed a few pixels across the screen, square to the ball's rim, so
    //  the ball holds a dark edge against the pale sand and the lit stand
    //  alike. The push is `pushOutlinePoint`'s sums, which the test
    //  measures; its width is the same whatever the lens stretches.
    const { outlineMaterial, outlineLook } = useMemo(() => {
        const outlineLook = {
            pixels: uniform(2),
            aspect: uniform(16 / 9),
            isFlat: uniform(0),
        };
        const material = new MeshBasicNodeMaterial({
            color: outlineColor,
            side: BackSide,
            alphaHash: true,
            name: "Ball outline",
        });
        material.vertexNode = Fn(() => {
            const { pixels, aspect, isFlat } = outlineLook;
            const view = modelViewMatrix.mul(vec4(positionLocal, 1));
            const clip = cameraProjectionMatrix.mul(view).toVar();
            const outwardView = modelViewMatrix.mul(
                vec4(normalize(positionLocal), 0),
            ).xyz;
            //  The eye's ray to the vertex, straight ahead for a flat view.
            const ray = mix(view.xyz, vec3(0, 0, -1), isFlat);
            const outward = cameraProjectionMatrix.mul(vec4(outwardView, 0));
            const along = cameraProjectionMatrix.mul(
                vec4(cross(outwardView, ray), 0),
            );
            const toScreen = (direction: typeof outward) =>
                vec2(
                    direction.x
                        .mul(clip.w)
                        .sub(clip.x.mul(direction.w))
                        .mul(aspect),
                    direction.y.mul(clip.w).sub(clip.y.mul(direction.w)),
                );
            const out = toScreen(outward);
            const rim = toScreen(along);
            const square = vec2(rim.y.negate(), rim.x);
            const facing = select(
                dot(square, out).lessThan(0),
                square.negate(),
                square,
            );
            const way = select(
                length(facing).lessThanEqual(length(out).mul(1e-6)),
                out,
                facing,
            );
            const unit = way.div(max(length(way), 1e-12));
            const reach = pixels.mul(outlinePixelSpan).mul(clip.w);
            return vec4(
                clip.x.add(unit.x.mul(reach).div(aspect)),
                clip.y.add(unit.y.mul(reach)),
                clip.z,
                clip.w,
            );
        })();
        return { outlineMaterial: material, outlineLook };
    }, []);
    useEffect(() => () => outlineMaterial.dispose(), [outlineMaterial]);
    //  How much of the pale rim shows, set at each draw from the eye that
    //  draws the ball.
    const rimShare = useMemo(() => uniform(0), []);
    const { root, owned } = useMemo(() => {
        const copy = scene.clone(true);
        //  The lit copies are this ball's own: the model's texture and
        //  geometry stay shared with the cache.
        const owned: Material[] = [];
        const meshes: Mesh[] = [];
        copy.traverse((item) => {
            if (item instanceof Mesh) meshes.push(item);
        });
        for (const item of meshes) {
            // Keep the landing cue straight under the ball. A shadow
            // cast by the sun would land well to one side.
            item.castShadow = false;
            //  A little of its own light, from its own colours, so the pale
            //  panels hold against the night at the far end.
            if (item.material instanceof MeshStandardMaterial) {
                const source = item.material;
                const lit = new MeshStandardNodeMaterial();
                lit.setValues({
                    name: source.name,
                    color: source.color,
                    map: source.map,
                    normalMap: source.normalMap,
                    // Spread the key over the stitched panels so a small
                    // highlight cannot travel across a seam as the ball turns.
                    roughness: 0.92,
                    roughnessMap: source.roughnessMap,
                    metalness: source.metalness,
                    metalnessMap: source.metalnessMap,
                    //  A dithered fade, so the ball stays in the opaque
                    //  pass while it fades near the eye.
                    alphaHash: true,
                });
                const tint = vec3(...source.color.toArray());
                const own = source.map
                    ? texture(source.map).rgb.mul(tint)
                    : tint;
                //  A pale band round the ball's edge as the eye sees it,
                //  about a quarter of its radius, inside the dark outline.
                const edge = pow(
                    float(1).sub(
                        saturate(dot(normalView, positionViewDirection)),
                    ),
                    2,
                );
                // Lift the whites over the pale sand. A saturated panel has
                // at least one low channel and keeps its colour and shading.
                const white = smoothstep(
                    0.1,
                    0.6,
                    min(own.r, min(own.g, own.b)),
                );
                lit.emissiveNode = mix(
                    own.mul(white.mul(0.5).add(ballGlow)),
                    vec3(...new Color(rimColor).toArray()).mul(rimGlow),
                    edge.mul(rimShare),
                );
                // Keep the lamp response on the upper white panels as the
                // ball rolls. The lower turn takes only the sand's bounce.
                const shaded = belowCourtBloom(0.3);
                // Bloom already spreads light across a large white panel.
                // As it recedes, the panel covers less of the glow's kernel.
                const gain = low
                    ? float(0.54)
                    : mix(float(0.1), float(0.48), rimShare);
                const flood = smoothstep(-0.58, 0.24, normalWorld.y)
                    .mul(gain)
                    .add(0.06);
                const near = rimShare.oneMinus();
                // Cool the lower coloured panels and let the top catch
                // the sky. The pale panels already take the flood light.
                const sky = mix(
                    vec3(0.58, 0.64, 0.74),
                    vec3(1.25),
                    smoothstep(-0.46, 0.81, normalWorld.y),
                );
                const bounce = mix(vec3(1), sky, white.oneMinus().mul(near));
                const panel = shaded.rgb
                    .mul(white.mul(flood).add(1))
                    .mul(bounce);
                let surface = panel;
                if (!low) {
                    // Bloom ramps up over 0.03 above the threshold. Hold
                    // the near whites partway up that ramp to keep seams
                    // clear. The smaller, distant ball keeps its full rim.
                    const limit = readBloomScale(
                        panel,
                        0.15,
                        courtBloomThreshold + 0.022,
                    );
                    // Take the last strip below bloom so the outline holds.
                    const border = smoothstep(0.42, 0.56, edge).mul(0.025);
                    surface = panel.mul(
                        mix(float(1), limit.mul(border.oneMinus()), near),
                    );
                }
                lit.outputNode = vec4(surface, shaded.a);
                item.material = lit;
                owned.push(lit);
                item.onBeforeRender = (_renderer, _scene, camera) => {
                    const distance = readEyeDistance(camera);
                    lit.opacity = readShown(distance, radius);
                    rimShare.value = readBallRimShare(distance);
                };
            }
            const hull = new Mesh(item.geometry, outlineMaterial);
            hull.castShadow = false;
            //  Pushed out in its vertex stage, past the bounds the
            //  renderer's culling test reads.
            hull.frustumCulled = false;
            //  Read at each draw, with the camera that draws it: from
            //  inside, the hull's back faces would fill the screen black.
            hull.onBeforeRender = (_renderer, _scene, camera) => {
                const distance = readEyeDistance(camera);
                outlineMaterial.opacity = readShown(distance, radius);
                const projection = camera.projectionMatrix.elements;
                const isFlat = camera instanceof OrthographicCamera;
                outlineLook.pixels.value = readOutlinePixels({
                    distance,
                    radius,
                    projectionScale: projection[5],
                    isOrthographic: isFlat,
                });
                outlineLook.aspect.value = projection[5] / projection[0];
                outlineLook.isFlat.value = isFlat ? 1 : 0;
            };
            item.add(hull);
        }
        return { root: copy, owned };
    }, [
        scene,
        low,
        radius,
        readEyeDistance,
        outlineMaterial,
        outlineLook,
        rimShare,
    ]);
    useEffect(
        () => () => {
            for (const material of owned) material.dispose();
        },
        [owned],
    );
    return (
        <group ref={ballRef}>
            <primitive object={root} scale={radius / fileRadius} />
        </group>
    );
}

/** Starts fetching the ball's model ahead of the first ball. */
BallModel.preload = () => useModel.preload(modelPath);
