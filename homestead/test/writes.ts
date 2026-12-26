import * as engine from "@spawnite/engine/core";
import * as inventory from "@spawnite/engine/inventory";
import { runInAct } from "./runInAct";

//  The engine's own verbs, for the writes a test makes by hand on a mounted
//  scene, each inside React's act as `runInAct` says. The casts: a verb has
//  an overload for each kind of writer, which a wrapper's arguments lose.

const inAct = <Verb extends (...given: never[]) => unknown>(verb: Verb) =>
    ((...given: Parameters<Verb>) => runInAct(() => verb(...given))) as Verb;

export const setTrait = inAct(engine.setTrait);
export const addTrait = inAct(engine.addTrait);
export const addOrSetTrait = inAct(engine.addOrSetTrait);
export const removeTrait = inAct(engine.removeTrait);
export const addItem = inAct(inventory.addItem);
export const removeItem = inAct(inventory.removeItem);
