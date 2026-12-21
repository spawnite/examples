import { Suspense, useEffect, useRef, useState } from "react";
import { InstancedMesh, Mesh, type Object3D } from "three";
import {
    GroundMark,
    GroundMarkView,
    ModelView,
    readModel,
    readModelMaterial,
    readWornMaterials,
    useLoading,
    useModel,
    walkToSettings,
    WarmCopies,
} from "@spawnite/engine";
import type { ModelName } from "@spawnite/engine/core";
import { bottleCrate } from "../juice/cargo";
import { PlotCrop } from "../land/layout";
import { lobbySailboat } from "../lobby/LobbySailboat";
import { bareSwayingTree, cropTrees } from "./orchardTrees";

//  What the island first draws in play, held hidden so each one's colour
//  and sun shadow programs build before it shows, and the frame that first
//  shows it builds none. Each copy draws as the real one draws: its model,
//  its material and its skin. The copies mount at the first playable
//  frame, where a WarmCopies builds off the frame, rather than under the
//  loading screen, which they held 0.4 to 2.7 s longer on a desktop. A
//  copy stands here only for a first sight a profile caught building with
//  the frame waiting.

export function WarmFirstDraws() {
    const isReady = useLoading((state) => state.ready);
    //  Held once the first lift is past: a later cover, such as the sail
    //  to the island, keeps the programs the copies hold.
    const [isPlaying, setPlaying] = useState(isReady);
    useEffect(() => {
        if (isReady) setPlaying(true);
    }, [isReady]);
    if (!isPlaying) return null;
    return (
        <>
            <WarmWalkMarker />
            <WarmAtFirstPlay />
        </>
    );
}

/** The pulse that CharacterSpawn draws at the first walk after planting.
 *  It stays on the ground, so it needs no character fade variants.
 *  ponytail: a public destination marker preset would let this copy
 *  share the engine's light settings. */
function WarmWalkMarker() {
    const placedAt = useRef(0);
    return (
        <WarmCopies characterFade={false}>
            <GroundMarkView
                ref={null}
                shape={GroundMark.Pulse}
                placedAt={placedAt}
                light={{
                    radius: walkToSettings.arrivalRadius,
                    height: 1.6,
                    opacity: 0.6,
                    radialSegments: 12,
                    color: 0x9fe8ff,
                }}
            />
        </WarmCopies>
    );
}

/** What a new island shows in its first minutes. */
function WarmAtFirstPlay() {
    return (
        <WarmCopies>
            {/*  Its own boundary, so the island draws while these load. */}
            <Suspense fallback={null}>
                {/*  The sapling a planting pops up, drawn on its own rather
                     than in its orchard's batch. */}
                <ModelView
                    name={cropTrees[PlotCrop.Lime]}
                    material={bareSwayingTree}
                />
                {/*  The lobby's sailboat, which sails into the sun's shadow
                     reach after the load. */}
                <ModelView {...lobbySailboat} />
                <CarriedBatch model={bottleCrate.settings.model} />
            </Suspense>
        </WarmCopies>
    );
}

/** One copy of a carried model as the carrying plugin's batch draws it:
 *  an `InstancedMesh` a mesh, in the materials the model wears, casting
 *  and taking shadows.
 *  ponytail: a copy of the plugin's batch, which no export warms and no
 *  test holds to the plugin's own; the carrying plugin warming its
 *  registered containers would retire it. */
function CarriedBatch({ model }: { model: ModelName }) {
    const { scene } = useModel(readModel(model));
    const [batches, setBatches] = useState<InstancedMesh[]>([]);
    useEffect(() => {
        const made = layCarriedBatches(model, scene);
        setBatches(made);
        return () => made.forEach((batch) => batch.dispose());
    }, [model, scene]);
    return batches.map((batch) => (
        <primitive key={batch.uuid} object={batch} />
    ));
}

/** A batch of one copy for each mesh of `model`'s `scene`. */
export function layCarriedBatches(model: ModelName, scene: Object3D) {
    const wear = readModelMaterial(model);
    const batches: InstancedMesh[] = [];
    scene.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        const batch = new InstancedMesh(
            node.geometry,
            readWornMaterials(wear, node.material),
            1,
        );
        batch.name = `carried:${model}`;
        batch.castShadow = true;
        batch.receiveShadow = true;
        batch.frustumCulled = false;
        batches.push(batch);
    });
    return batches;
}
