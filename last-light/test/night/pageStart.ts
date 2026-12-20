import { BoostStep } from "../../src/night/boost";
import {
    CommandStatus,
    readLocalPlayer,
    sendCommand,
    type Entity,
    type SettledCommandResult,
    type World,
} from "@spawnite/engine";
import { EmberSource, isAffordable } from "../../src/gathering/materials.ts";
import { readRiseCost, type Material } from "../../src/gathering/resources.ts";
import { GroupTrait } from "../../src/group/group.ts";
import { LanternTrait, topLevel } from "../../src/lantern/lantern.ts";
import { NightDifficulty } from "../../src/night/difficulty.ts";
import { night } from "../../src/night/night.plugin.ts";

//  A night started on a page as the lantern's window starts it, one command
//  after the other's answer: the rise where the player can put its whole
//  stake in alone, and the level's repeat otherwise.

/** Sets up and starts `lantern`'s night from `world`'s own page: the
 *  start's answer, or the first command's that was not accepted, each
 *  with the command it answers. */
export async function startPageNight(
    world: World,
    lantern: Entity,
): Promise<
    | (SettledCommandResult<typeof night.commands.pickNight> & {
          command: "pickNight";
      })
    | (SettledCommandResult<typeof night.commands.putIn> & {
          command: "putIn";
      })
    | (SettledCommandResult<typeof night.commands.start> & {
          command: "start";
      })
> {
    const player = readLocalPlayer(world);
    const level = lantern.get(LanternTrait)?.group?.get(GroupTrait)?.level;
    if (!player || level === undefined)
        throw new Error("startPageNight: the page holds no home.");
    const cost = level < topLevel ? readRiseCost(level + 1) : {};
    const isRise = level < topLevel && isAffordable(world, player, cost);
    const pick = {
        isRise,
        difficulty: NightDifficulty.Standard,
        boost: BoostStep.None,
    };
    const picked = await sendCommand(world, night.commands.pickNight, {
        lantern,
        ...pick,
    });
    if (picked.status !== CommandStatus.Accepted)
        return { ...picked, command: "pickNight" };
    for (const [material, count] of Object.entries(isRise ? cost : {}) as [
        Material,
        number,
    ][]) {
        const put = await sendCommand(world, night.commands.putIn, {
            lantern,
            material,
            count,
            from: EmberSource.Any,
        });
        if (put.status !== CommandStatus.Accepted)
            return { ...put, command: "putIn" };
    }
    const started = await sendCommand(world, night.commands.start, {
        lantern,
        ...pick,
    });
    return { ...started, command: "start" };
}
