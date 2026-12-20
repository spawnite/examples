import { definePlugin, defineSystem, Phase } from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { inventory } from "@spawnite/engine/inventory";
import {
    dropEmberCoals,
    expireEmberCoals,
    standEmberCoals,
    takeEmberCoals,
} from "./coal";

//  The ember coals: a shade's ember dropped where it died outside a siege
//  for fifteen minutes, standing once the body has unravelled, and the E
//  that takes it. The game lists `emberCoalSave`
//  on its `worldSaves`.

/** The ember coals a Deep kill drops. */
export const emberCoals = definePlugin(() => ({
    name: "ember-coals",
    description:
        "A shade killed outside a siege, such as the Deep's, drops its ember as a glowing coal where it died, which stands once the body has unravelled, stays fifteen minutes and anyone takes with E.",
    requires: [behaviours, inventory],
    systems: [
        defineSystem({
            name: "drop",
            phase: Phase.Rules,
            description:
                "Drops a coal holding its kind's ember where each shade that died this step outside a siege fell.",
            run: dropEmberCoals,
        }),
        defineSystem({
            name: "stand",
            phase: Phase.Rules,
            description:
                "Stands each coal whose shade's body has unravelled, so it shows and takes its press from that tick.",
            run: standEmberCoals,
        }),
        defineSystem({
            name: "takes",
            phase: Phase.Rules,
            description:
                "Puts a coal's ember in the bag of the player who pressed E on it, as much as fits, and takes an emptied coal away.",
            run: takeEmberCoals,
        }),
        defineSystem({
            name: "expire",
            phase: Phase.Rules,
            description:
                "Takes away each coal whose fifteen minutes have ended.",
            run: expireEmberCoals,
        }),
    ],
}));
