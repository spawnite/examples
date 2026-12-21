import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
    Color,
    InstancedBufferAttribute,
    InstancedMesh,
    Matrix4,
    PlaneGeometry,
    Quaternion,
    Vector3,
} from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import { useAppliedArena } from "./useAppliedArena";
import { FestivalRig } from "../venue/FestivalRig";
import { useSceneWhere } from "../venue/useSceneWhere";
import { SceneWhere } from "../venue/sceneDetail";
import { measureEndStands } from "./standLayout";
import { type Seat, buildEndStands } from "./standGeometry";
import { hash } from "./standBatch";
import {
    standBounce,
    fittingBounce,
    createStandMaterial,
    createCrowdMaterial,
} from "./standMaterials";

//  The two end stands, one behind each end wall, built from the same
//  parts at the same sizes so both ends have the same sightlines past the far
//  wall: a timber walkway, then three neutral seating blocks, dark stained
//  concrete tiers and timber seats, split by two aisles above a timber arcade a
//  little wider than the flat end face. The middle block rises highest
//  and the outer two step down, with small groups under cloth sails.
//  The deck and tier strips light up at home and stay dim in play.
//  Stepped cheeks close the tiers above the open ends of the deck. The colour on the sails stays
//  low so the board remains the brightest line at the far end. The cage's uprights stand in a
//  draw of their own: a slim steel post outside each end of every corner
//  wall, ending in a low clamp on the board's rail.

const card = new PlaneGeometry(0.6, 0.78);
card.translate(0, 0.39, 0);

/** The two end stands, drawn from the arena's record. */
export function EndStands() {
    const numbers = useAppliedArena();
    if (!numbers) return null;
    return <Stands numbers={numbers} />;
}

function Stands({ numbers }: { numbers: ArenaNumbers }) {
    const built = useMemo(() => buildEndStands(numbers), [numbers]);
    const lobby = useSceneWhere() === SceneWhere.Lobby;
    const stand = useMemo(() => measureEndStands(numbers), [numbers]);
    const standMaterial = useMemo(
        () => createStandMaterial(standBounce, stand),
        [stand],
    );
    const fittingMaterial = useMemo(
        () => createStandMaterial(fittingBounce),
        [],
    );
    const crowd = useMemo(
        () => createCrowdMaterial(stand.middle.half),
        [stand.middle.half],
    );
    useEffect(
        () => () => {
            built.geometry.dispose();
            built.fittings.dispose();
        },
        [built],
    );
    useEffect(() => () => fittingMaterial.dispose(), [fittingMaterial]);
    useEffect(() => () => crowd.dispose(), [crowd]);
    useEffect(() => () => standMaterial.dispose(), [standMaterial]);
    return (
        <group>
            <mesh
                geometry={built.geometry}
                material={standMaterial}
                receiveShadow
            />
            <mesh geometry={built.fittings} material={fittingMaterial} />
            <Crowd seats={built.seats} material={crowd} />
            <FestivalRig stand={stand} lobby={lobby} />
        </group>
    );
}

function Crowd({
    seats,
    material,
}: {
    seats: readonly Seat[];
    material: MeshBasicNodeMaterial;
}) {
    const geometry = useMemo(() => {
        const geometry = card.clone();
        const shirt = new Float32Array(seats.length * 3);
        const skin = new Float32Array(seats.length * 3);
        const rank = new Float32Array(seats.length);
        const c = new Color();
        seats.forEach((seat, index) => {
            const fill =
                (1.32 - 0.68 * seat.depth) * (0.67 + 0.57 * hash(index, 6));
            // Keep a group's shirt colour recognisable through small
            // variations in dye and fading from the sun.
            c.set(seat.shirt)
                .offsetHSL(
                    (hash(index, 31) - 0.5) * 0.064,
                    (hash(index, 32) - 0.5) * 0.16,
                    (hash(index, 33) - 0.5) * 0.16,
                )
                .multiplyScalar(fill)
                .toArray(shirt, index * 3);
            c.set(seat.skin)
                .multiplyScalar(fill)
                .toArray(skin, index * 3);
            // Keep an empty stand at zero density.
            rank[index] = seat.rank;
        });
        geometry.setAttribute(
            "crowdShirt",
            new InstancedBufferAttribute(shirt, 3),
        );
        geometry.setAttribute(
            "crowdSkin",
            new InstancedBufferAttribute(skin, 3),
        );
        geometry.setAttribute(
            "crowdRank",
            new InstancedBufferAttribute(rank, 1),
        );
        return geometry;
    }, [seats]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const meshRef = useRef<InstancedMesh>(null);
    useLayoutEffect(() => {
        const instances = meshRef.current;
        if (!instances) return;
        const matrix = new Matrix4();
        const turn = new Quaternion();
        const up = new Vector3(0, 1, 0);
        const one = new Vector3(1, 1, 1);
        const at = new Vector3();
        seats.forEach((seat, index) => {
            //  A card faces +z; a seat behind +x faces -x.
            turn.setFromAxisAngle(up, (-seat.facing * Math.PI) / 2);
            at.copy(seat.at);
            // Keep the pivot on the 40 cm bench. Friends lean forward or
            // sit back together without the whole row lining up.
            at.x += (hash(index, 17) - 0.5) * 0.26;
            at.z += (hash(index, 7) - 0.5) * 0.26;
            one.set(
                0.9 + 0.31 * hash(index, 11),
                1.04 + 0.61 * hash(index, 19),
                1,
            );
            instances.setMatrixAt(index, matrix.compose(at, turn, one));
        });
        instances.instanceMatrix.needsUpdate = true;
        instances.computeBoundingSphere();
    }, [seats]);
    return (
        <instancedMesh
            key={seats.length}
            ref={meshRef}
            args={[geometry, material, seats.length]}
            frustumCulled={false}
        />
    );
}
