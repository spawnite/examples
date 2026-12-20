import type { PlaytestAction } from "@spawnite/devtools";
import { requireActionAuthority } from "@spawnite/engine/devtools";
import {
    readAuthorityWorld,
    readLocalCharacter,
    teleport,
} from "@spawnite/engine/core";
import { spawnPosition } from "../scenes/Play";

//  Steps a tester wants on demand, which `spawnite play action` runs by
//  name and the Character panel shows as buttons.
export const playtestActions: PlaytestAction[] = [
    {
        name: "Back to start",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Back to start");
            const character = readLocalCharacter(world);
            if (!character) return "No character to move.";
            teleport(authority, character, {
                position: {
                    x: spawnPosition[0],
                    y: spawnPosition[1],
                    z: spawnPosition[2],
                },
                keepVelocity: false,
            });
            return "The character stands at the start.";
        },
    },
];
