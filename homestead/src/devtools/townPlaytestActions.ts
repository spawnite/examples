import type { PlaytestAction } from "@spawnite/devtools";
import { CommandStatus, type RefusalLines } from "@spawnite/engine/core";
import { StockRefusal, town } from "../town/town.plugin";
import { christmasAction } from "./christmasAction";

/** What the stock step says where the town refused it. */
const stockRefusalLines: RefusalLines = {
    [StockRefusal.NotDevelopment]:
        "The town runs deployed here: the stock step runs in a development room alone.",
    [StockRefusal.BagClosed]: "Your town bag has not opened yet.",
    [StockRefusal.BagFull]: "Your town bag has no room left for the stock.",
};

/** The playtest steps in the shared town. The town is a room, so a step
 *  sends the room a command its system answers, in a development room
 *  alone. */
export const townPlaytestActions: PlaytestAction[] = [
    {
        name: "Stock the town bag",
        group: "Town",
        subgroup: "Set-up",
        run: async (context) => {
            const result = await context.send(town.commands.stockBag, {});
            if (result.status === CommandStatus.Accepted)
                return "Your town bag holds 20 more of each good and 500 more coins.";
            if (result.status === CommandStatus.Refused)
                throw new Error(
                    stockRefusalLines[result.reason] ??
                        `Refused: ${result.reason}`,
                );
            throw new Error("The town did not answer: send it again.");
        },
    },
    { ...christmasAction, group: "Town", subgroup: "Set-up" },
];
