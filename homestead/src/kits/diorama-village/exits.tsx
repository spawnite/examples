import { Entity, type Position } from "@spawnite/engine";
import { DoorTrait } from "./doors";
import { exitPrefix } from "./schedule";

//  Stardew Valley's NPCs walk between locations through a map's warps,
//  and RPG Maker's tutorials call the edge tile an exit. Here an exit is
//  where a villager whose day spans scenes leaves one map for another:
//  the door's crossing, its far side another scene rather than a house.
//  Named for the map's way out rather than Stardew's warp, which reads as
//  a teleport, as a portal does. It moves villagers alone: a player's
//  character travels by the game's own road.

/** What `defineExits` takes for each end of a pair: the scene it stands
 *  on, its step, and the way it faces into the map. */
export interface ExitEndOptions {
    scene: string;
    /** The point on the ground where a villager leaves play and comes
     *  back, on the navmesh and out of the camera's reach, such as past a
     *  bend or at the map's edge. */
    step: Position;
    /** The way a villager coming in faces, into the map, as a door faces
     *  out of its house. */
    facingRadians: number;
}

/** One end of a pair of exits: on `from`, leading to `to`. */
export interface Exit {
    readonly name: string;
    /** The pair's name in `defineExits`. */
    readonly pair: string;
    readonly from: string;
    readonly to: string;
    readonly step: Position;
    readonly facingRadians: number;
}

/** A pair of exits by the scene each end stands on. */
export type ExitPair<Ends extends readonly [ExitEndOptions, ExitEndOptions]> = {
    readonly [Scene in Ends[number]["scene"]]: Exit;
};

//  Every pair by its name, every exit by the two scenes it joins and by
//  its own name, so the kit finds the way from one scene to another and
//  the exit a villager is behind. A second definition under a pair's
//  name, as a hot reload makes, takes the name over.
const pairs = new Map<string, readonly [Exit, Exit]>();
const exitsByScenes = new Map<string, Exit>();
const exitsByName = new Map<string, Exit>();

const readScenesKey = (from: string, to: string) => JSON.stringify([from, to]);

/** Each pair of exits a typed handle by its scenes, both ends declared at
 *  once so the way back always exists:
 *  `defineExits({ road: [{ scene: "farm", ... }, { scene: "village", ... }] })`,
 *  then `<Exit exit={exits.road.farm} />` on the farm's scene. Throws,
 *  naming the pair, where both ends stand on one scene or another pair
 *  already joins the two scenes. */
export function defineExits<
    const Spec extends Record<
        string,
        readonly [ExitEndOptions, ExitEndOptions]
    >,
>(spec: Spec): { readonly [Key in keyof Spec & string]: ExitPair<Spec[Key]> } {
    return Object.fromEntries(
        Object.entries(spec).map(([name, ends]) => [
            name,
            Object.fromEntries(
                registerPair(name, ends).map((exit) => [exit.from, exit]),
            ),
        ]),
    ) as { readonly [Key in keyof Spec & string]: ExitPair<Spec[Key]> };
    //  `Object.fromEntries` types its keys as strings; each pair above is
    //  built from its own key and each end under its own scene.
}

function registerPair(
    name: string,
    [one, other]: readonly [ExitEndOptions, ExitEndOptions],
) {
    if (one.scene === other.scene)
        throw new Error(
            `defineExits: the pair "${name}" stands both ends on the scene "${one.scene}": give each end the scene it stands on, one end on each of the two scenes it joins.`,
        );
    const taken = exitsByScenes.get(readScenesKey(one.scene, other.scene));
    if (taken && taken.pair !== name)
        throw new Error(
            `defineExits: the pair "${name}" joins the scenes "${one.scene}" and "${other.scene}", which the pair "${taken.pair}" already joins: keep one pair between two scenes.`,
        );
    //  Its old route, as a hot reload that moves an end leaves it.
    for (const exit of pairs.get(name) ?? []) {
        exitsByScenes.delete(readScenesKey(exit.from, exit.to));
        exitsByName.delete(exit.name);
    }
    const ends = [toExit(name, one, other), toExit(name, other, one)] as const;
    pairs.set(name, ends);
    for (const exit of ends) {
        exitsByScenes.set(readScenesKey(exit.from, exit.to), exit);
        exitsByName.set(exit.name, exit);
    }
    return ends;
}

//  Each end's name, as `DoorTrait` and a villager's `insideDoor` hold
//  it: the prefix, which `defineDoors` refuses on a key, keeps it apart
//  from every house's door, and the pair's name and the scene's are
//  written as a JSON list, so no two ends share a name.

function toExit(pair: string, end: ExitEndOptions, far: ExitEndOptions): Exit {
    return {
        name: `${exitPrefix}${JSON.stringify([pair, end.scene])}`,
        pair,
        from: end.scene,
        to: far.scene,
        step: end.step,
        facingRadians: end.facingRadians,
    };
}

/** The exit on `from` that leads to `to`, or undefined where no pair
 *  joins the two scenes. */
export const findExit = (from: string, to: string) =>
    exitsByScenes.get(readScenesKey(from, to));

/** The exit named `name`, as a villager's `insideDoor` holds it, or
 *  undefined. */
export const findExitByName = (name: string) => exitsByName.get(name);

/** What `Exit` takes: the end of a pair this scene holds. */
export interface ExitProps {
    exit: Exit;
}

/** The end of a pair of exits on this scene: an entity at its step that
 *  holds its crossing, one villager at a time, with no look. */
export function Exit({ exit }: ExitProps) {
    return (
        <Entity
            name={exit.name}
            position={exit.step}
            traits={[DoorTrait({ door: exit.name })]}
        />
    );
}
