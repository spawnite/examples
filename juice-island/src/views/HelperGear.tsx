import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import {
    Matrix4,
    Object3D,
    Quaternion,
    Vector3,
    type InstancedMesh,
} from "three";
import {
    readTrait,
    RefTrait,
    useQuery,
    useWorldRead,
    type Entity,
} from "@spawnite/engine";
import { readHelpersView } from "./viewReads";
import {
    HelperJob,
    HelperTraining,
    HelperTrait,
    pickerPlots,
    readTraining,
    type Helpers,
} from "../workers/helpers";
import { presses } from "../land/layout";
import { Gear, gearBones, gearGeometries } from "./gear";
import { woodworkMaterial } from "./woodwork";

//  Each trained hire's equipment, one instanced batch a piece, so the
//  whole crew's gear costs a draw a kind: each copy rides its bone,
//  turned as the body faces, so it follows a walk's sway and a lift.

/** The piece `job`'s `training` shows, or none. */
export function readGear(job: HelperJob, training: HelperTraining) {
    if (training === HelperTraining.Speed) return Gear.Headband;
    if (training === HelperTraining.BatchPrep) return Gear.Cap;
    if (training !== HelperTraining.Capacity) return null;
    return job === HelperJob.Picker ? Gear.BackBasket : Gear.PackFrame;
}

/** The most hires a piece is worn by at once: every hire the island
 *  takes, a picker a plot and a presser and a bottler a press, since quick
 *  feet's headband goes on both carrier jobs. */
const mostWearers = pickerPlots.length + presses.length * 2;

const scratchMatrix = new Matrix4();
const scratchPosition = new Vector3();
const scratchQuaternion = new Quaternion();
const scratchScale = new Vector3();
const bonePosition = new Vector3();

/** Writes the copy of the piece on `bone` into `mesh` at `index`: at the
 *  bone, turned as `body` faces. */
function placeOnBone(
    mesh: InstancedMesh,
    index: number,
    body: Object3D,
    bone: Object3D,
) {
    body.updateWorldMatrix(true, false);
    bone.updateWorldMatrix(true, false);
    body.matrixWorld.decompose(
        scratchPosition,
        scratchQuaternion,
        scratchScale,
    );
    bonePosition.setFromMatrixPosition(bone.matrixWorld);
    scratchMatrix.compose(bonePosition, scratchQuaternion, scratchScale);
    mesh.setMatrixAt(index, scratchMatrix);
}

interface GearBatchProps {
    gear: Gear;
    hires: readonly Entity[];
    helpers: Helpers | undefined;
}

function GearBatch({ gear, hires, helpers }: GearBatchProps) {
    const meshRef = useRef<InstancedMesh>(null);
    useFrame(() => {
        const mesh = meshRef.current;
        if (!mesh) return;
        let count = 0;
        for (const hire of hires) {
            const job = readTrait(hire, HelperTrait)?.job;
            if (!job || readGear(job, readTraining(helpers, job)) !== gear)
                continue;
            const body = readTrait(hire, RefTrait)?.object;
            const bone = body?.getObjectByName(gearBones[gear]);
            if (!body || !bone || count === mostWearers) continue;
            placeOnBone(mesh, count++, body, bone);
        }
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
    });
    return (
        <instancedMesh
            ref={meshRef}
            args={[gearGeometries[gear], woodworkMaterial, mostWearers]}
            castShadow
            frustumCulled={false}
        />
    );
}

export function HelperGear() {
    const hires = useQuery(HelperTrait);
    const helpers = useWorldRead(readHelpersView);
    return Object.values(Gear).map((gear) => (
        <GearBatch key={gear} gear={gear} hires={hires} helpers={helpers} />
    ));
}
