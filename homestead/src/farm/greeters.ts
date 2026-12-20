import {
    createQuery,
    defineTrait,
    findEntity,
    type World,
} from "@spawnite/engine/core";
import type { Position } from "@spawnite/engine";
import { CharacterPreset } from "../kits/diorama-village/characters";
import { harbourPlaces } from "../maps/harbourPlaces";
import { readVillagePropPosition } from "../maps/villagePlaces";
import { giverLooks } from "./givers";
import { FarmMap } from "./maps";
import { HarbourGiver } from "./requests";

//  Stardew Valley opens with the mayor walking the player to the farm,
//  Animal Crossing with a resident representative at the plaza, and My
//  Time at Portia with a guide at the gate: one person at a new place's
//  centre who names its need. Every map past the farm opens the same way: the guide's first goal there walks the
//  player to its greeter, who says one line, and the goal after it is
//  what the line asked for.

/** One map's greeter: their name, their look, where they keep their post
 *  and the way they face, and the one line they say. */
export interface GreeterRules {
    name: string;
    kind: CharacterPreset;
    seed: number;
    position: Position;
    /** Radians it faces as it spawns, toward the camera at 0. */
    facing: number;
    line: string;
}

const well = readVillagePropPosition("well", "well");

/** Each map's greeter, by the map they stand on. A new map adds its row
 *  here, its greeting step to the guide's chain and `greetingSteps`, its
 *  later goals' map in `readStepMap`, and a `<Greeter>` to its scene. */
export const greeters = {
    //  A villager who never left Brook Crossing, at its well on the
    //  square, east of it so the well never hides them and the farmer,
    //  coming down the cart road from the north, stops beside them.
    [FarmMap.Village]: {
        name: "Elder Wynn",
        kind: CharacterPreset.Elder,
        seed: 4,
        position: [well[0] + 2.2, well[1], well[2]],
        facing: 0,
        line: "Empty houses. Help us fill them?",
    },
    //  Merrow, the harbourmaster whose order opened the road, went home
    //  with it, and waits on the road into the square for the farmer.
    [FarmMap.Harbour]: {
        name: HarbourGiver.Merrow,
        ...giverLooks[HarbourGiver.Merrow],
        position: harbourPlaces.harbourmaster,
        facing: 0,
        line: "Ships need a quay. Build us one?",
    },
} satisfies Partial<Record<FarmMap, GreeterRules>>;

/** A map that has a greeter. */
export type GreeterMap = keyof typeof greeters;

/** The look `map`'s greeter is drawn in, as `Greeter` places them. */
export const readGreeterLook = (map: GreeterMap) => ({
    kind: greeters[map].kind,
    seed: greeters[map].seed,
});

/** On a greeter's NPC: the map whose greeter they are. */
export const GreeterTrait = defineTrait("greeter", {
    map: FarmMap.Village,
});

const greeterQuery = createQuery(GreeterTrait);

/** The greeter of `map` where its scene stands, or none. */
export const findGreeter = (world: World, map: GreeterMap) =>
    findEntity(
        world,
        greeterQuery,
        (entity) => entity.get(GreeterTrait)?.map === map,
    );

/** How near a greeter the player's arrival starts their line: a step or
 *  two, as a villager turns to a passer. */
export const greetingRadius = 2.5;

//  The goal a greeter's line asks for keeps the marker as a goal a press
//  away does, but tonight's bed takes it at bedtime, since the night
//  passes; these seconds show the goal's dog first, so both turns read.
/** Seconds the goal after a greeting keeps the marker even from tonight's
 *  bed: long enough to see its dog and turn toward it. */
export const greetingLeadSeconds = 8;

/** Seconds a greeter's line stands before the guide moves on to what it
 *  asked for: the time to read six words, as the board's line stands. */
export const greetingSeconds = 4;
