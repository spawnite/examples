import {
    addOrSetTrait,
    addTrait,
    createQuery,
    defineEvent,
    defineSave,
    defineTrait,
    emitEvent,
    findCharacter,
    findCharacterPlayer,
    InteractedEvent,
    InteractTrait,
    isWithinInteractReach,
    measureLength,
    Reach,
    readEvents,
    readPlayerId,
    readUnixSeconds,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { gameValley } from "../lantern/valley";
import { NightPhase, readNightClock, readSecondsToBell } from "../night/clock";
import { readGroundHeight } from "../night/ground";
import type { BoardColumn } from "../board/rules";
import { pineYardSpot } from "./bossRules";
import {
    BellRefusal,
    judgeRing,
    PineEnd,
    readRestFrom,
    readRingerWait,
} from "./rules";

//  The Pine's bell at its post by the trunk: the rests it keeps through a
//  restart, each ringer's wait, and what a running event leaves for a
//  restart's settle, in the world's record (N3-01, K-4, B-11, M-7, M-41).

/** Each counted player's activity in a running event: one bit for each
 *  30 s window from the first wave, as the night ledger keeps a defender's
 *  waves. */
export interface PineActivity {
    windows: number;
}

/** A running event as the world's record keeps it: the timed waves it
 *  cleared and each player's windows, what a restart's settle and the
 *  Pine's pay read, and nothing else. */
export interface PineEventRecord {
    wavesDone: number;
    /** The 30 s window, from 0 at the first wave, the event stood in when
     *  the record was last kept; -1 while the world gathers. A restart
     *  counts against it. */
    window: number;
    activity: Record<string, PineActivity>;
}

/** A win's leader in one column, as the mark keeps them: the account,
 *  so a later sweep can find the line, and the name as last seen, since
 *  a page cannot name a player who is away. */
export interface MarkLeader {
    column: BoardColumn;
    account: string;
    name: string;
}

/** The win's mark at the plaza (M-6): the world's count of wins, the Unix
 *  second of the last, and that win's leader in each column. A loss
 *  changes nothing on it. */
export interface PineMark {
    wins: number;
    /** Unix seconds of the last win, or -1 before the first. */
    lastWinAtSeconds: number;
    leaders: MarkLeader[];
}

/** The most characters of a name the mark keeps. */
export const markNameLength = 32;

/** A world's mark before its first win. */
const noMark = (): PineMark => ({ wins: 0, lastWinAtSeconds: -1, leaders: [] });

/** A counted player's settlement the room could not pay, the player away
 *  at the end: what the cache reads once the player is back, within 20
 *  hours of the end. */
export interface OwedCache {
    /** Unix seconds the event ended at, whose 20 hours the cache reads. */
    atSeconds: number;
    end: PineEnd;
    wavesDone: number;
    /** The player's windows of activity, one bit a window. */
    windows: number;
    /** The window the boss arrived in, or -1 before it arrived. */
    bossWindow: number;
    /** The player's own lantern level at the event, whose tier pays. */
    level: number;
}

/** The bell's record, on the room alone. */
export interface PineBellRecord {
    /** Unix seconds the bell rings again from. */
    restEndsAtSeconds: number;
    /** Each player who rang, by account, and the Unix seconds they may
     *  ring again at; past entries are dropped at each write. */
    ringAgainAtSeconds: Record<string, number>;
    /** The event running now, or null. */
    event: PineEventRecord | null;
    mark: PineMark;
    /** Each away counted player's settlements by account, one an event,
     *  oldest first. */
    owed: Record<string, OwedCache[]>;
}

/** On the Pine's post: the bell's record. A new world's post is spawned
 *  with its first rest (K-4). */
export const PineBellTrait = defineTrait(
    "pineBell",
    (): PineBellRecord => ({
        restEndsAtSeconds: 0,
        ringAgainAtSeconds: {},
        event: null,
        mark: noMark(),
        owed: {},
    }),
    { reach: Reach.Authority, types: { restEndsAtSeconds: "float64" } },
);

/** The bell's record in the world's, so a restart keeps each rest and
 *  settles an event it met running. The game lists it on `defineGame`'s
 *  `worldSaves`, under `pineBell`. */
export const pineBellSave = defineSave({
    scopes: ["world"],
    each: PineBellTrait,
    version: 2,
    migrations: {
        //  Version 1 kept no mark and owed nothing: the world has won
        //  nothing and paid no cache yet.
        2: (fields: object) => ({ ...fields, mark: noMark(), owed: {} }),
    },
});

/** On the Pine's post, every page's: the Unix seconds the bell rings again
 *  from, which its prompt and the status block read. */
export const PinePostTrait = defineTrait("pinePost", {
    restEndsAtSeconds: 0,
});

/** Metres from the Pine's trunk its post stands, on the spawn's side, and
 *  the reach a player rings it from. Estimates for the play check. The post
 *  stands past the Warden's body where it strikes the tree, so it never
 *  runs through it. */
export const pinePost = { fromTrunk: pineYardSpot, reach: 3 } as const;

/** The post's prompt while the bell rings, and while it rests, each
 *  saying what a ring does, since the post is a newcomer's first sight of
 *  the event. */
export const ringPrompt =
    "Ring the Pine's bell: call everyone to defend the tree";
export const restingPrompt =
    "The Pine's bell rests. It calls everyone to defend the tree";

/** The bell's answer to a press it refused, to the presser alone. */
export const PineBellAnsweredEvent = defineEvent("pineBellAnswered", () => ({
    refusal: BellRefusal.Resting as BellRefusal,
    /** Unix seconds the refusal ends at, 0 where it ends with the event. */
    endsAtSeconds: 0,
    /** The next dusk on a daylight reply, in Unix seconds. */
    duskAtSeconds: 0,
}));

const posts = createQuery(PineBellTrait);

/** The Pine's post, or undefined before the room stood it. On the room. */
export const findPinePost = (world: World): Entity | undefined =>
    world.queryFirst(posts);

/** Where the post stands. */
export function readPostSpot(world: World) {
    const x = gameValley.pine.x;
    const z = gameValley.pine.z + pinePost.fromTrunk;
    return { x, y: readGroundHeight(world, x, z), z };
}

/** Stands the Pine's post where the world holds none: a new world's,
 *  resting through its first minutes. One a restart brought back keeps
 *  its record, stands where the page draws the post, and takes its press
 *  and its page's trait again. */
export function standPinePost(step: AuthoritativeStep): Entity {
    const kept = findPinePost(step.world);
    if (kept) {
        if (!kept.has(PinePostTrait)) {
            //  The save leaves the page's trait out, so this is a post a
            //  restart brought back: on every load it stands where the page
            //  draws the post, which moves one a world saved before the
            //  post moved off its old spot (test/pine/event.test.ts).
            teleport(step, kept, { position: readPostSpot(step.world) });
            dressPost(step, kept);
        }
        return kept;
    }
    const spot = readPostSpot(step.world);
    const post = spawn(step, {
        position: [spot.x, spot.y, spot.z],
        traits: [
            PineBellTrait({
                restEndsAtSeconds: readRestFrom(
                    PineEnd.NewWorld,
                    readUnixSeconds(step),
                ),
                ringAgainAtSeconds: {},
                event: null,
                mark: noMark(),
                owed: {},
            }),
        ],
    });
    dressPost(step, post);
    return post;
}

/** Gives `post` its page's trait and its press. */
function dressPost(step: AuthoritativeStep, post: Entity) {
    const record = post.get(PineBellTrait);
    addOrSetTrait(step, post, PinePostTrait, {
        restEndsAtSeconds: record?.restEndsAtSeconds ?? 0,
    });
    if (!post.has(InteractTrait))
        addTrait(step, post, InteractTrait, {
            prompt: ringPrompt,
            radius: pinePost.reach,
        });
}

/** Writes `record` as the bell's, dropping each ringer's wait that has
 *  passed, and the rest every page reads beside it. */
export function writeBell(
    step: AuthoritativeStep,
    post: Entity,
    record: DeepReadonly<PineBellRecord>,
) {
    const now = readUnixSeconds(step);
    const ringAgainAtSeconds: Record<string, number> = {};
    for (const [account, atSeconds] of Object.entries(
        record.ringAgainAtSeconds,
    ))
        if (atSeconds > now) ringAgainAtSeconds[account] = atSeconds;
    setTrait(step, post, PineBellTrait, {
        restEndsAtSeconds: record.restEndsAtSeconds,
        ringAgainAtSeconds,
        event: record.event && {
            wavesDone: record.event.wavesDone,
            window: record.event.window,
            activity: { ...record.event.activity },
        },
        mark: {
            wins: record.mark.wins,
            lastWinAtSeconds: record.mark.lastWinAtSeconds,
            leaders: record.mark.leaders.map((leader) => ({
                ...leader,
                name: leader.name.slice(0, markNameLength),
            })),
        },
        owed: copyOwed(record.owed),
    });
    if (post.get(PinePostTrait)?.restEndsAtSeconds !== record.restEndsAtSeconds)
        setTrait(step, post, PinePostTrait, {
            restEndsAtSeconds: record.restEndsAtSeconds,
        });
}

/** `owed` as plain copies, to write again. */
export const copyOwed = (
    owed: Readonly<Record<string, readonly Readonly<OwedCache>[]>>,
): Record<string, OwedCache[]> => {
    const copy: Record<string, OwedCache[]> = {};
    for (const account in owed)
        copy[account] = owed[account].map((each) => ({ ...each }));
    return copy;
};

/** Keeps the post's prompt to the bell's state: rung while it rests or an
 *  event runs, it answers with a refusal. */
export function keepPostPrompt(
    step: AuthoritativeStep,
    post: Entity,
    isRunning: boolean,
) {
    const isResting =
        isRunning ||
        readUnixSeconds(step) <
            (post.get(PinePostTrait)?.restEndsAtSeconds ?? 0);
    const prompt = isResting ? restingPrompt : ringPrompt;
    const interact = post.get(InteractTrait);
    if (interact && interact.prompt !== prompt)
        setTrait(step, post, InteractTrait, { prompt });
}

/** Whether `x`, `z` stands in the plaza round the Pine. */
export const isInPlaza = (x: number, z: number) =>
    measureLength(x - gameValley.pine.x, z - gameValley.pine.z) <=
    gameValley.plazaRadius;

/** Whether `player`'s character stands in the plaza. */
export function isPlayerInPlaza(world: World, player: PlayerEntity) {
    const feet = findCharacter(world, player)?.get(TransformTrait)?.position;
    return feet ? isInPlaza(feet.x, feet.z) : false;
}

/** The players who pressed the post this step and whose ring the bell
 *  takes, each refused press answered to its presser. `isRunning` says
 *  whether an event runs now. Returns the first ringer, or null. */
export function takeRings(
    step: AuthoritativeStep,
    post: Entity,
    isRunning: boolean,
): PlayerEntity | null {
    for (const { entity, record: press } of readEvents(step, InteractedEvent)) {
        if (entity !== post || !press.by) continue;
        if (!isWithinInteractReach(step.world, post, press.by)) continue;
        const player = findCharacterPlayer(step.world, press.by);
        const bell = post.get(PineBellTrait);
        if (!player || !bell) continue;
        const account = readPlayerId(player);
        const nowSeconds = readUnixSeconds(step);
        const clock = readNightClock(step.world);
        const isOpen =
            clock?.phase === NightPhase.Dusk ||
            clock?.phase === NightPhase.Night;
        const duskAtSeconds =
            !isOpen && clock ? nowSeconds + readSecondsToBell(clock) : 0;
        const refusal =
            judgeRing({
                nowSeconds,
                restEndsAtSeconds: bell.restEndsAtSeconds,
                ringAgainAtSeconds: bell.ringAgainAtSeconds,
                account,
                isInPlaza: isPlayerInPlaza(step.world, player),
                isRunning,
            }) ?? (isOpen ? null : BellRefusal.Day);
        if (refusal === null) return player;
        emitEvent(
            step,
            PineBellAnsweredEvent,
            {
                refusal,
                endsAtSeconds:
                    refusal === BellRefusal.Resting
                        ? bell.restEndsAtSeconds
                        : refusal === BellRefusal.RingerWaiting
                          ? (bell.ringAgainAtSeconds[account] ?? 0)
                          : refusal === BellRefusal.Day
                            ? duskAtSeconds
                            : 0,
                duskAtSeconds,
            },
            { entity: post, to: player },
        );
    }
    return null;
}

/** The bell's record once `account` rang at Unix second `nowSeconds`: its
 *  ringer waits, and the event's record starts empty. */
export function ringBell(
    step: AuthoritativeStep,
    post: Entity,
    account: string,
) {
    const bell = post.get(PineBellTrait);
    if (!bell) return;
    writeBell(step, post, {
        restEndsAtSeconds: bell.restEndsAtSeconds,
        ringAgainAtSeconds: {
            ...bell.ringAgainAtSeconds,
            [account]: readRingerWait(readUnixSeconds(step)),
        },
        event: { wavesDone: 0, window: -1, activity: {} },
        mark: bell.mark,
        owed: bell.owed,
    });
}

/** Rests the bell after `end`, and clears the running event's record. */
export function restBell(step: AuthoritativeStep, post: Entity, end: PineEnd) {
    const bell = post.get(PineBellTrait);
    if (!bell) return;
    writeBell(step, post, {
        restEndsAtSeconds: readRestFrom(end, readUnixSeconds(step)),
        ringAgainAtSeconds: { ...bell.ringAgainAtSeconds },
        event: null,
        mark: bell.mark,
        owed: bell.owed,
    });
}

/** Keeps a running event's cleared waves and windows in the bell's record,
 *  where they differ from what it holds. */
export function keepEventRecord(
    step: AuthoritativeStep,
    post: Entity,
    event: PineEventRecord,
) {
    const bell = post.get(PineBellTrait);
    if (!bell?.event) return;
    if (
        bell.event.wavesDone === event.wavesDone &&
        bell.event.window === event.window &&
        isSameActivity(bell.event.activity, event.activity)
    )
        return;
    writeBell(step, post, { ...bell, event });
}

function isSameActivity(
    first: Readonly<Record<string, PineActivity>>,
    second: Readonly<Record<string, PineActivity>>,
) {
    const firstKeys = Object.keys(first);
    if (firstKeys.length !== Object.keys(second).length) return false;
    return firstKeys.every(
        (account) => first[account].windows === second[account]?.windows,
    );
}
