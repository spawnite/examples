import { CommandRefusal, CommandStatus } from "@spawnite/engine/core";
import { defaultKeptSettings, type KeptSettings } from "./playerSettings";

/** The shortest time between two sends: a change goes at once, and a
 *  dragged slider's latest set at most this often after it, so a move to
 *  another room, which replaces the page, loses at most this much of a
 *  drag. */
export const keepEverySeconds = 0.25;

/** The first wait before sending a set again after a refusal that may
 *  pass, doubled after each try up to `keepLongestRetrySeconds`. */
export const keepRetrySeconds = 0.5;
const keepLongestRetrySeconds = 16;

/** How a room answered one send of the settings. */
export enum KeepOutcome {
    /** The room took the set. */
    Taken,
    /** Refused for now, or lost with the room: the set may go again. */
    Again,
    /** Refused for a reason sending again cannot cure. */
    Stop,
}

/** Engine refusals of a send of the settings that may pass: the rate,
 *  too many unanswered commands, a queue that waited too long and a full
 *  world. */
const passingRefusals: readonly string[] = [
    CommandRefusal.TooFast,
    CommandRefusal.TooMany,
    CommandRefusal.TimedOut,
    CommandRefusal.WorldFull,
];

/** How a room answered a send of the settings, from the command's result:
 *  a refusal that may pass, or an answer the page lost with the room,
 *  sends again, and any other refusal stops. Whether the player hears of a
 *  stop: not of `player-left`, since the next seat's first copy takes the
 *  stores. */
export function readKeepOutcome(result: {
    readonly status: CommandStatus;
    readonly reason?: string;
}): { outcome: KeepOutcome; isTold: boolean } {
    if (result.status === CommandStatus.Accepted)
        return { outcome: KeepOutcome.Taken, isTold: false };
    const reason = result.reason ?? "";
    if (
        result.status === CommandStatus.Unknown ||
        passingRefusals.includes(reason)
    )
        return { outcome: KeepOutcome.Again, isTold: false };
    return {
        outcome: KeepOutcome.Stop,
        isTold: reason !== CommandRefusal.PlayerLeft,
    };
}

const keys = Object.keys(defaultKeptSettings) as (keyof KeptSettings)[];

/** Whether `a` and `b` hold the same settings. */
function isSameSettings(a: KeptSettings, b: KeptSettings) {
    return keys.every((key) => a[key] === b[key]);
}

/** How a room answered one send, and what tells the player of a refusal
 *  sending again cannot cure, which the follower calls only for the seat
 *  the player holds now. */
export interface KeepAnswer {
    outcome: KeepOutcome;
    tell?: () => void;
}

/** Sends the whole set to one room, and says how the room answered. */
export type KeptSettingsSend = (settings: KeptSettings) => Promise<KeepAnswer>;

/** One room the page is in, and its one queue of sends. */
interface KeptSettingsRoom {
    send: KeptSettingsSend;
    /** Whether the player's copy has come and not left. */
    isIn: boolean;
    /** The seat the player's copy belongs to, such as the player's entity:
     *  a copy from another seat is a first copy again. */
    seat: unknown;
    /** Whether the stores are due to go to the room. */
    isDue: boolean;
    /** How many sends wait on their answers. */
    sending: number;
    /** The wait before a retry, and the timer it runs on. */
    retrySeconds: number;
    retry: ReturnType<typeof setTimeout> | undefined;
}

/** The page's side of the player's kept settings, for the page's whole
 *  life. The player's record is the truth once, at the first copy the page
 *  hears, which goes into the stores with any change the player made
 *  before it. From then on the stores are: a change sends the whole set
 *  at once and then at most every `keepEverySeconds`, and each room the
 *  page joins later takes the stores where its copy differs. Only the
 *  player's own sends change the room's copy after a join, so a later copy
 *  never moves the stores, and no send waits on its echo.
 *
 *  Each room holds one send at a time. A newer set waits for its answer,
 *  and a refusal that may pass sends the stores again, slower each time,
 *  so no two sends overlap and the command's credit holds.
 *
 *  - `changed` takes the stores after each change.
 *  - `join` links a room the page is in, and returns its `heard` for each
 *    copy of the player's settings with the seat it belongs to, `lost`
 *    for a copy that left, and `leave`.
 *  - `flush` sends a set still to send at once, past the queue, as the
 *    page goes away. */
export function followKeptSettings({
    initial,
    apply,
}: {
    initial: KeptSettings;
    apply: (settings: KeptSettings) => void;
}) {
    //  The stores as the follower last saw them.
    let stores = { ...initial };
    //  Whether the first copy has come, and before it the settings the
    //  player changed.
    let isTaken = false;
    const early: Partial<KeptSettings> = {};
    //  Whether `apply` is writing the stores, whose notices are its own.
    let isApplying = false;
    //  The wait between two changes' sends, and whether a change came
    //  during it.
    let cooling: ReturnType<typeof setTimeout> | undefined;
    let isWaiting = false;
    const rooms = new Set<KeptSettingsRoom>();

    /** Sends the stores to `room` if they are due and nothing holds it. */
    /** Sends the stores to `room` now, and acts on its answer. */
    const deliver = (room: KeptSettingsRoom) => {
        const { seat } = room;
        room.isDue = false;
        room.sending += 1;
        void room.send({ ...stores }).then(({ outcome, tell }) => {
            room.sending -= 1;
            //  An answer for a room the player left, or a copy that left,
            //  starts nothing: the next first copy takes the stores. One
            //  for another seat only frees the queue for the new seat's.
            if (!rooms.has(room) || !room.isIn) return;
            if (room.seat !== seat) {
                pump(room);
                return;
            }
            if (outcome === KeepOutcome.Again) {
                //  The stores go again, newer or not, after the wait.
                room.isDue = true;
                if (room.retry) return;
                room.retry = setTimeout(() => {
                    room.retry = undefined;
                    pump(room);
                }, room.retrySeconds * 1000);
                room.retrySeconds = Math.min(
                    room.retrySeconds * 2,
                    keepLongestRetrySeconds,
                );
                return;
            }
            if (outcome === KeepOutcome.Stop) tell?.();
            room.retrySeconds = keepRetrySeconds;
            pump(room);
        });
    };
    /** Sends the stores to `room` if they are due and nothing holds it. */
    const pump = (room: KeptSettingsRoom) => {
        if (!room.isIn || !room.isDue || room.sending > 0 || room.retry) return;
        deliver(room);
    };
    const sendAll = () => {
        isWaiting = false;
        for (const room of rooms) {
            room.isDue = true;
            pump(room);
        }
    };
    const cool = () => {
        cooling = setTimeout(() => {
            cooling = undefined;
            if (!isWaiting) return;
            sendAll();
            cool();
        }, keepEverySeconds * 1000);
    };

    return {
        changed(current: KeptSettings) {
            if (isApplying) return;
            const changed = keys.filter((key) => current[key] !== stores[key]);
            stores = { ...current };
            if (changed.length === 0) return;
            if (!isTaken) {
                for (const key of changed)
                    Object.assign(early, { [key]: current[key] });
                return;
            }
            if (cooling) {
                isWaiting = true;
                return;
            }
            sendAll();
            cool();
        },
        join(send: KeptSettingsSend) {
            const room: KeptSettingsRoom = {
                send,
                isIn: false,
                seat: undefined,
                isDue: false,
                sending: 0,
                retrySeconds: keepRetrySeconds,
                retry: undefined,
            };
            rooms.add(room);
            return {
                heard(copy: KeptSettings, seat?: unknown) {
                    if (!rooms.has(room)) return;
                    //  A copy from another seat, as a rejoin onto a new seat
                    //  in one frame, is a first copy again.
                    if (room.isIn && room.seat === seat) return;
                    clearTimeout(room.retry);
                    room.retry = undefined;
                    room.retrySeconds = keepRetrySeconds;
                    room.isIn = true;
                    room.seat = seat;
                    if (!isTaken) {
                        isTaken = true;
                        const shown = { ...copy, ...early };
                        if (!isSameSettings(shown, stores)) {
                            stores = shown;
                            isApplying = true;
                            try {
                                apply(shown);
                            } finally {
                                isApplying = false;
                            }
                        }
                    }
                    //  A send still unanswered may yet land after this copy,
                    //  as the engine replays a held seat's commands, so the
                    //  stores go again once it settles.
                    if (room.sending > 0 || !isSameSettings(copy, stores))
                        room.isDue = true;
                    pump(room);
                },
                lost() {
                    room.isIn = false;
                    room.isDue = false;
                    clearTimeout(room.retry);
                    room.retry = undefined;
                    room.retrySeconds = keepRetrySeconds;
                },
                leave() {
                    room.isIn = false;
                    clearTimeout(room.retry);
                    rooms.delete(room);
                },
            };
        },
        flush() {
            const isChanged = isWaiting;
            isWaiting = false;
            //  The page is going away, so a set still to send goes past
            //  each room's queue, once: the command's burst holds it. A
            //  page that comes back acts on its answer as on any other.
            for (const room of rooms)
                if (room.isIn && (isChanged || room.isDue)) deliver(room);
        },
    };
}
