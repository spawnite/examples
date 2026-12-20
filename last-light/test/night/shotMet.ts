//  What a shot's crosshair met, named for the first session's miss line,
//  for test/night/firstSession.page.ts.
import {
    DisplayNameTrait,
    findEntityByDumpKey,
    GroundTrait,
    ModelTrait,
    ScenePathTrait,
    type Entity,
    type World,
} from "@spawnite/engine";
import { listDumpedTraits } from "@spawnite/engine/devtools";
import { nameCreature } from "./creatureLabel.ts";

/** The entity keyed `key`, its key followed by what it is: a creature by
 *  its siege role or its kind, the keeper, the ground, a drawn thing by its name, its model
 *  or its scene path, or else the traits it holds, so a print says what
 *  took the shot's line. A tree's copy or an edge wall can share the
 *  ground's key, so the point met, printed beside the name, tells them
 *  apart. */
export function nameMet(world: World, key: string, keeper: Entity | undefined) {
    const met = findEntityByDumpKey(world, key);
    if (!met) return `${key}, gone`;
    const creature = nameCreature(met);
    if (creature !== undefined) return `${key}, a ${creature}`;
    if (met === keeper) return `${key}, the keeper`;
    if (met.has(GroundTrait)) return `${key}, the ground`;
    const name =
        met.get(DisplayNameTrait)?.name ||
        met.get(ModelTrait)?.name ||
        met.get(ScenePathTrait)?.path;
    if (name) return `${key}, ${name}`;
    const held = listDumpedTraits()
        .filter(([, trait]) => met.has(trait))
        .map(([traitName]) => traitName);
    return `${key}, unnamed, holding ${held.join(", ") || "no dumped trait"}`;
}
