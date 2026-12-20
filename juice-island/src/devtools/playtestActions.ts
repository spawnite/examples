import type { PlaytestAction } from "@spawnite/devtools";
import { commandRefusalLines, CommandStatus } from "@spawnite/engine/core";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import { tutorials } from "@spawnite/engine/tutorials";
import { chain } from "../juice/chain";
import { topLevel } from "../land/levels";
import { playtest } from "./playtest";

/** Throws with the refusal's line where `result` did not land. */
function requireAccepted(
    result: Awaited<ReturnType<DevtoolsActionContext["send"]>>,
) {
    if (result.status === CommandStatus.Accepted) return;
    if (result.status === CommandStatus.Refused)
        throw new Error(
            commandRefusalLines[
                result.reason as keyof typeof commandRefusalLines
            ] ?? `The island refused it: ${result.reason}.`,
        );
    throw new Error("The island did not answer: run it again.");
}

//  The steps a tester wants on demand, which `spawnite play action` runs
//  by name. Each sends the creator's own command, so it works in the
//  room as well as in a game played alone.
export const playtestActions: PlaytestAction[] = [
    {
        name: "Core frame",
        run: async (context) => {
            requireAccepted(
                await context.send(playtest.commands.stageCoreFrame, {}),
            );
            requireAccepted(await context.send(tutorials.commands.skip, {}));
            return "The island stands as the core frame draws it: the orange orchard, the east side and the east press bought, every open socket's trees grown 80 s, 411 coins in the treasury, every chore taught, and the tutorials skipped.";
        },
    },
    {
        name: "Moor the boat",
        run: async (context) => {
            requireAccepted(await context.send(playtest.commands.moorBoat, {}));
            return "The island is at level 3 at least, so its dock stands, and a boat is moored there asking 400 lime and 300 orange juice, four crates on its deck. Its wait is the longest a boat holds, about 18 hours: Cast the boat off sends it sooner.";
        },
    },
    {
        name: "Cast the boat off",
        run: async (context) => {
            requireAccepted(
                await context.send(playtest.commands.castOffBoat, {}),
            );
            return "The moored boat casts off and sails out, and the next boat comes as after any order.";
        },
    },
    {
        name: "Meet the level's goal",
        run: async (context) => {
            requireAccepted(
                await context.send(playtest.commands.meetLevelGoal, {}),
            );
            return "The next island level's goal is met and the treasury holds its price, so Upgrade island is for sale at the station its goal counts at: the fruit stand, the counter or the boat.";
        },
    },
    {
        name: "Next island level",
        run: async (context) => {
            requireAccepted(
                await context.send(playtest.commands.meetLevelGoal, {}),
            );
            //  The page reads no level here, so it offers each in turn:
            //  the island buys the one after its own and refuses the rest.
            for (let level = 2; level <= topLevel; level++) {
                const result = await context.send(
                    chain.commands.upgradeIsland,
                    {
                        level,
                    },
                );
                if (result.status === CommandStatus.Accepted)
                    return `The island bought level ${level} as a player does at its station, and its land grew to hold it.`;
            }
            throw new Error("The island is at its top level already.");
        },
    },
];
