import { useFrame } from "@react-three/fiber";
import dustPuff from "@spawnite/assets/particles/dust-puff.json";
import {
    findBlockAt,
    findBlockMap,
    findGroundHeight,
    useLookWeather,
    useParticles,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { useRef } from "react";
import { Matrix4, Quaternion, Vector3, type InstancedMesh } from "three";
import {
    readCharacterPlaces,
    readFootsteps,
    startStride,
    takeStride,
    type StrideFrom,
} from "./strides";

//  Dry dirt kicks up under a step and grass does not, so the path alone
//  puffs. A full can drips where it is carried, and a drop dries in a
//  minute, shrinking in from its edge as the plot's wet soil lightens.
/** The materials whose steps raise dust while the ground stays dry,
 *  and a drop's look:
 *  the most kept, its metres across as it lands, its seconds to dry, and
 *  its darkness. */
export const groundMarks = {
    dustMaterials: ["dirt"] as readonly string[],
    //  Past this share of wet or snow-covered ground, a step raises none.
    dustDryMost: 0.25,
    mostDrops: 48,
    dropDiameter: 0.42,
    drySeconds: 60,
    dropColour: "#2f2219",
    dropOpacity: 0.55,
};

/** A drop on the ground: where, and the page's seconds it fell. */
interface Drop {
    x: number;
    y: number;
    z: number;
    seconds: number;
}

/** Whether a stride at (x, z) lands on a drop not yet dry at `now`. */
function isOnWet(drops: readonly Drop[], x: number, z: number, now: number) {
    const reach = groundMarks.dropDiameter / 2;
    return drops.some(
        (drop) =>
            now - drop.seconds < groundMarks.drySeconds &&
            Math.hypot(drop.x - x, drop.z - z) < reach,
    );
}

/** What `GroundMarks` takes. */
export interface GroundMarksProps {
    /** The block map the characters walk, as its `Landscape` names it,
     *  whose block under a stride says whether it raises dust. */
    map: string;
    /** Whether `character` carries water now, such as a full can, whose
     *  strides drip; left out, none does. */
    isCarryingWater?: (character: Entity) => boolean;
}

//  Written in place as the drops are laid.
//  A path's blocks stand a little proud of the ground height, so a
//  drop rides clear of their tops.
const dropLift = 0.04;
const dropPlace = new Vector3();
const stridePlace = new Vector3();
const dropScale = new Vector3();
const dropMatrix = new Matrix4();
const flat = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0, 0),
    -Math.PI / 2,
);

/** The ground's marks under every character: a puff of dust off each
 *  stride on a dry dirt path, and a dark drop off each stride of one that
 *  carries water, which dries in a minute. Mount it once in a scene's
 *  `Views`. */
export function GroundMarks({ map, isCarryingWater }: GroundMarksProps) {
    const world = useWorld();
    const particles = useParticles();
    const weather = useLookWeather();
    const stridesRef = useRef(new Map<Entity, StrideFrom>());
    const dropsRef = useRef<Drop[]>([]);
    const clockRef = useRef(0);
    const meshRef = useRef<InstancedMesh>(null);
    useFrame((_state, deltaSeconds) => {
        clockRef.current += deltaSeconds;
        const now = clockRef.current;
        const strides = stridesRef.current;
        const drops = dropsRef.current;
        const blockMap = findBlockMap(world, map);
        readCharacterPlaces(world, (character, x, y, z) => {
            const from = strides.get(character);
            if (!from) {
                strides.set(
                    character,
                    startStride({
                        x,
                        z,
                        footsteps: readFootsteps(character),
                    }),
                );
                return;
            }
            const stride = takeStride({
                from,
                x,
                z,
                footsteps: readFootsteps(character),
            });
            if (!stride) return;
            const ground =
                findGroundHeight(world, { x: stride.x, z: stride.z }) ?? y;
            if (isCarryingWater?.(character)) {
                drops.push({
                    x: stride.x,
                    y: ground,
                    z: stride.z,
                    seconds: now,
                });
                if (drops.length > groundMarks.mostDrops) drops.shift();
                return;
            }
            //  A block map's cell names its block, such as "dirt"; the
            //  engine's findGroundMaterial reads a heightfield's alone.
            const block =
                blockMap &&
                findBlockAt(
                    blockMap,
                    stridePlace.set(stride.x, ground, stride.z),
                )?.block;
            if (
                !block ||
                !groundMarks.dustMaterials.includes(block) ||
                weather.wetness > groundMarks.dustDryMost ||
                weather.snowCover > groundMarks.dustDryMost ||
                isOnWet(drops, stride.x, stride.z, now)
            )
                return;
            particles.spawn(dustPuff, {
                at: { x: stride.x, y: ground + 0.05, z: stride.z },
            });
        });
        //  A character gone takes its stride with it.
        for (const character of strides.keys())
            if (!character.isAlive()) strides.delete(character);
        const mesh = meshRef.current;
        if (!mesh) return;
        while (drops[0] && now - drops[0].seconds >= groundMarks.drySeconds)
            drops.shift();
        drops.forEach((drop, index) => {
            const wetness = 1 - (now - drop.seconds) / groundMarks.drySeconds;
            dropScale.set(
                groundMarks.dropDiameter * wetness,
                groundMarks.dropDiameter * wetness,
                1,
            );
            dropPlace.set(drop.x, drop.y + dropLift, drop.z);
            mesh.setMatrixAt(
                index,
                dropMatrix.compose(dropPlace, flat, dropScale),
            );
        });
        mesh.count = drops.length;
        mesh.instanceMatrix.needsUpdate = true;
    });
    return (
        <instancedMesh
            ref={meshRef}
            args={[undefined, undefined, groundMarks.mostDrops]}
            frustumCulled={false}
            receiveShadow
        >
            <circleGeometry args={[0.5, 10]} />
            <meshLambertMaterial
                color={groundMarks.dropColour}
                transparent
                opacity={groundMarks.dropOpacity}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-2}
            />
        </instancedMesh>
    );
}
