import type { PlaytestAction } from "@spawnite/devtools";
import type { DevtoolsActionContext } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { readActivityStamp } from "../practice/activity";
import { DrillKind, drills } from "../practice/drills";
import { LitBallStrength } from "../practice/litBall";

//  The Drills panel sends each drill's normal room command so playtest
//  buttons follow the same room rules as play.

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

/** Launches a lit ball past the player's car, struck as hard as
 *  `strength`. */
function litBallAction(
    world: World,
    name: string,
    strength: LitBallStrength,
): PlaytestAction {
    return {
        name,
        group: "Practice",
        run: (context: DevtoolsActionContext) =>
            report(
                `${name} launched`,
                context.send(drills.commands.launchLitBall, {
                    strength,
                    ...readActivityStamp(world),
                }),
            ),
    };
}

function startDrillAction(
    world: World,
    name: string,
    drill: DrillKind,
): PlaytestAction {
    return {
        name,
        group: "Practice",
        run: (context: DevtoolsActionContext) =>
            report(
                `${name} started`,
                context.send(drills.commands.startDrill, {
                    drill,
                    ...readActivityStamp(world),
                }),
            ),
    };
}

//  ponytail: each practice step carries the activity the page holds, and
//  a devtools action's context reads no world, so `spawnite play action`
//  runs none of them and the Drills panel alone shows them. Giving the
//  action context access to the world would let the CLI run the steps.
export const playtestActions: PlaytestAction[] = [];

/** The Drills panel's buttons, each stamped with the activity `world`
 *  holds. */
export function readDrillPanelActions(world: World): PlaytestAction[] {
    return [
        startDrillAction(world, "Dig drill", DrillKind.Dig),
        startDrillAction(world, "Wall read drill", DrillKind.WallRead),
        startDrillAction(world, "Serve drill", DrillKind.Serve),
        startDrillAction(world, "Free play", DrillKind.FreePlay),
        startDrillAction(world, "Smash drill", DrillKind.Smash),
        startDrillAction(world, "Hanging ball drill", DrillKind.Hang),
        {
            name: "Reset drill",
            group: "Practice",
            run: (context) =>
                report(
                    "The drill was reset",
                    context.send(
                        drills.commands.resetDrill,
                        readActivityStamp(world),
                    ),
                ),
        },
        litBallAction(world, "Lit ball, medium", LitBallStrength.Medium),
        litBallAction(world, "Lit ball, heavy", LitBallStrength.Heavy),
        {
            name: "Set spawn here",
            group: "Practice",
            run: (context) =>
                report(
                    "The drill's spawn is where the car stands",
                    context.send(
                        drills.commands.setDrillSpawn,
                        readActivityStamp(world),
                    ),
                ),
        },
    ];
}
