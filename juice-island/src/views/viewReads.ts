import type { World } from "@spawnite/engine/core";
import { readHelpers, readJuicery } from "../juice/stations";
import { readDockBoard } from "../dock/dockBoard";
import { readContributions } from "../records/islandRecord";
import { readPavilion } from "../juice/pavilion";

//  The island's records as a view's `useWorldRead` holds them: copies, since
//  a record the world lends dies with the frame that read it, and an array
//  in it changes in place.

/** `value` copied whole: a record, or plain data read from one. */
export function copyRead<Value>(value: Value): Value {
    if (typeof value !== "object" || value === null) return value;
    //  The spread reads a lent record through its wrapper, which
    //  structuredClone cannot copy.
    return structuredClone(Array.isArray(value) ? value : { ...value });
}

export const readJuiceryView = (world: World) => copyRead(readJuicery(world));

export const readHelpersView = (world: World) => copyRead(readHelpers(world));

export const readPavilionView = (world: World) => copyRead(readPavilion(world));

export const readDockBoardView = (world: World) =>
    copyRead(readDockBoard(world));

export const readContributionsView = (world: World) =>
    copyRead(readContributions(world));
