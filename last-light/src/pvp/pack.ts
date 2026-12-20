import {
    addOrSetTrait,
    ControlledTrait,
    createAdded,
    createChanged,
    createQuery,
    defineTrait,
    Or,
    readEach,
    With,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { InventoryTrait, type ItemStack } from "@spawnite/engine/inventory";
import type { Material } from "../gathering/resources";
import { cargoKinds, cargoMaterials } from "./traits";

//  The pack's load: the kinds of cargo a character carries, which every
//  page reads to draw the pack empty or laden, since the bag they come
//  from reaches its owner's page alone. Its kinds and never its amounts,
//  so a rival sees what a player is worth and never the exact price, as
//  the character design's pack item gives it.

/** The kinds of cargo a character carries, in `cargoKinds`' order: none
 *  for an empty pack. The room writes it from the character's bag. */
export const PackLoadTrait = defineTrait("packLoad", () => ({
    kinds: [] as Material[],
}));

const holders = createQuery(InventoryTrait, ControlledTrait);
const Added = createAdded();
const Changed = createChanged();
//  The holders whose bag was written, or that became holders, since the
//  last pass: the engine marks every write of a bag, so this is the one
//  place a bag says it changed.
const writtenHolders = createQuery(
    Or(Added(InventoryTrait), Added(ControlledTrait), Changed(InventoryTrait)),
    With(InventoryTrait, ControlledTrait),
);
//  The worlds whose holders a pass has read whole once.
const startedWorlds = new WeakSet<World>();

//  Scratch, written in place each step: each character whose load
//  changed, and its new load as a mask of `cargoKinds`' bits.
const changed: Entity[] = [];
const changedMasks: number[] = [];

/** The mask of `cargoKinds`' bits for the cargo `stacks` hold. */
function readCarriedMask(stacks: readonly (ItemStack | null)[]) {
    let mask = 0;
    for (const stack of stacks) {
        const index = stack ? cargoMaterials.indexOf(stack.item) : -1;
        if (index >= 0) mask |= 1 << index;
    }
    return mask;
}

/** The mask of `cargoKinds`' bits for `kinds`. */
function readShownMask(kinds: readonly Material[]) {
    let mask = 0;
    for (const kind of kinds) mask |= 1 << cargoKinds.indexOf(kind);
    return mask;
}

/** Writes each character's pack load from its bag, where the kinds it
 *  carries changed: a gather, a take or a knockout's cargo bag. A
 *  character that never carried cargo has no load, an empty pack. A load
 *  follows from the bag alone, so a pass reads every holder on a world's
 *  first pass and otherwise only the holders whose bag was written: the
 *  same writes as a pass over all. */
export function writePackLoads(step: AuthoritativeStep) {
    const world = step.world;
    if (startedWorlds.has(world)) {
        writeLoads(step, true);
        return;
    }
    startedWorlds.add(world);
    //  Read so the next pass's window starts here.
    readEach(world, writtenHolders, () => undefined);
    writeEveryPackLoad(step);
}

/** Writes every holder's pack load where its kinds changed: the pass
 *  `writePackLoads` runs on a world's first step, and the whole recompute
 *  its pass over the written bags matches. */
export function writeEveryPackLoad(step: AuthoritativeStep) {
    writeLoads(step, false);
}

/** Writes the pack load of each holder whose kinds changed: among the
 *  holders whose bag was written where `isWritten`, else among all. */
function writeLoads(step: AuthoritativeStep, isWritten: boolean) {
    changed.length = 0;
    changedMasks.length = 0;
    const note = (_: unknown, character: Entity) => {
        const stacks = character.get(InventoryTrait)?.stacks ?? [];
        const mask = readCarriedMask(stacks);
        const shown = character.get(PackLoadTrait)?.kinds;
        if (mask === (shown ? readShownMask(shown) : 0)) return;
        changed.push(character);
        changedMasks.push(mask);
    };
    if (isWritten) readEach(step.world, writtenHolders, note);
    else readEach(step.world, holders, note);
    for (let index = 0; index < changed.length; index++) {
        const mask = changedMasks[index];
        addOrSetTrait(step, changed[index], PackLoadTrait, {
            kinds: cargoKinds.filter((_kind, bit) => mask & (1 << bit)),
        });
    }
}
