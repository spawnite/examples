import {
    findController,
    PlayerTrait,
    readTrait,
    Role,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Side, SideTrait } from "../rules/sides";
import { readMatchName } from "../rules/stats";

//  The teams as the screens name and colour them.

/** Each side's name on the screen. */
export const sideNames: Record<Side, string> = {
    [Side.Orange]: "Orange",
    [Side.Blue]: "Blue",
};

/** Each team's class: its colour and its edge light. */
export const teamClass: Record<Side, string> = {
    [Side.Orange]: "ss-team-orange",
    [Side.Blue]: "ss-team-blue",
};

/** The name of the player who drives `car`, or its side and seat for an
 *  idle car, such as "Blue idle car 2". */
export function readCarName(world: World, car: Entity) {
    const player = findController(world, car);
    const name = player && readTrait(player, PlayerTrait)?.name;
    if (name) return name;
    const place = readTrait(car, SideTrait);
    return place
        ? `${sideNames[place.side]} idle car ${place.seat + 1}`
        : "Idle car";
}

/** The name of the driver of `car` as the match shows it: a bot's without
 *  its tag, a player's whole. */
export function readCarMatchName(world: World, car: Entity) {
    const player = findController(world, car);
    const isBot = !!player && readTrait(player, PlayerTrait)?.role === Role.Bot;
    return readMatchName(readCarName(world, car), isBot);
}
