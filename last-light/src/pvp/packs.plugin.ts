import { definePlugin, defineSystem, Phase } from "@spawnite/engine/core";
import { inventory } from "@spawnite/engine/inventory";
import { writePackLoads } from "./pack";

/** Every character's pack, empty or laden by the kinds of cargo the
 *  character carries, as every page draws it. */
export const packs = definePlugin(() => ({
    name: "packs",
    description:
        "Writes the kinds of cargo each character carries, wood, ember and sulfur, onto the character, so every page draws the pack empty or laden.",
    requires: [inventory],
    systems: [
        defineSystem({
            name: "load",
            phase: Phase.Rules,
            description:
                "Writes each character's pack load from its bag where the kinds it carries changed.",
            run: writePackLoads,
        }),
    ],
}));
