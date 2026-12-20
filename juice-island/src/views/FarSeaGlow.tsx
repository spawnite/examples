import { useFrame } from "@react-three/fiber";
import {
    calculateDaylight,
    findTimeOfDay,
    useActiveQualityLevel,
    useWorld,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    Color,
    DataTexture,
    LinearFilter,
    MathUtils,
    type Mesh,
    MeshBasicMaterial,
    RingGeometry,
} from "three";
import { islandLook } from "./look";
import { lowQualities } from "./lowQuality";

//  The island's gold lies on the far sea toward the sun, on a horizon
//  the tycoon camera never sees: it looks 20° to 60° down, and the sun
//  stands to its right, so the height fog's sun glow, which follows the
//  angle to the sun, never reaches the frame. This ring lies just over the
//  sea round the camera and mixes the sea toward the haze's gold by
//  distance and by the sun's bearing alone, as Unreal's and HDRP's fog
//  scatter it toward a low sun. One draw, at every quality level: Low
//  draws no height fog.

/** Metres from the camera, along the ground, over which the gold rises
 *  from none to whole, so the near sea keeps its turquoise, and the
 *  ring's far edge, past the fog's end. */
const glowNear = 60;
const glowFull = 130;
const glowFar = 600;
/** Metres over the sea the ring lies: over the swell's highest crest,
 *  0.24 m where all four waves meet, and under the lowest dry sand, such
 *  as the islet's at 0.43 m, so it tints the water and not the land. */
const glowHeight = 0.3;
/** How tightly the gold gathers on the sun's bearing: the power of the
 *  cosine of the angle to it. */
const bearingPower = 1.5;
/** The haze's gold, and how far the sea mixes toward it at the day's
 *  fullest share, held to whole. */
const gold = new Color("#ffa25a");
const glowStrength = 1;
/** The post chain blends before its tone map, so its gold stands three
 *  times white and the turquoise mixed toward it reads peach rather than
 *  grey. A phone's levels draw no chain: the material tone maps the gold
 *  before it blends, so the gold stays itself and the sea mixes further
 *  toward it, in the day's share and in the map's. Each read beside the
 *  opening view's far corner, at Medium and at Low. */
const chainGoldScale = 3;
const phoneGoldScale = 1.2;
const phoneShareGain = 2;
const phoneMapGain = 2.5;
/** Sections round the ring, and texels along each side of the map of
 *  the gold's share: about 9 m each, over a share that changes slowly. */
const ringSections = 96;
const shareTexels = 128;

/** The gold's share over the ring's square, whole on +x and rising
 *  outward and times `gain`, in the green an alpha map reads. */
function buildShareMap(gain: number) {
    const texels = new Uint8Array(shareTexels * shareTexels * 4);
    for (let row = 0; row < shareTexels; row++)
        for (let column = 0; column < shareTexels; column++) {
            const x = ((column + 0.5) / shareTexels - 0.5) * 2 * glowFar;
            const z = ((row + 0.5) / shareTexels - 0.5) * 2 * glowFar;
            const distance = Math.hypot(x, z);
            const bearing = Math.max(x / distance, 0) ** bearingPower;
            const share =
                bearing * MathUtils.smoothstep(distance, glowNear, glowFull);
            texels.fill(
                Math.round(Math.min(share * gain, 1) * 255),
                (row * shareTexels + column) * 4,
                (row * shareTexels + column + 1) * 4,
            );
        }
    const map = new DataTexture(texels, shareTexels, shareTexels);
    map.magFilter = LinearFilter;
    map.minFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
}

/** The far sea's gold toward the sun, strongest as the sun nears the
 *  horizon and gone at noon and through the night. */
export function FarSeaGlow() {
    const world = useWorld();
    const ring = useRef<Mesh>(null);
    const isPhone = lowQualities.has(useActiveQualityLevel());
    const geometry = useMemo(() => {
        const flat = new RingGeometry(glowNear, glowFar, ringSections);
        flat.rotateX(-Math.PI / 2);
        return flat;
    }, []);
    const material = useMemo(
        () =>
            new MeshBasicMaterial({
                color: gold
                    .clone()
                    .multiplyScalar(isPhone ? phoneGoldScale : chainGoldScale),
                alphaMap: buildShareMap(isPhone ? phoneMapGain : 1),
                transparent: true,
                depthWrite: false,
                fog: false,
            }),
        [isPhone],
    );
    useEffect(
        () => () => {
            material.alphaMap?.dispose();
            material.dispose();
        },
        [material],
    );
    useFrame(({ camera }) => {
        const mesh = ring.current;
        const hour = findTimeOfDay(world);
        if (!mesh || hour === undefined) return;
        const { direction, sunShare, nightShare } = calculateDaylight(hour);
        //  The look turns the sun's path by its north offset.
        const bearing =
            Math.atan2(direction.z, direction.x) -
            (islandLook.northOffsetRadians ?? 0);
        mesh.position.set(camera.position.x, glowHeight, camera.position.z);
        mesh.rotation.y = -bearing;
        const share = (1 - sunShare) * (1 - nightShare);
        const gain = isPhone ? phoneShareGain : 1;
        material.opacity = Math.min(glowStrength * gain * share, 1);
        mesh.visible = share > 0;
    });
    return (
        <mesh
            ref={ring}
            geometry={geometry}
            material={material}
            renderOrder={1}
            frustumCulled={false}
        />
    );
}
