import {
    anchorIfPresent,
    definePlugin,
    defineSystem,
    Phase,
} from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { characters } from "@spawnite/engine/characters";
import { inventory } from "@spawnite/engine/inventory";
import {
    dropCargoBags,
    expireCargoBags,
    openPressedCargoBags,
    ruleRestoredCargoBags,
    settleCargoBags,
} from "./cargo";

//  The cargo bags: a knocked-out player's cargo dropped where they fell
//  for ten minutes, a take-only storage E opens in the inventory window.
//  The game lists `cargoBagSave` on its `worldSaves`.

/** The cargo bags a knockout drops. */
export const cargoBags = definePlugin(() => ({
    name: "cargo-bags",
    description:
        "A knocked-out player's wood, ember, sulfur and landmark pieces drop where they fell in a bag that stays ten minutes, open to their group outside the PvP zone, to anyone in it, or to the owner alone on a non-free valley respawn.",
    requires: [behaviours, inventory],
    systems: [
        defineSystem({
            name: "drop",
            phase: Phase.Rules,
            //  After reapDead so this step's knockouts drop, and before
            //  respawn so an immediate stand-up leaves the bag where the
            //  character stood rather than at home.
            after: [anchorIfPresent(behaviours.systems.reapDead)],
            before: [anchorIfPresent(characters.systems.respawn)],
            description:
                "Drops the cargo of each player knocked out this step in a bag where the character fell.",
            run: dropCargoBags,
        }),
        defineSystem({
            name: "rule",
            phase: Phase.Rules,
            before: [anchorIfPresent(inventory.systems.takeStorageCommands)],
            description:
                "Gives each cargo bag a checkpoint brought back its opener rule again, before the storage commands read it.",
            run: ruleRestoredCargoBags,
        }),
        defineSystem({
            name: "settle",
            phase: Phase.Rules,
            description:
                "Gives each cargo bag its take-only storage, keeps the record's copy of its stacks, and takes an emptied bag away.",
            run: settleCargoBags,
        }),
        defineSystem({
            name: "open",
            phase: Phase.Rules,
            //  After the presses, so this step's E opens it.
            after: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Opens each cargo bag a player the opener rule lets pressed E on, in the inventory window.",
            run: openPressedCargoBags,
        }),
        defineSystem({
            name: "expire",
            phase: Phase.Rules,
            description:
                "Takes away each cargo bag whose ten minutes have ended.",
            run: expireCargoBags,
        }),
    ],
}));
