import {
    type ReactElement,
    type ReactNode,
    Suspense,
    useEffect,
    useState,
} from "react";
import { InstancedMesh, Mesh, type Object3D } from "three";
import {
    type InstancePlacement,
    ModelView,
    readModel,
    readModelMaterial,
    readWornMaterials,
    useLoading,
    useModel,
    WarmCopies,
} from "@spawnite/engine";
import type { ModelName } from "@spawnite/engine/core";
import { bottleCrate } from "../juice/cargo";
import { PlotCrop } from "../land/layout";
import { IslandFeature, isFeatureOpenAt } from "../land/levels";
import { lobbySailboat } from "../lobby/LobbySailboat";
import { pressFrameModels } from "./IslandStructures";
import { bareSwayingTree, cropTrees } from "./orchardTrees";
import { ridingDeckhand } from "./SailingBoat";
import { ScatterBatch } from "./scatter";

//  What the island first draws in play, held hidden so each one's colour
//  and sun shadow programs build before it shows, and the frame that first
//  shows it builds none. Each copy draws as the real one draws: its model,
//  its material and its skin. The copies mount at the first playable
//  frame, where a WarmCopies builds off the frame, rather than under the
//  loading screen, which they held 0.4 to 2.7 s longer on a desktop. A
//  copy stands here only for a first sight a profile caught building with
//  the frame waiting.

/** One copy, where the copies stand hidden. */
const atOrigin: InstancePlacement[] = [{ position: [0, 0, 0] }];

/** How long after the first playable frame the next level's copies
 *  start to mount, and the wait between two of them. Mounted at once, the
 *  press's frame queued ahead of the lobby's boat and a palm, which built
 *  in the frame in 3 of 4 desktop profiles, and in none of 3 with the
 *  delay. Mounted together, the copies held one frame of 120 to 201 ms
 *  for the models' setup and uploads. One model a step, the first holds
 *  77 to 99 ms and the rest at most 44 ms.
 *  ponytail: the engine gives in-play warm copies no order and no signal
 *  that a group has built, so a wall-clock wait stands in, tuned on a
 *  desktop; an engine order between groups would retire it. */
const nextLevelDelayMs = 10_000;
const nextLevelStepMs = 500;

interface WarmFirstDrawsProps {
    /** The island's level, which mounts what the next level shows. */
    level: number;
}

export function WarmFirstDraws({ level }: WarmFirstDrawsProps) {
    const isReady = useLoading((state) => state.ready);
    //  Held once the first lift is past: a later cover, such as the sail
    //  to the island, keeps the programs the copies hold.
    const [isPlaying, setPlaying] = useState(isReady);
    useEffect(() => {
        if (isReady) setPlaying(true);
    }, [isReady]);
    const [isAhead, setAhead] = useState(false);
    useEffect(() => {
        if (!isPlaying) return;
        const timer = setTimeout(() => setAhead(true), nextLevelDelayMs);
        return () => clearTimeout(timer);
    }, [isPlaying]);
    if (!isPlaying) return null;
    return (
        <>
            <WarmAtFirstPlay />
            {isAhead && <WarmNextLevel level={level} />}
        </>
    );
}

/** What the next level shows first, one model a step. */
function WarmNextLevel({ level }: WarmFirstDrawsProps) {
    const steps: ReactElement[] = [];
    if (isFeatureOpenAt(level + 1, IslandFeature.Dock))
        //  The skinned body that rides the first boat in.
        steps.push(
            <WarmStep key="deckhand">
                <ModelView {...ridingDeckhand} />
            </WarmStep>,
        );
    if (isFeatureOpenAt(level + 1, IslandFeature.Juicery))
        //  The first press's frame, which rises with its hut.
        for (const model of pressFrameModels)
            steps.push(
                <WarmStep key={model}>
                    <ScatterBatch model={model} placements={atOrigin} />
                </WarmStep>,
            );
    //  By key, so a step a level change adds joins the end of the queue
    //  and a step already mounted stays mounted.
    const keys = steps.map((step) => String(step.key));
    const [mounted, setMounted] = useState(() => keys.slice(0, 1));
    const next = keys.find((key) => !mounted.includes(key));
    useEffect(() => {
        if (next === undefined) return;
        const timer = setTimeout(
            () => setMounted((shown) => [...shown, next]),
            nextLevelStepMs,
        );
        return () => clearTimeout(timer);
    }, [next]);
    return steps.filter((step) => mounted.includes(String(step.key)));
}

/** One step's copy, its own boundary so its load holds no other step. */
function WarmStep({ children }: { children: ReactNode }) {
    return (
        <WarmCopies>
            <Suspense fallback={null}>{children}</Suspense>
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
