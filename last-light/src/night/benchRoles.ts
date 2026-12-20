import {
    readPlayerId,
    readPlayers,
    isPlayer,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import type { DeepBand } from "../gathering/bands";
import { findBotNumber, readBotNumber } from "./hunter";
import { readLanternLights, type LanternLight } from "./lanterns";
import { isDayBot, type BenchDay } from "./benchDay";

/** Whether `player` is one of the first `pine` room bots, the Pine's. */
export function isPineBot(player: Entity, pine: number | undefined) {
    if (pine === undefined) return false;
    const number = findBotNumber(player);
    return number !== undefined && number <= pine;
}

/** Whether `player` is one of the `deep` room bots after the Pine's, the
 *  Deep's. */
export function isDeepBot(player: Entity, roles: BenchRoles | undefined) {
    if (!roles) return false;
    const number = findBotNumber(player);
    return (
        number !== undefined &&
        number > roles.pine &&
        number <= roles.pine + roles.deep
    );
}

/** The bench's numbered bot cohorts, including the homes they defend. */
export interface BenchRoles {
    pine: number;
    deep: number;
    deepParty?: number;
    deepBands?: readonly DeepBand[];
    sieges: number;
    day?: BenchDay;
    homeDefenders?: readonly number[];
    nightLevels?: readonly number[];
}

/** The number of the bot whose home bot `number` holds beside the Pine: the
 *  first `sieges` bots after the Pine's and the Deep's lead a home each,
 *  and each later bot joins them in turn, so every home holds the same
 *  crowd whatever order they join in. Undefined for a bot of the Pine's or
 *  the Deep's, or a player no room bot plays. */
export function readHomeLeader(
    number: number | undefined,
    { pine, deep, sieges, day, homeDefenders }: BenchRoles,
) {
    const first = pine + deep + 1;
    if (number === undefined || number < first || (day && number >= day.first))
        return undefined;
    const offset = number - first;
    if (!homeDefenders) return first + (offset % sieges);
    if (offset < sieges) return number;
    let extra = offset - sieges;
    for (const [home, defenders] of homeDefenders.entries()) {
        extra -= defenders - 1;
        if (extra < 0) return first + home;
    }
    return undefined;
}

/** The night's lanterns as `readBotLantern` picks a bot's post among
 *  them, read once for a pass over many bots. */
interface BotPosts {
    lanterns: readonly LanternLight[];
    /** The lanterns in place order, sorted the first time a bot needs it. */
    byPlace?: readonly LanternLight[];
}

export function readBotPosts(world: World): BotPosts {
    return { lanterns: readLanternLights(world) };
}

/** What `readBotLantern` reads beside the bot: the Pine's bench where one
 *  runs, and the posts a pass over many bots shares. */
export interface BotLanternOptions {
    roles?: BenchRoles;
    /** The night's lanterns, read again where left out. */
    posts?: BotPosts;
}

/** The lantern a bot defends: the one its player planted, else beside the
 *  Pine its home's leader's, else bot n takes lantern n, round the
 *  lanterns. None for a bot of the Deep's. */
export function readBotLantern(
    world: World,
    player: Entity | null,
    { roles, posts = readBotPosts(world) }: BotLanternOptions = {},
) {
    const { lanterns } = posts;
    if (lanterns.length === 0 || !player || isDayBot(player, roles?.day))
        return undefined;
    const id = isPlayer(player) ? readPlayerId(player) : "";
    const own = lanterns.find((lantern) => id !== "" && lantern.planter === id);
    if (own && !roles?.homeDefenders && !roles?.nightLevels) return own;
    //  A bot of the Deep's holds no post.
    if (isDeepBot(player, roles)) return undefined;
    const leader = roles && readHomeLeader(findBotNumber(player), roles);
    if (leader !== undefined) {
        const lead = readPlayers(world).find(
            (each) => findBotNumber(each) === leader,
        );
        const leadId = lead && readPlayerId(lead);
        return lanterns.find((lantern) => lantern.planter === leadId);
    }
    if (roles?.homeDefenders || roles?.nightLevels) return undefined;
    const number = readBotNumber(player);
    posts.byPlace ??= [...lanterns].sort(byPlace);
    return posts.byPlace[(number - 1) % lanterns.length];
}

const byPlace = (a: LanternLight, b: LanternLight) => a.x - b.x || a.z - b.z;
