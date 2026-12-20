import { useFrame } from "@react-three/fiber";
import { GroupTrait } from "../group/group";
import { useEffect, useMemo, useState } from "react";
import {
    AdditiveBlending,
    Color,
    DataTexture,
    DoubleSide,
    InstancedMesh,
    LinearFilter,
    Matrix4,
    MeshBasicMaterial,
    PlaneGeometry,
    Quaternion,
    RGBAFormat,
    Vector3,
} from "three";
import {
    InstancedModel,
    useQuery,
    useTrait,
    useWorld,
    Views,
    type GroundPosition,
    type HeightfieldSurface,
    type InstancePlacement,
} from "@spawnite/engine";
import { TransformTrait, type Entity } from "@spawnite/engine/core";
//  The ring stone's model, registered with its painted material.
import "../models";
import { useFrameSieges } from "../night/frameSieges";
import {
    LanternTrait,
    readLanternLight,
    readLightRadius,
    readLightStrength,
} from "./lantern";

//  The ring of lit stones round a claim's lantern, on the line where its
//  light ends: the claim's boundary, readable by day as a ring of stones
//  with warm light lying on the ground at each one's foot, faint in the sun
//  and strong at dusk and night, where it lies on the pool's clean edge.
//  The light is drawn, not lit: a soft pool laid on the ground at each
//  stone's foot, reaching in toward the lantern, and a few embers in the
//  grass beside the stones, the same at every quality level, since the
//  boundary is a cue and the Low level's four light slots would drop most
//  of fifty lights. Two draws for the whole ring. No glow stands upright:
//  crossed glow cards at each foot read as a strip of lights along the
//  ring rather than light on the ground (checkpoint 1's reads). The ring
//  follows the lantern standing at its spot: its level's light sets the
//  ring's reach, its fuel and the night's siege the glow, and with no
//  lantern there, no ring.

/** Metres from the ring's spot a lantern's foot may stand and be the one
 *  the ring marks. */
const footReach = 0.5;

/** Metres between stones round the ring. */
const spacing = 0.95;
/** Metres either side of the track's middle line the ring leaves open, a
 *  gap the track passes through as through a gate. */
const trackGap = 1.6;
/** The light's warm colour and its strength at night, as a share of the
 *  colour. The pools it lays follow the lamp's share, none by day, and
 *  the embers in the grass, a point of fire, keep `emberDayStrength` by
 *  day as a lantern's flame does. */
const glowColor = new Color("#ff9a44");
const nightStrength = 2;
const emberDayStrength = 0.5;
/** Metres across a stone's pool on the ground, and how far its middle
 *  stands in from the stone toward the lantern, so the light lies inside
 *  the ring and ends at it. */
const poolSize = 2.6;
const poolInset = 0.45;
/** Every how many stones an ember lies in the grass at the inner foot,
 *  and metres across one. */
const emberEvery = 5;
const emberSize = 0.32;

/** A soft round spot, white at its middle and none at its rim, as the
 *  additive pool's and glow's shape: `middle` is the hot spot's height in
 *  the image, a share up from its foot. */
function createGlowTexture(middle: number): DataTexture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const u = (column + 0.5) / size - 0.5;
            const v = (row + 0.5) / size - middle;
            //  Taller above the hot spot than below it.
            const reach = v > 0 ? 1 - middle : middle;
            const distance = Math.min(
                1,
                Math.hypot(u / 0.5, v / Math.max(reach, 0.05)),
            );
            const falloff = (1 - distance) ** 2.2;
            const index = (row * size + column) * 4;
            data[index] =
                data[index + 1] =
                data[index + 2] =
                    Math.round(falloff * 255);
            data[index + 3] = 255;
        }
    const texture = new DataTexture(data, size, size, RGBAFormat);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

function createGlowMaterial(middle: number) {
    return new MeshBasicMaterial({
        map: createGlowTexture(middle),
        color: glowColor.clone().multiplyScalar(emberDayStrength),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        //  One pass, where three draws a transparent two-sided material's
        //  back faces and its front in two, a program each: added light
        //  sums alike in either order.
        forceSinglePass: true,
        //  Fog would mix the texture's black rim toward its own colour and
        //  draw each card's whole rectangle; the ring stands within the
        //  stand's clear air.
        fog: false,
    });
}

export interface ClaimRingProps {
    /** Where the claim's lantern stands in the map: the ring marks the
     *  lantern whose foot stands there. */
    at: GroundPosition;
    /** The ground the stones stand on. */
    surface: Pick<HeightfieldSurface, "readHeightAt">;
    /** Metres from a map point to the track's middle line, where the ring
     *  leaves its gap. */
    readTrackDistance?: (x: number, z: number) => number;
}

/** A ring as it stands round one lantern. */
interface PlaceStonesOptions extends Pick<
    ClaimRingProps,
    "surface" | "readTrackDistance"
> {
    /** The lantern's foot in the map, the ring's middle. */
    center: GroundPosition;
    /** Metres to the line where the lantern's light ends. */
    radius: number;
}

/** Where each stone stands round the ring, by its seeded draw. */
function placeStones({
    surface,
    center,
    radius,
    readTrackDistance,
}: PlaceStonesOptions) {
    const count = Math.round((Math.PI * 2 * radius) / spacing);
    const places = Array.from({ length: count }, (_, index) => {
        //  Each a little off its even place, so the ring reads laid by hand.
        const wobble = Math.sin(index * 12.9898) * 0.12;
        const angle = ((index + wobble) / count) * Math.PI * 2;
        const reach = radius + Math.sin(index * 7.31) * 0.08;
        const x = center.x + Math.cos(angle) * reach;
        const z = center.z + Math.sin(angle) * reach;
        const isOpen =
            readTrackDistance !== undefined &&
            readTrackDistance(x, z) < trackGap;
        return { x, z, isOpen };
    });
    const stones: {
        x: number;
        z: number;
        y: number;
        size: number;
        isGate: boolean;
    }[] = [];
    places.forEach(({ x, z, isOpen }, index) => {
        if (isOpen) return;
        //  The stones either side of the track's gap are a size larger, as
        //  a gate's posts, so the track enters the claim between them. They
        //  keep the ring stone's own round shape: stretched 2.1 times tall
        //  they read as upright eggs on the spawn slope.
        const isGate =
            places[(index + 1) % count].isOpen ||
            places[(index + count - 1) % count].isOpen;
        //  A multiple of the ring stone's 0.55 m: one size, a little apart.
        const size = isGate ? 1.4 : 1 + 0.08 * Math.sin(index * 2.3);
        stones.push({ x, z, y: surface.readHeightAt({ x, z }), size, isGate });
    });
    return stones;
}

/** The lantern the ring marks, and where its foot stands in the map, the
 *  ring's middle. */
interface MarkedLantern {
    lantern: Entity;
    x: number;
    z: number;
}

/** The first of `lanterns` whose foot stands within `footReach` of `at`,
 *  with that foot, or null. */
function findLanternAt(
    lanterns: readonly Entity[],
    at: GroundPosition,
): MarkedLantern | null {
    for (const lantern of lanterns) {
        const foot = lantern.get(TransformTrait)?.position;
        if (foot && Math.hypot(foot.x - at.x, foot.z - at.z) <= footReach)
            return { lantern, x: foot.x, z: foot.z };
    }
    return null;
}

/** The ring's stones round the lantern standing at `at`, and their glow,
 *  on the page alone: the stones collide with nothing, so a room needs
 *  none of it. Nothing while no lantern stands there. */
export function ClaimRing(props: ClaimRingProps) {
    return (
        <Views>
            <MarkedRing {...props} />
        </Views>
    );
}

/** The ring round whichever lantern stands at `at` now. */
function MarkedRing({ at, surface, readTrackDistance }: ClaimRingProps) {
    const lanterns = useQuery(LanternTrait, TransformTrait);
    const [marked, setMarked] = useState(() => findLanternAt(lanterns, at));
    //  A lantern's foot moves in place, which no trait subscription hears,
    //  so each frame reads which lantern stands at the spot.
    useFrame(() => {
        const found = findLanternAt(lanterns, at);
        if (
            found?.lantern !== marked?.lantern ||
            found?.x !== marked?.x ||
            found?.z !== marked?.z
        )
            setMarked(found);
    });
    if (!marked) return null;
    return (
        <LanternRing
            key={marked.lantern.id()}
            {...marked}
            surface={surface}
            readTrackDistance={readTrackDistance}
        />
    );
}

interface LanternRingProps
    extends
        MarkedLantern,
        Pick<ClaimRingProps, "surface" | "readTrackDistance"> {}

/** The ring round `lantern`, at its foot and its light at its level. */
function LanternRing({ lantern, ...props }: LanternRingProps) {
    const record = useTrait(lantern, LanternTrait);
    const level = useTrait(record?.group, GroupTrait)?.level;
    if (!record || level === undefined) return null;
    return (
        <RingStones
            {...props}
            lantern={lantern}
            radius={readLightRadius(level)}
        />
    );
}

interface RingStonesProps extends LanternRingProps {
    /** Metres to the line where the lantern's light ends. */
    radius: number;
}

/** The stones round one lantern's light, and their glow. */
function RingStones({
    lantern,
    surface,
    readTrackDistance,
    x,
    z,
    radius,
}: RingStonesProps) {
    const center = useMemo(() => ({ x, z }), [x, z]);
    const stones = useMemo(
        () => placeStones({ surface, center, radius, readTrackDistance }),
        [surface, center, radius, readTrackDistance],
    );
    const placements = useMemo<InstancePlacement[]>(
        () =>
            stones.map(({ x, y, z, size, isGate }, index) => ({
                //  Bedded a few centimetres into the ground.
                position: [x, y - 0.06 * size, z],
                yawRadians: index * 2.17,
                scale: [size, size * (isGate ? 1 : 0.9), size],
            })),
        [stones],
    );
    return (
        <>
            {/*  The claim's boundary, a cue at every quality level though
                 no stone stands crouch height. */}
            <InstancedModel
                model="ring-stone"
                collider={false}
                instances={placements}
                cue
            />
            <RingGlow
                lantern={lantern}
                stones={stones}
                surface={surface}
                center={center}
            />
        </>
    );
}

const at = new Vector3();
const normal = new Vector3();
const scale = new Vector3();
const flat = new Quaternion();
const facing = new Quaternion();
const matrix = new Matrix4();
const up = new Vector3(0, 1, 0);

/** The pools on the ground at the stones' feet and the embers beside
 *  them, one instanced draw each, their strength following the hour and
 *  the lantern's fuel: dimmed while it runs low, out while it is dark. */
function RingGlow({
    lantern,
    stones,
    surface,
    center,
}: {
    lantern: Entity;
    stones: ReturnType<typeof placeStones>;
    surface: Pick<HeightfieldSurface, "readHeightAt">;
    center: GroundPosition;
}) {
    const world = useWorld();
    const sieges = useFrameSieges();
    const { pools, embers, written } = useMemo(() => {
        const plane = new PlaneGeometry(1, 1);
        const pools = new InstancedMesh(
            plane,
            createGlowMaterial(0.5),
            stones.length,
        );
        const emberStones = stones.filter(
            (stone, index) => !stone.isGate && index % emberEvery === 2,
        );
        //  Two small upright cards crossed at each ember, so it reads as a
        //  point of light from every side the camera walks.
        const embers = new InstancedMesh(
            plane,
            createGlowMaterial(0.3),
            emberStones.length * 2,
        );
        stones.forEach(({ x, z, size }, index) => {
            //  In toward the lantern, so the pool lies inside the ring and
            //  its light ends at the stones.
            const inward = Math.hypot(center.x - x, center.z - z);
            const poolX = x + ((center.x - x) / inward) * poolInset;
            const poolZ = z + ((center.z - z) / inward) * poolInset;
            const y = surface.readHeightAt({ x: poolX, z: poolZ });
            //  The pool tilted to the slope under it, a few centimetres up
            //  among the grass's feet.
            const step = 0.5;
            normal
                .set(
                    surface.readHeightAt({ x: poolX - step, z: poolZ }) -
                        surface.readHeightAt({ x: poolX + step, z: poolZ }),
                    2 * step,
                    surface.readHeightAt({ x: poolX, z: poolZ - step }) -
                        surface.readHeightAt({ x: poolX, z: poolZ + step }),
                )
                .normalize();
            flat.setFromUnitVectors(new Vector3(0, 0, 1), normal);
            at.set(poolX, y + 0.05, poolZ);
            scale.setScalar(poolSize * (0.6 + 0.4 * size));
            pools.setMatrixAt(index, matrix.compose(at, flat, scale));
        });
        emberStones.forEach(({ x, y, z }, index) => {
            const inward = Math.hypot(center.x - x, center.z - z);
            at.set(
                x + ((center.x - x) / inward) * 0.35,
                y + emberSize * 0.12,
                z + ((center.z - z) / inward) * 0.35,
            );
            scale.set(emberSize, emberSize * 0.7, 1);
            for (const card of [0, 1]) {
                facing.setFromAxisAngle(up, index * 0.7 + (card * Math.PI) / 2);
                embers.setMatrixAt(
                    index * 2 + card,
                    matrix.compose(at, facing, scale),
                );
            }
        });
        pools.name = "ringPools";
        embers.name = "ringEmbers";
        for (const mesh of [pools, embers]) {
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            //  After the opaque world and the grass, before the glass.
            mesh.renderOrder = 1;
        }
        //  The strengths last written to these meshes, so a rebuild's new
        //  meshes start unwritten.
        return { pools, embers, written: { pool: -1, ember: -1 } };
    }, [stones, surface, center]);
    useEffect(
        () => () => {
            for (const mesh of [pools, embers]) {
                mesh.material.map?.dispose();
                mesh.material.dispose();
            }
            pools.geometry.dispose();
        },
        [pools, embers],
    );
    useFrame(() => {
        //  Out while the lantern gives no light, its fuel spent.
        const light = readLanternLight(world, lantern);
        const fuel = light?.isLit ? readLightStrength(light) : 0;
        const night = sieges.readLampShareAt(center.x, center.z);
        const pool = fuel * nightStrength * night;
        const ember =
            fuel *
            (emberDayStrength + (nightStrength - emberDayStrength) * night);
        if (pool !== written.pool) {
            written.pool = pool;
            pools.visible = pool > 0;
            pools.material.color.copy(glowColor).multiplyScalar(pool);
        }
        if (ember !== written.ember) {
            written.ember = ember;
            embers.visible = ember > 0;
            //  The embers a point of fire, brighter than the light they lay.
            embers.material.color.copy(glowColor).multiplyScalar(ember * 2.5);
        }
    });
    return (
        <>
            <primitive object={pools} />
            <primitive object={embers} />
        </>
    );
}
