import {
    addBotPlayer,
    cosine,
    addTrait,
    createQuery,
    defineTrait,
    findCharacter,
    isPlayer,
    PlayerTrait,
    kick,
    Reach,
    readEach,
    readPlayerId,
    readPlayerName,
    readUnixSeconds,
    sine,
    teleport,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addMaterials } from "../gathering/materials";
import { materials } from "../gathering/kinds";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { isGroupCalling, joinGroup, leaveGroup } from "../group/membership";
import { groupCap } from "../group/roster";
import { findGroupHome } from "../lantern/lantern";
import { readGroundHeight } from "../night/ground";
import { readLanternLights } from "../night/lanterns";
import { putIn, readNeed } from "../night/setup";
import { dismissKeeperBot, KeeperBotTrait } from "./keeperBot";
import { PlaytestRefusal } from "./playtest";

//  A full group at the lantern for a creator's playtest: bot players of the
//  room seated in the creator's group, standing in the lantern's ring, each
//  with a share of the next rise put in, so the lantern's window can be read
//  with eight spots from one page.

/** On a seated bot: the creator who seated it. A room's state, never saved
 *  or sent. */
export const SeatBotTrait = defineTrait(
    "playtestSeatBot",
    { by: "" },
    { reach: Reach.Authority },
);

/** The seated bots' names, in seating order. The fourth is long, so a
 *  spot's name is read cut. */
export const seatNames = [
    "Mara",
    "Ivo",
    "Sefa",
    "Bartholomew",
    "Nadia",
    "Okke",
    "Rin",
] as const;

/** Metres from the lantern each bot stands: inside every level's ring. */
const seatMetres = 3.5;

/** The share of each material of the next rise a seated bot puts in, so a
 *  group of eight leaves the creator about half of it to put in. */
const seatShare = 1 / (2 * groupCap);

const seatBots = createQuery(SeatBotTrait);

/** The bots `by` seated, in seating order. */
function listSeatBots(step: AuthoritativeStep, by: string): Entity[] {
    const found: Entity[] = [];
    readEach(step.world, seatBots, ([record], bot) => {
        if (record.by === by) found.push(bot);
    });
    return found;
}

/** The group `bot` sits in, or null. */
function findBotGroup(step: AuthoritativeStep, bot: Entity) {
    return isPlayer(bot)
        ? findPlayerGroup(step.world, readPlayerId(bot))
        : null;
}

/** Sends `bot` out of its group and the room, and answers true, or leaves
 *  it seated and answers false while its group's siege holds every leave,
 *  so no saved roster keeps a bot that left. */
function unseat(step: AuthoritativeStep, bot: Entity): boolean {
    const group = findBotGroup(step, bot);
    if (group && isPlayer(bot)) {
        const id = readPlayerId(bot);
        if (leaveGroup(step, group, id, { by: id }, readUnixSeconds(step)))
            return false;
    }
    kick(step, bot, { message: "The playtest's seat is taken away." });
    return true;
}

/** Seats or unseats bots until `creator`'s group holds `members` players,
 *  its own included: each new one joins, stands in the home's ring and puts
 *  in its share of the next rise. Answers why not, or null. A group of
 *  people other than its bots keeps them, and only its bots leave. */
export function seatMembers(
    step: AuthoritativeStep,
    creator: PlayerEntity,
    members: number,
):
    | PlaytestRefusal.NoGroup
    | PlaytestRefusal.NoHome
    | PlaytestRefusal.GroupClosed
    | PlaytestRefusal.NoSeat
    | null {
    const by = readPlayerId(creator);
    const group = findPlayerGroup(step.world, by);
    const record = group?.get(GroupTrait);
    if (!group || !record) return PlaytestRefusal.NoGroup;
    const home = findGroupHome(step.world, group);
    const light = readLanternLights(step).find((each) => each.entity === home);
    if (!home || !light) return PlaytestRefusal.NoHome;
    //  A siege holds every join and leave until it settles.
    if (isGroupCalling(step.world, group)) return PlaytestRefusal.GroupClosed;
    //  A bot still held in another group's siege, which `tendSeatBots`
    //  sends out once it settles, keeps its seat until then.
    const bots: Entity[] = [];
    for (const bot of listSeatBots(step, by))
        if (findBotGroup(step, bot) === group) bots.push(bot);
        else return PlaytestRefusal.GroupClosed;
    let count = record.members.length;
    while (count > members && bots.length > 0) {
        const bot = bots.pop();
        if (bot && unseat(step, bot)) count--;
    }
    const need = readNeed(record);
    for (let seat = bots.length; count < members; seat++) {
        const bot = addBotPlayer(step, {
            name: seatNames[seat % seatNames.length],
        });
        const character = bot && findCharacter(step.world, bot);
        if (!isPlayer(bot) || !character) return PlaytestRefusal.NoSeat;
        addTrait(step, bot, SeatBotTrait, { by });
        const id = readPlayerId(bot);
        const joined = joinGroup(
            step,
            group,
            { player: id, name: readPlayerName(bot) },
            readUnixSeconds(step),
        );
        if (joined !== null) {
            unseat(step, bot);
            return PlaytestRefusal.GroupClosed;
        }
        count++;
        const turn = ((count - 1) * Math.PI) / 4;
        const x = light.x + sine(turn) * seatMetres;
        const z = light.z + cosine(turn) * seatMetres;
        teleport(step, character, {
            position: { x, y: readGroundHeight(step.world, x, z), z },
            keepVelocity: false,
        });
        for (const material of materials) {
            const share = Math.floor((need[material] ?? 0) * seatShare);
            if (share <= 0) continue;
            addMaterials(step, bot, { [material]: share });
            putIn(step, light, bot, { material, count: share });
        }
    }
    return null;
}

/** Sends every bot `by` seated out of the room, but those a siege holds,
 *  which `tendSeatBots` sends once it settles. */
export function unseatMembers(step: AuthoritativeStep, by: string): void {
    for (const bot of listSeatBots(step, by)) unseat(step, bot);
}

/** The account form the engine's `addBotPlayer` gives a bot, `bot-<seat>`,
 *  which no person's account takes.
 *  ponytail: copies the engine's bot account form; an engine check of a
 *  bot's account would lift it. */
const botAccount = /^bot-\d+$/;

const players = createQuery(PlayerTrait);
const groups = createQuery(GroupTrait);
const keeperBots = createQuery(KeeperBotTrait);

//  What `tendSeatBots` reads in a step, kept between steps so a step with
//  no bot allocates nothing.
const tending = {
    here: new Set<string>(),
    bots: [] as Entity[],
    creators: [] as string[],
    keeperCreators: [] as string[],
    groups: [] as Entity[],
    accounts: [] as string[],
};

function noteBot([record]: readonly [{ readonly by: string }], bot: Entity) {
    tending.bots.push(bot);
    tending.creators.push(record.by);
}

function noteKeeperBot([record]: readonly [{ readonly by: string }]) {
    tending.keeperCreators.push(record.by);
}

function notePlayer(_: unknown, player: Entity) {
    if (isPlayer(player)) tending.here.add(readPlayerId(player));
}

function noteBotMembers(
    [record]: readonly [{ readonly members: readonly string[] }],
    group: Entity,
) {
    for (const member of record.members)
        if (botAccount.test(member)) {
            tending.groups.push(group);
            tending.accounts.push(member);
        }
}

/** Keeps each playtest bot with its creator, and no group holding a bot
 *  the room has lost. A seated bot whose creator left the room or the
 *  group, a keeper bot whose creator left the room, and a bot's account a
 *  group's record kept through a room's close each leave once no siege
 *  holds the group. A bot leaves the room only by its group's leave, so
 *  in a running room no group keeps the account of a bot that left, which
 *  the room gives the next bot in the seat. A restart holds no siege, so a
 *  record's kept accounts leave on the room's first step, before any bot
 *  of the room exists. */
export function tendSeatBots(step: AuthoritativeStep): void {
    readEach(step.world, seatBots, noteBot);
    readEach(step.world, keeperBots, noteKeeperBot);
    readEach(step.world, groups, noteBotMembers);
    if (
        tending.bots.length > 0 ||
        tending.keeperCreators.length > 0 ||
        tending.accounts.length > 0
    ) {
        readEach(step.world, players, notePlayer);
        for (const by of tending.keeperCreators)
            if (!tending.here.has(by)) dismissKeeperBot(step, by);
        for (let index = 0; index < tending.bots.length; index++) {
            const bot = tending.bots[index];
            const by = tending.creators[index] ?? "";
            if (!bot) continue;
            const group = findBotGroup(step, bot);
            if (
                !tending.here.has(by) ||
                group === null ||
                group !== findPlayerGroup(step.world, by)
            )
                unseat(step, bot);
        }
        const nowSeconds = readUnixSeconds(step);
        for (let index = 0; index < tending.accounts.length; index++) {
            const group = tending.groups[index];
            const account = tending.accounts[index] ?? "";
            if (group && !tending.here.has(account))
                leaveGroup(step, group, account, { by: account }, nowSeconds);
        }
    }
    tending.here.clear();
    tending.bots.length = 0;
    tending.creators.length = 0;
    tending.keeperCreators.length = 0;
    tending.groups.length = 0;
    tending.accounts.length = 0;
}
