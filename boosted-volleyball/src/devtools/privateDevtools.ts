import type { PlaytestAction } from "@spawnite/devtools";
import { lobbies } from "../lobby/lobby";
import type { DevtoolsSeam } from "./seam";

//  The private match's setup on demand, which `spawnite play action` and a
//  profile's states plan run by name, so a page alone reaches the staged
//  setup with no second player to open the Private match button.

/** What a sent command's answer says, for the cli to print. */
async function report(
    what: string,
    sending: Promise<{ status: string; reason?: string }>,
) {
    const result = await sending;
    if (result.status !== "accepted")
        throw new Error(
            `${what} was refused: ${result.reason ?? result.status}.`,
        );
    return `${what}.`;
}

const playtestActions: PlaytestAction[] = [
    {
        name: "Open the private setup",
        group: "Lobby",
        run: (context) =>
            report(
                "The private setup opened",
                context.send(lobbies.commands.openPrivateMatchSetup, {}),
            ),
    },
    {
        name: "Back to the menu",
        group: "Lobby",
        run: (context) =>
            report(
                "The lobby went back to its menu",
                context.send(lobbies.commands.backToMenu, {}),
            ),
    },
];

export const privateDevtools: DevtoolsSeam = { panels: [], playtestActions };
