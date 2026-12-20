import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import { Vector3 } from "three";
import {
    definePrefab,
    registerLocalLight,
    useWorld,
    type EntityViewProps,
} from "@spawnite/engine";
import {
    ashenModelName,
    ashenPrefabName,
    runnerModelName,
    runnerPrefabName,
    throwerModelName,
    throwerPrefabName,
} from "../weapons/ashenNames";
//  The models' registrations, which a spawn of each prefab wears.
import "../models";
import { runner } from "../night/table";
import { drawnShades, shadeAnchors, useAnchor } from "./anchors";
import { readRunnerCandela } from "./runnerSwell";

/** The anchor the herd reads a creature it draws from its records from,
 *  placed and turned by the engine. */
function AshenAnchorView({ entity }: EntityViewProps) {
    return <group ref={useAnchor(shadeAnchors, entity)} />;
}

/** The common Ashen: it wears its model, which the engine poses a shot's
 *  moment from, and its herd draws it, so its view is the herd's anchor
 *  and no model view draws it. */
export const ashenPrefab = definePrefab(ashenPrefabName, {
    model: ashenModelName,
    view: AshenAnchorView,
});

/** The thrower, as the common is. */
export const throwerPrefab = definePrefab(throwerPrefabName, {
    model: throwerModelName,
    view: AshenAnchorView,
});

/** The fire lights the approach and flares through the fuse. The
 *  split, rim and trail carry the cue even where the light pool is full. */
function RunnerAnchorView({ entity }: EntityViewProps) {
    const world = useWorld();
    const light = useMemo(
        () => ({
            position: new Vector3(),
            color: "#9aff43",
            distance: 4.5,
            intensity: 0,
            priority: 1,
        }),
        [],
    );
    useLayoutEffect(() => registerLocalLight(world, light), [world, light]);
    useFrame(() => {
        const drawn = drawnShades.get(entity);
        if (!drawn || drawn.dying >= 0) {
            light.intensity = 0;
            return;
        }
        light.position.copy(drawn.feet);
        light.position.y += 1;
        light.intensity = readRunnerCandela(drawn.swell, runner.fuseSeconds);
    });
    return <group ref={useAnchor(shadeAnchors, entity)} />;
}

/** The runner's anchor follows its sprint and its plant at the post. */
export const runnerPrefab = definePrefab(runnerPrefabName, {
    model: runnerModelName,
    view: RunnerAnchorView,
});
