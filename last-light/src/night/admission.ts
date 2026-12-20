import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    Reach,
    ReadOnly,
    readEach,
    setTrait,
    spawn,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { isPineSiege } from "../pine/eventTrait";
import { BellWaitTrait, isWaitOffered } from "./bellWait";
import { NightCutTrait, readCutCap } from "./cutTrait";
import { readNightKnobs } from "./knobs";
import { isRunning, SiegeStage, SiegeTrait, type SiegeRecord } from "./siege";
import {
    readNightAliveCap,
    readPineAliveCap,
    type NightKnobs,
    type NightPlan,
} from "./table";

export { BellWaitTrait, findBellWait, isWaitOffered } from "./bellWait";

//  The limits a busy room applies: a wait at the bell, and a cut as the
//  Pine opens. A ring is admitted only while the room's planned peak fits
//  under its bound: every running home night's alive cap for the level and
//  list its bell fixed, the new night's for the list it would fix, and the
//  Pine's share from its bell until the event ends. A ring the bound
//  refuses waits at its bell, first come first served. When a place frees,
//  the wait at the head is offered it for `bellOfferSeconds`, and a
//  member's ring then starts the night with the list as it stands at that
//  press. The wait is the home's: it holds no ringer, difficulty or bag,
//  which the ring that starts the night brings. The Pine's first wave opens
//  as its gather ends whatever the room holds: where the running home
//  nights leave its share no room, each keeps a cut alive cap to its end,
//  `cutHomeNights`. From that wave to the event's end the Pine's fight
//  holds the bells: a ring queues and no place is offered. Pure counts over
//  the siege records, read once a step.

type HomeNightSize = Pick<NightPlan, "level" | "defenders">;

interface HomeNightAdmission extends HomeNightSize {
    heldPlaces: number;
}

/** Whether the proposed home night's alive cap fits beside the places already held. */
export function fitsHomeNight(
    { level, defenders, heldPlaces }: HomeNightAdmission,
    knobs: Pick<NightKnobs, "aliveBound" | "soloAlive" | "isAliveCut">,
) {
    return (
        heldPlaces + readNightAliveCap(level, defenders, knobs) <=
        knobs.aliveBound
    );
}

/** The alive caps running home nights holding `places` keep once the
 *  Pine's first wave opens with `room` places left for them: each times
 *  one common factor, `room` over their sum, rounded down and never under
 *  one, so their sum stays within `room` but for that floor. Null where
 *  they already fit or none runs, so nothing is cut. */
export function readCutCaps(places: readonly number[], room: number) {
    const held = places.reduce((sum, cap) => sum + cap, 0);
    if (places.length === 0 || held <= room) return null;
    //  Whole places over whole places, so an exact share never rounds a
    //  float's remainder down a place.
    const left = Math.max(room, 0);
    return places.map((cap) => Math.max(Math.floor((cap * left) / held), 1));
}

/** The alive cap for the level and roster its bell fixed, under the cut
 *  the Pine's first wave left it. */
function readNightPlaces(
    siege: Entity,
    { level, defenders, stage, aliveCap }: SiegeRecord,
    knobs: NightKnobs,
) {
    const planned = readNightAliveCap(level, defenders, knobs);
    // The Play tools can change the solo cap for the next wave. An open
    // wave keeps its cap until it clears.
    return readCutCap(
        siege,
        stage === SiegeStage.Wave ? Math.max(planned, aliveCap) : planned,
    );
}

const sieges = createQuery(ReadOnly(SiegeTrait));

/** The places held by running home nights, a running Pine event, and the
 *  Play tools' stand-in. */
export function readHeldPlaces(world: World, knobs = readNightKnobs(world)) {
    let held = knobs.boundFill;
    readEach(world, sieges, ([record], siege) => {
        if (!isRunning(siege)) return;
        held += isPineSiege(siege)
            ? readPineAliveCap(knobs)
            : readNightPlaces(siege, record, knobs);
    });
    return held;
}

/** Whether a new night of this level and roster fits under the room's
 *  bound beside the places held now. The knobs' ranges keep the Pine's
 *  largest share and a full night under the lowest bound, so a ring in a
 *  room with no other night never waits on a place that cannot free. */
export function isNightAdmitted(world: World, night: HomeNightSize) {
    const knobs = readNightKnobs(world);
    return fitsHomeNight(
        { ...night, heldPlaces: readHeldPlaces(world, knobs) },
        knobs,
    );
}

/** Cuts every running home night's alive cap by `readCutCaps` where the
 *  places they hold leave the Pine's share no room under the bound, as
 *  the Pine's first wave opens. A cut night keeps its cap to its end, and
 *  an open wave takes it at once: no creature goes, and the stream holds
 *  its next release until its count is under the cap. A second cut never
 *  raises a cap. The Play tools' stand-in is never cut, and its places
 *  come off the room left first. */
export function cutHomeNights(step: AuthoritativeStep) {
    const world = step.world;
    const knobs = readNightKnobs(world);
    const homes: { siege: Entity; places: number }[] = [];
    readEach(world, sieges, ([record], siege) => {
        if (isRunning(siege) && !isPineSiege(siege))
            homes.push({
                siege,
                places: readNightPlaces(siege, record, knobs),
            });
    });
    if (homes.length === 0) return;
    const caps = readCutCaps(
        homes.map(({ places }) => places),
        knobs.aliveBound - readPineAliveCap(knobs) - knobs.boundFill,
    );
    if (!caps) return;
    for (const [index, { siege }] of homes.entries()) {
        const cap = Math.min(
            caps[index],
            siege.get(NightCutTrait)?.aliveCap ?? Infinity,
        );
        addOrSetTrait(step, siege, NightCutTrait, { aliveCap: cap });
        const record = siege.get(SiegeTrait);
        if (record?.stage === SiegeStage.Wave && record.aliveCap > cap)
            setTrait(step, siege, SiegeTrait, {
                ...record,
                aliveCap: cap,
                eliteCap: Math.min(record.eliteCap, cap),
            });
    }
}

/** A wait's turn, the room's alone: its place in the queue, held beside a
 *  home's `BellWaitTrait`. */
export const BellTurnTrait = defineTrait(
    "nightBellTurn",
    { turn: 0 },
    { reach: Reach.Authority },
);

/** One wait as the queue's step reads it. */
export interface QueuedBell<Wait> {
    wait: Wait;
    /** Unique, and later for a later place in the queue. */
    turn: number;
    isMissed: boolean;
    offeredUntilSeconds: number;
    /** Whether the home can still ring: its lantern lit, no night of it
     *  running, and a member in the room. */
    isStanding: boolean;
}

/** One wait as the queue's step leaves it, in the order the waits are
 *  offered a place. */
export type SteppedBell<Wait> = Omit<QueuedBell<Wait>, "isStanding"> & {
    ahead: number;
};

/** The queue of `bells` a step later. A wait that stands no more goes. One
 *  offer stands at a time: while it is held, nothing else is offered, and
 *  one that lapsed marks its wait missed and puts it behind every wait
 *  that stands. Then the head is offered a place where `fits` says its
 *  list fits, so a small night never passes a large one. While
 *  `isHeld`, the Pine's fight holds the bells: nothing is offered, and a
 *  standing offer lapses with its turn kept and no miss marked. */
export function stepBellQueue<Wait>(
    bells: readonly QueuedBell<Wait>[],
    {
        nowSeconds,
        offerSeconds,
        fits,
        isHeld = false,
    }: {
        nowSeconds: number;
        offerSeconds: number;
        fits: (wait: Wait) => boolean;
        isHeld?: boolean;
    },
): { queue: SteppedBell<Wait>[]; dropped: Wait[] } {
    const dropped = bells.filter((bell) => !bell.isStanding);
    let last = Math.max(...bells.map((bell) => bell.turn), 0);
    let isOfferHeld = false;
    const standing = bells
        .filter((bell) => bell.isStanding)
        .map((bell) => {
            if (bell.offeredUntilSeconds < 0) return { ...bell };
            if (isHeld) return { ...bell, offeredUntilSeconds: -1 };
            if (!isOfferHeld && isWaitOffered(bell, nowSeconds)) {
                isOfferHeld = true;
                return { ...bell };
            }
            last++;
            return {
                ...bell,
                turn: last,
                offeredUntilSeconds: -1,
                isMissed: true,
            };
        })
        .sort((a, b) => a.turn - b.turn);
    const [head] = standing;
    if (!isHeld && !isOfferHeld && head && fits(head.wait))
        head.offeredUntilSeconds = nowSeconds + offerSeconds;
    return {
        queue: standing.map(
            ({ wait, turn, isMissed, offeredUntilSeconds }, ahead) => ({
                wait,
                turn,
                isMissed,
                offeredUntilSeconds,
                ahead,
            }),
        ),
        dropped: dropped.map(({ wait }) => wait),
    };
}

/** What a ring does at a bell that takes it. */
export enum RingAnswer {
    /** Starts the night. */
    Start = "start",
    /** Queues the home's wait. */
    Queue = "queue",
    /** Refused, before its pick, its bag or the day is read: the home
     *  already waits its turn. */
    Waiting = "waiting",
    /** Refused: the night no longer fits. The offer keeps its deadline. */
    NoRoom = "no-room",
}

/** The answer to a ring at a home with no wait, or one whose wait
 *  `isOffered` a place, where `isQueueEmpty` of every wait and the list
 *  `fits` the bound. While `isHeld`, the Pine's fight holds the bells and
 *  every ring queues. */
export function readRingAnswer({
    isOffered,
    isQueueEmpty,
    fits,
    isHeld = false,
}: {
    isOffered: boolean;
    isQueueEmpty: boolean;
    fits: boolean;
    isHeld?: boolean;
}): Exclude<RingAnswer, RingAnswer.Waiting> {
    if (isHeld) return RingAnswer.Queue;
    if (isOffered) return fits ? RingAnswer.Start : RingAnswer.NoRoom;
    return isQueueEmpty && fits ? RingAnswer.Start : RingAnswer.Queue;
}

const turns = createQuery(ReadOnly(BellTurnTrait));

/** Whether any ring waits on the room. */
export const hasBellWaits = (world: World) =>
    world.queryFirst(turns) !== undefined;

/** Every wait on the room, as the queue's step reads it, where
 *  `isStanding` says whether a home's wait can still ring. */
export function readBellQueue(
    world: World,
    isStanding: (wait: TraitRecord<typeof BellWaitTrait>) => boolean,
): QueuedBell<Entity>[] {
    const queue: QueuedBell<Entity>[] = [];
    readEach(world, turns, ([{ turn }], entity) => {
        const wait = entity.get(BellWaitTrait);
        if (!wait) return;
        queue.push({
            wait: entity,
            turn,
            isMissed: wait.isMissed,
            offeredUntilSeconds: wait.offeredUntilSeconds,
            isStanding: isStanding(wait),
        });
    });
    return queue;
}

/** Writes the queue's step on `entity`, where it changed. */
export function writeBellStep(
    step: AuthoritativeStep,
    { wait: entity, ...next }: SteppedBell<Entity>,
) {
    const wait = entity.get(BellWaitTrait);
    const turn = entity.get(BellTurnTrait);
    if (
        wait &&
        (wait.ahead !== next.ahead ||
            wait.isMissed !== next.isMissed ||
            wait.offeredUntilSeconds !== next.offeredUntilSeconds)
    )
        setTrait(step, entity, BellWaitTrait, {
            ...wait,
            ahead: next.ahead,
            isMissed: next.isMissed,
            offeredUntilSeconds: next.offeredUntilSeconds,
        });
    if (turn && turn.turn !== next.turn)
        setTrait(step, entity, BellTurnTrait, { turn: next.turn });
}

/** The waits on the room, and the latest turn among them. */
function countTurns(world: World) {
    let ahead = 0;
    let last = 0;
    readEach(world, turns, ([{ turn }]) => {
        ahead++;
        last = Math.max(last, turn);
    });
    return { ahead, last };
}

/** What a ring the bound refused queues: its lantern, and its place. */
export interface BellWaitOptions {
    lantern: Entity;
    position: readonly [number, number, number];
}

/** Queues a ring the bound refused at its bell, behind every ring waiting
 *  before it. */
export function queueBellRing(
    step: AuthoritativeStep,
    { lantern, position }: BellWaitOptions,
) {
    const { ahead, last } = countTurns(step.world);
    return spawn(step, {
        position: [...position],
        traits: [
            BellWaitTrait({ lantern, ahead }),
            BellTurnTrait({ turn: last + 1 }),
        ],
    });
}
