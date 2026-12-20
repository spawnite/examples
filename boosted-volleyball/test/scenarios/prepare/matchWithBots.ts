//  A match with bots, four cars on the court, for `spawnite play profile
//  --prepare`: practice opened, the bots' seats filled and the match
//  started as the lobby's commands do, then a wait past the engines'
//  settle, so the recording holds every car's engine loops. A run refuses
//  where the room refuses a command, where the page's audio is not
//  running, or where the player's car stands at the match's other spawn,
//  so every run measures one court.
import {
    CommandStatus,
    findAudioMixer,
    sendCommand,
    type AnyCommandHandle,
    type PlayScope,
    type SettledCommandResult,
} from "@spawnite/engine";
import { botDrivers } from "../../../src/bots/botDrivers.ts";
import { CarTrait, readLocalCar } from "../../../src/car/car.ts";
import { lobbies } from "../../../src/lobby/lobby.ts";
import { rallies } from "../../../src/rules/rallies.ts";

/** The spawn every run measures, metres along the court's z, and how far
 *  from it a car may stand. The match puts the player's car at 0 or 8. */
const spawnZ = 0;
const spawnTolerance = 2;

const wait = (milliseconds: number) =>
    new Promise((done) => setTimeout(done, milliseconds));

/** Throws with the command's status, and a refusal's reason, unless the
 *  room accepted it. */
function requireAccepted(
    name: string,
    result: SettledCommandResult<AnyCommandHandle>,
) {
    if (result.status === CommandStatus.Accepted) return;
    const reason =
        result.status === CommandStatus.Refused ? ` (${result.reason})` : "";
    throw new Error(`${name}: ${result.status}${reason}`);
}

export default async ({ world }: Pick<PlayScope, "world">): Promise<string> => {
    requireAccepted(
        "practice",
        await sendCommand(world, lobbies.commands.practice, {}),
    );
    requireAccepted(
        "playWithBots",
        await sendCommand(world, botDrivers.commands.playWithBots, {}),
    );
    requireAccepted(
        "startMatch",
        await sendCommand(world, rallies.commands.startMatch, {}),
    );
    performance.mark("prep: match with bots");
    await wait(5000);
    const audio = findAudioMixer()?.context.state ?? "none";
    if (audio !== "running")
        throw new Error(`the page's audio is ${audio}, not running`);
    const car = readLocalCar(world)?.get(CarTrait);
    if (!car) throw new Error("no car of the player's own");
    if (Math.abs(car.centre.z - spawnZ) > spawnTolerance)
        throw new Error(`the player's car spawned at z ${car.centre.z}`);
    return `A match with bots at the spawn z ${spawnZ}, its audio running.`;
};
