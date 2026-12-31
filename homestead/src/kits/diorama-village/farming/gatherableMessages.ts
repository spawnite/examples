import { defineMessages } from "@spawnite/engine/core";

//  An Interact's own prompt takes a message with no argument, so each
//  sentence that names the item stands beside a plain one.
export const gatherableMessages = defineMessages({
    "village.gatherable.plant": {
        defaultMessage: "Plant",
        description:
            "Stands in for village.gatherable.plantItem where the item cannot be named. The page draws that sentence instead.",
    },
    "village.gatherable.plantItem": {
        defaultMessage: "Plant {item}",
        description:
            "Prompt over an empty planting spot. {item} is the seed's name.",
    },
    "village.gatherable.needsSeed": {
        defaultMessage: "Needs 1 seed",
        description:
            "Stands in for village.gatherable.needsItem where the item cannot be named. The page draws that sentence instead.",
    },
    "village.gatherable.needsItem": {
        defaultMessage: "Needs 1 {item}",
        description:
            "Prompt over an empty planting spot when the player's bag holds no seed. {item} is the seed's name.",
    },
});
