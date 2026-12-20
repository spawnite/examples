import {
    ControlledTrait,
    findController,
    createQuery,
    measureLength,
    readEach,
    readPlayers,
    readUnixSeconds,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type GroundPosition,
    type World,
} from "@spawnite/engine/core";
import { findBotNumber } from "./hunter";
import { isDayBot } from "./benchDay";
import { postReach as siegePostReach } from "./siege";
import type { LandingRegion } from "./landing";
import { standInRegion } from "./returns";
import {
    isPineBot,
    isDeepBot,
    type BenchRoles,
    readHomeLeader,
    readBotPosts,
    type BotLanternOptions,
    readBotLantern,
} from "./benchRoles";

const controlledCharacters = createQuery(ControlledTrait, TransformTrait);

/** A bot the bench waits for that stands away from its post: its bot
 *  number, where it stands, and how far from its post, null where it has
 *  none. */
export interface AwayBot {
    bot: number;
    x: number;
    z: number;
    distance: number | null;
}

/** How many of the bots the bench waits for stand within reach of their
 *  posts, and how many stand away. */
export interface PostManningResult {
    manned: number;
    away: number;
}

/** The bots a held bell waits for, as its line names them: how many are
 *  manned, each that stands away, and the bot number of each the room
 *  seats with no character. */
export interface AwayBotsResult {
    manned: number;
    away: AwayBot[];
    characterless: number[];
}

/** The bots a held bell waits for, with the posts it waits on: what its
 *  line names. */
export interface AwayBotsLine extends AwayBotsResult {
    posts: number;
}

/** Whether the room holds `players` players' characters, each within
 *  reach of the post of its lantern as `readBotLantern` gives it, the
 *  Pine's bots apart. */
export function isEveryPostManned(
    world: World,
    players: number,
    roles?: BenchRoles,
) {
    return isManned(readPostManning(world, roles), players);
}

/** Whether `manning` holds `players` at their posts and none away. */
function isManned({ manned, away }: PostManningResult, players: number) {
    return away === 0 && manned >= players;
}

/** The bot number of `player` where the bench waits on its post, else
 *  undefined: a room bot's seat, never a person's, with no day, Pine or
 *  Deep bot, and a home's member where the roles assign homes. */
function readPostBot(player: Entity | null, roles: BenchRoles | undefined) {
    const number = player ? findBotNumber(player) : undefined;
    if (
        !player ||
        number === undefined ||
        isDayBot(player, roles?.day) ||
        isPineBot(player, roles?.pine) ||
        isDeepBot(player, roles) ||
        (roles &&
            (roles.homeDefenders || roles.nightLevels) &&
            readHomeLeader(number, roles) === undefined)
    )
        return undefined;
    return number;
}

/** Whether a bot `distance` from its post, null where it has none, stands
 *  away from it: the one rule the hold and the line both read. */
function isAwayFromPost(distance: number | null) {
    return distance === null || distance > siegePostReach;
}

/** One character the bench waits on, as `surveyPosts` hands it on: its
 *  player and bot number, where it stands, its post and how far from it,
 *  each null where it has none, and whether it stands away. */
interface PostVisit {
    player: Entity;
    bot: number;
    character: Entity;
    position: Readonly<GroundPosition>;
    post: Readonly<GroundPosition> | null;
    distance: number | null;
    isAway: boolean;
}

/** What `surveyPosts` reads: the bench's roles, and what it hands each
 *  character to. */
interface PostSurvey {
    roles: BenchRoles | undefined;
    visit: (visit: Readonly<PostVisit>) => void;
}

//  The record `surveyPosts` hands on, made at the first character it
//  visits and written over for each after.
let postVisit: PostVisit | undefined;

/** Hands `visit` each character the bench waits on, in one record the
 *  next character writes over. */
function surveyPosts(world: World, { roles, visit }: PostSurvey) {
    //  Made once a check, at the first bot that needs a post: every bot's
    //  post comes from the same list.
    let options: BotLanternOptions | undefined;
    readEach(world, controlledCharacters, ([, { position }], character) => {
        const player = findController(world, character);
        const bot = readPostBot(player, roles);
        if (!player || bot === undefined) return;
        const lantern =
            readBotLantern(
                world,
                player,
                (options ??= { roles, posts: readBotPosts(world) }),
            ) ?? null;
        const distance = lantern
            ? measureLength(position.x - lantern.x, position.z - lantern.z)
            : null;
        const each = (postVisit ??= {
            player,
            bot,
            character,
            position,
            post: lantern,
            distance,
            isAway: true,
        });
        each.player = player;
        each.bot = bot;
        each.character = character;
        each.position = position;
        each.post = lantern;
        each.distance = distance;
        each.isAway = isAwayFromPost(distance);
        visit(each);
    });
}

//  The check runs every tick of a waiting bench, so it counts into one
//  record and makes no list.
const manning: PostManningResult = { manned: 0, away: 0 };

function countManning({ isAway }: Readonly<PostVisit>) {
    if (isAway) manning.away++;
    else manning.manned++;
}

/** The bots the bench waits for, the Pine's apart: how many stand within
 *  reach of the post of their lantern as `readBotLantern` gives it, and
 *  how many stand away. The record is reused by the next call. */
export function readPostManning(
    world: World,
    roles?: BenchRoles,
): Readonly<PostManningResult> {
    manning.manned = 0;
    manning.away = 0;
    surveyPosts(world, { roles, visit: countManning });
    return manning;
}

/** The bots a held bell waits for, each named: those away from their
 *  posts, and those the room seats with no character. Read only when the
 *  bench prints its line. */
export function readAwayBots(world: World, roles?: BenchRoles) {
    const result: AwayBotsResult = { manned: 0, away: [], characterless: [] };
    const standing = new Set<Entity>();
    surveyPosts(world, {
        roles,
        visit: ({ player, bot, position, distance, isAway }) => {
            standing.add(player);
            if (!isAway) result.manned++;
            else
                result.away.push({
                    bot,
                    x: position.x,
                    z: position.z,
                    distance,
                });
        },
    });
    readCharacterless(world, { roles, standing, into: result.characterless });
    return result;
}

/** What `readCharacterless` reads: the bench's roles, the players whose
 *  characters the survey visited, and the list it adds to. */
interface CharacterlessRead {
    roles: BenchRoles | undefined;
    standing: ReadonlySet<Entity>;
    into: number[];
}

/** Adds to `into` the bot number of each bot the bench waits on that the
 *  room seats with no character. */
function readCharacterless(
    world: World,
    { roles, standing, into }: CharacterlessRead,
) {
    for (const player of readPlayers(world)) {
        const bot = standing.has(player)
            ? undefined
            : readPostBot(player, roles);
        if (bot !== undefined) into.push(bot);
    }
}

/** Seconds a held bell waits on its posts before the bench names the bots
 *  away from theirs, and between each naming after. */
const awayReportSeconds = 30;

/** A held bell's wait on its posts: the night it holds, when it began in
 *  the room's Unix seconds, the last `awayReportSeconds` interval whose
 *  line it printed, and whether the bench has stood the bots at their
 *  posts at the bound. */
export interface AwayWait {
    night: number;
    startedSeconds: number;
    lastInterval: number;
    isPlaced: boolean;
}

/** What a check of a held bell's wait does: the wait it keeps, none once
 *  the hold ends, and the seconds waited where it prints its line now. */
export interface AwayWaitResult {
    wait: AwayWait | undefined;
    waitedSeconds: number | undefined;
}

/** One check of a held bell's wait: the night, the room's Unix seconds,
 *  whether the bells are held for posts, and whether a home is still to
 *  ring. */
export interface AwayWaitCheck {
    night: number;
    nowSeconds: number;
    isHeld: boolean;
    isHomePending: boolean;
}

/** Steps `wait` on a check at `nowSeconds` of `night`. A wait lasts while
 *  the bells are held for posts with homes still to ring, whatever the
 *  clock skips between checks, and a new night starts a new one. Its
 *  lines fall due each `awayReportSeconds` from its start, so a late line
 *  never delays the next. */
export function stepAwayWait(
    wait: AwayWait | undefined,
    { night, nowSeconds, isHeld, isHomePending }: AwayWaitCheck,
): AwayWaitResult {
    if (!isHeld || !isHomePending)
        return { wait: undefined, waitedSeconds: undefined };
    if (!wait || wait.night !== night)
        return {
            wait: {
                night,
                startedSeconds: nowSeconds,
                lastInterval: 0,
                isPlaced: false,
            },
            waitedSeconds: undefined,
        };
    const waited = nowSeconds - wait.startedSeconds;
    const due = Math.floor(waited / awayReportSeconds);
    if (due <= wait.lastInterval) return { wait, waitedSeconds: undefined };
    return {
        wait: { ...wait, lastInterval: due },
        waitedSeconds: Math.round(waited),
    };
}

//  Each world's held bell's wait on its posts.
export const awayWaits = new WeakMap<World, AwayWait>();

/** A check of a held bell's wait, with the bench's roles and the posts
 *  it waits on, which its line names. */
interface AwayNote extends AwayWaitCheck {
    roles: BenchRoles | undefined;
    posts: number;
}

/** Names the bots a held bell waits for once it has waited
 *  `awayReportSeconds`, and again each `awayReportSeconds` after, so a run
 *  that never rings says which bot it waits for. */
export function noteAwayBots(
    world: World,
    { roles, posts, ...check }: AwayNote,
) {
    const { wait, waitedSeconds } = stepAwayWait(awayWaits.get(world), check);
    if (wait) awayWaits.set(world, wait);
    else awayWaits.delete(world);
    if (waitedSeconds !== undefined)
        console.info(
            describeAwayBots(
                { ...readAwayBots(world, roles), posts },
                waitedSeconds,
            ),
        );
}

/** The bench's line naming the bots a held bell waits for after
 *  `waitedSeconds` on its `posts`: each bot away with where it stands and
 *  how far from its post, each the room seats with no character, and how
 *  many the room does not hold yet. */
export function describeAwayBots(
    { manned, away, characterless, posts }: AwayBotsLine,
    waitedSeconds: number,
) {
    const missing = Math.max(
        0,
        posts - manned - away.length - characterless.length,
    );
    const bots = [
        ...away.map(
            ({ bot, x, z, distance }) =>
                `bot ${bot ?? "?"} at (${x.toFixed(1)}, ${z.toFixed(1)}), ${distance === null ? "with no post" : `${distance.toFixed(1)} m from its post`}`,
        ),
        ...characterless.map(
            (bot) => `bot ${bot ?? "?"} seated with no character`,
        ),
    ];
    if (missing > 0) bots.push(`${missing} not in the room`);
    return `BENCH_AWAY: the bells waited ${waitedSeconds} s on ${posts} posts, ${manned} manned: ${bots.join("; ")}.`;
}

/** Seconds a held bell waits on its posts before the bench stands each bot
 *  away from its post at it, on the first held tick at or past the bound
 *  and after that tick's away line: past the walk of every bot the
 *  fleet's rows have seen arrive. */
export const postWaitBoundSeconds = 120;

/** Whether `wait` has waited `postWaitBoundSeconds` at `nowSeconds`. */
export function isPostWaitOver(
    wait: Readonly<AwayWait> | undefined,
    nowSeconds: number,
) {
    return (
        wait !== undefined &&
        nowSeconds - wait.startedSeconds >= postWaitBoundSeconds
    );
}

/** A bot away from its post at the wait's bound: its bot number, where it
 *  stood, how far from its post, null where it has none, and whether the
 *  bench stood it clear at its post. */
export interface PlacedBot extends AwayBot {
    isPlaced: boolean;
}

/** What the bench did at the wait's bound: how many bots stood at their
 *  posts already, each bot away with whether it now stands at its post,
 *  and each the room seats with no character. */
export interface PlacedBots {
    manned: number;
    away: PlacedBot[];
    characterless: number[];
}

/** The bench's line at the wait's bound, with the posts it waits on. */
export interface PlacedBotsLine extends PlacedBots {
    posts: number;
}

/** Metres from its post the bench first tries for a bot it places, along
 *  the line to where the bot stood: beside the lantern rather than on it. */
const placedPostMetres = 1;
/** Metres from its post within which the bench stands a bot it places:
 *  the post's reach less a margin, so a bot stood at its edge reads
 *  manned. */
export const placedReachMetres = 2.75;

/** Where the bench may stand a bot round the post at `x`, `z`: the circle
 *  `placedPostMetres` out first, nearest the bot, then the disc within
 *  `placedReachMetres`. */
function readPlacedRegion({ x, z }: Readonly<GroundPosition>): LandingRegion {
    return {
        anyOf: [{ x, z, radius: placedReachMetres }],
        allOf: [],
        bands: [],
        clear: 0,
        edges: [{ x, z, radius: placedPostMetres }],
        areas: [{ x, z, from: 0, to: placedReachMetres }],
    };
}

/** Stands each bot away from its post on clear ground at it: the point
 *  `placedPostMetres` out on its side first, then the first clear point
 *  the disc's search finds. Answers what it did. A bot with no post, or with no clear
 *  ground at it, stays where it stood. */
function placeAwayBots(
    step: AuthoritativeStep,
    roles: BenchRoles | undefined,
): PlacedBots {
    const world = step.world;
    const result: PlacedBots = { manned: 0, away: [], characterless: [] };
    const standing = new Set<Entity>();
    const moves: {
        bot: PlacedBot;
        character: Entity;
        post: Readonly<GroundPosition>;
    }[] = [];
    surveyPosts(world, {
        roles,
        visit: ({
            player,
            bot,
            character,
            position,
            post,
            distance,
            isAway,
        }) => {
            standing.add(player);
            if (!isAway) {
                result.manned++;
                return;
            }
            const away: PlacedBot = {
                bot,
                x: position.x,
                z: position.z,
                distance,
                isPlaced: false,
            };
            result.away.push(away);
            if (post) moves.push({ bot: away, character, post });
        },
    });
    readCharacterless(world, { roles, standing, into: result.characterless });
    //  One at a time, so each landing keeps clear of the bots stood before.
    for (const { bot, character, post } of moves)
        bot.isPlaced = standInRegion(step, character, {
            region: readPlacedRegion(post),
            from: bot,
            isWhole: true,
        });
    return result;
}

/** At the wait's bound, stands each bot away from its post at it, once a
 *  wait, and names what it did. */
export function placeAtBound(
    step: AuthoritativeStep,
    { roles, posts }: { roles: BenchRoles | undefined; posts: number },
) {
    const world = step.world;
    const nowSeconds = readUnixSeconds(step);
    const wait = awayWaits.get(world);
    if (!wait || wait.isPlaced || !isPostWaitOver(wait, nowSeconds)) return;
    awayWaits.set(world, { ...wait, isPlaced: true });
    console.info(
        describePlacedBots(
            { ...placeAwayBots(step, roles), posts },
            Math.round(nowSeconds - wait.startedSeconds),
        ),
    );
}

/** The bench's line once the wait reached its bound after `waitedSeconds`:
 *  each bot it stood at its post, from where and how far, then each it
 *  left, with no post, with no clear ground at it, seated with no
 *  character or not in the room, which leave the row short. */
export function describePlacedBots(
    { manned, away, characterless, posts }: PlacedBotsLine,
    waitedSeconds: number,
) {
    const stood: string[] = [];
    const left: string[] = [];
    for (const { bot, x, z, distance, isPlaced } of away) {
        const from = `(${x.toFixed(1)}, ${z.toFixed(1)})`;
        if (isPlaced && distance !== null)
            stood.push(
                `bot ${bot} from ${from}, ${distance.toFixed(1)} m away`,
            );
        else
            left.push(
                distance === null
                    ? `bot ${bot} at ${from} with no post`
                    : `bot ${bot} at ${from}, ${distance.toFixed(1)} m from a post with no clear ground within ${placedReachMetres} m`,
            );
    }
    for (const bot of characterless)
        left.push(`bot ${bot} seated with no character`);
    const missing = Math.max(
        0,
        posts - manned - away.length - characterless.length,
    );
    if (missing > 0) left.push(`${missing} not in the room`);
    const opening = `BENCH_PLACED: the bells waited ${waitedSeconds} s on ${posts} posts, ${manned} manned; stood at their posts: ${stood.length > 0 ? stood.join("; ") : "none"}`;
    return left.length > 0
        ? `${opening}; left: ${left.join("; ")}, so the row is short.`
        : `${opening}.`;
}
