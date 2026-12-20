// @vitest-environment node
import { CommandRefusal, CommandStatus } from "@spawnite/engine/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FlipMode } from "../../src/car/flipAssist";
import { PracticeHintMode } from "../../src/settings/controlSettings";
import {
    followKeptSettings,
    keepEverySeconds,
    KeepOutcome,
    readKeepOutcome,
} from "../../src/settings/keptSettings";
import {
    defaultKeptSettings,
    type KeptSettings,
} from "../../src/settings/playerSettings";

//  The player's record is the truth once, at the first copy the page
//  hears. From then on the page's stores are: a change sends the whole set
//  at once and then at most every quarter second, and each room the page
//  joins later takes the stores if its copy differs. A later copy never
//  moves the stores.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const every = keepEverySeconds * 1000;

const record: KeptSettings = {
    ...defaultKeptSettings,
    distance: 4.2,
    flipMode: FlipMode.Manual,
    practiceHintMode: PracticeHintMode.Always,
    isPracticeLandingGuide: true,
};

/** A page whose stores start at the defaults, with what its follower
 *  applies recorded, and a room it can join whose sends are recorded and
 *  answered by `answer`. */
function follow() {
    const applied: KeptSettings[] = [];
    let stores = { ...defaultKeptSettings };
    const follower = followKeptSettings({
        initial: stores,
        apply: (settings) => {
            applied.push(settings);
            stores = { ...settings };
        },
    });
    /** A room the page joins, its sends, how it answers each, and the
     *  most sends it ever held unanswered at once. */
    const join = (
        answer: () => KeepOutcome | Promise<KeepOutcome> = () =>
            KeepOutcome.Taken,
    ) => {
        const sent: KeptSettings[] = [];
        const held = { now: 0, most: 0 };
        const told: KeptSettings[] = [];
        const room = follower.join(async (settings) => {
            sent.push(settings);
            held.now += 1;
            held.most = Math.max(held.most, held.now);
            try {
                return {
                    outcome: await answer(),
                    tell: () => told.push(settings),
                };
            } finally {
                held.now -= 1;
            }
        });
        return { room, sent, held, told };
    };
    /** The player changes `changes` on the Settings panel. */
    const change = (changes: Partial<KeptSettings>) => {
        stores = { ...stores, ...changes };
        follower.changed(stores);
    };
    return { follower, applied, join, change, readStores: () => stores };
}

it("puts the first copy into the stores, and sends nothing back for it", () => {
    const { follower, applied, join, readStores } = follow();
    const { room, sent } = join();
    room.heard(record);
    expect(applied).toEqual([record]);
    follower.changed(readStores());
    vi.advanceTimersByTime(every * 4);
    expect(sent).toEqual([]);
});

it("sends a change at once, so a move right after it keeps it, and a drag's latest set at most every quarter second", async () => {
    const { join, change } = follow();
    const { room, sent } = join();
    room.heard(record);
    change({ height: 1.5 });
    expect(sent).toEqual([{ ...record, height: 1.5 }]);
    change({ height: 1.6 });
    change({ height: 1.7 });
    await vi.advanceTimersByTimeAsync(every - 1);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual([
        { ...record, height: 1.5 },
        { ...record, height: 1.7 },
    ]);
    await vi.advanceTimersByTimeAsync(every * 4);
    expect(sent).toHaveLength(2);
    //  A change after a quiet spell goes at once again.
    change({ height: 1.8 });
    expect(sent).toHaveLength(3);
});

it("never moves the stores for a later copy, such as an older send's echo", async () => {
    const { applied, join, change, readStores } = follow();
    const { room, sent } = join();
    room.heard(record);
    change({ height: 2 });
    change({ height: record.height });
    await vi.advanceTimersByTimeAsync(every);
    expect(sent).toEqual([{ ...record, height: 2 }, record]);
    room.heard({ ...record, height: 2 });
    expect(readStores()).toEqual(record);
    expect(applied).toEqual([record]);
});

it("keeps a change made before the first copy, over the record's own value for that setting alone", () => {
    const { applied, join, change } = follow();
    //  C pressed before the join: the ball camera off.
    change({ isBallCam: false });
    const { room, sent } = join();
    vi.advanceTimersByTime(every * 4);
    expect(sent).toEqual([]);
    room.heard(record);
    expect(applied).toEqual([{ ...record, isBallCam: false }]);
    expect(sent).toEqual([{ ...record, isBallCam: false }]);
});

it("hands the next room the stores, a change still waiting included, and keeps them over its copy", () => {
    const { applied, join, change, readStores } = follow();
    const first = join();
    first.room.heard(record);
    change({ height: 1.9 });
    //  A drag's latest set, still waiting as the player moves.
    change({ height: 2 });
    first.room.leave();
    vi.advanceTimersByTime(1000);
    expect(first.sent).toEqual([{ ...record, height: 1.9 }]);
    const next = join();
    next.room.heard(record);
    expect(next.sent).toEqual([{ ...record, height: 2 }]);
    expect(readStores()).toEqual({ ...record, height: 2 });
    expect(applied).toEqual([record]);
    //  A room whose copy matches the stores is sent nothing.
    const third = join();
    third.room.heard({ ...record, height: 2 });
    expect(third.sent).toEqual([]);
});

it("sends a change still waiting at once when the page goes away", () => {
    const { follower, join, change } = follow();
    const { room, sent } = join();
    room.heard(record);
    change({ height: 1.9 });
    change({ height: 2 });
    follower.flush();
    expect(sent).toEqual([
        { ...record, height: 1.9 },
        { ...record, height: 2 },
    ]);
    vi.advanceTimersByTime(every * 4);
    expect(sent).toHaveLength(2);
});

it("sends again after each refusal or lost answer, slower each time, until the room takes the set", async () => {
    const { join, change } = follow();
    let refusals = 5;
    const { room, sent } = join(() =>
        refusals-- <= 0 ? KeepOutcome.Taken : KeepOutcome.Again,
    );
    room.heard(record);
    change({ height: 2 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(6);
    //  Slower each time: five waits in a minute, not a hundred.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(6);
});

it("stops sending an old set again once a newer change sent its own", async () => {
    const { join, change } = follow();
    let isTaking = false;
    const { room, sent } = join(() =>
        isTaking ? KeepOutcome.Taken : KeepOutcome.Again,
    );
    room.heard(record);
    change({ height: 2 });
    await vi.advanceTimersByTimeAsync(every);
    isTaking = true;
    change({ height: 2.2 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent.filter((each) => each.height === 2).length).toBeLessThan(3);
    expect(sent.at(-1)).toEqual({ ...record, height: 2.2 });
});

it("holds one send at a time for a room, then sends the latest set", async () => {
    const { join, change } = follow();
    let answer = (): void => undefined;
    const { room, sent, held } = join(
        () =>
            new Promise<KeepOutcome>((resolve) => {
                answer = () => resolve(KeepOutcome.Taken);
            }),
    );
    room.heard(record);
    change({ height: 1.5 });
    for (const height of [1.6, 1.7, 1.8]) {
        change({ height });
        await vi.advanceTimersByTimeAsync(every);
    }
    expect(sent).toEqual([{ ...record, height: 1.5 }]);
    answer();
    await vi.advanceTimersByTimeAsync(every);
    expect(sent).toEqual([
        { ...record, height: 1.5 },
        { ...record, height: 1.8 },
    ]);
    answer();
    await vi.advanceTimersByTimeAsync(every * 4);
    expect(sent).toHaveLength(2);
    expect(held.most).toBe(1);
});

it("never overlaps a retry with a newer send, as a refused set, another, and the first again come", async () => {
    const { join, change } = follow();
    const { room, sent, held } = join(() => KeepOutcome.Again);
    room.heard(record);
    change({ height: 2 });
    await vi.advanceTimersByTimeAsync(every);
    change({ height: 2.2 });
    await vi.advanceTimersByTimeAsync(every / 2);
    change({ height: 2 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(held.most).toBe(1);
    //  At most one send a backoff step: 0.5, 1, 2, 4 and 8 s in ten.
    expect(sent.length).toBeLessThanOrEqual(6);
    expect(sent.at(-1)).toEqual({ ...record, height: 2 });
});

it("stops after a refusal that sending again cannot cure, and sends the next change", async () => {
    const { join, change } = follow();
    const { room, sent } = join(() => KeepOutcome.Stop);
    room.heard(record);
    change({ height: 2 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1);
    change({ height: 2.2 });
    await vi.advanceTimersByTimeAsync(every);
    expect(sent).toHaveLength(2);
});

it("starts nothing on an answer from a room the player left", async () => {
    const { join, change } = follow();
    let answer = (): void => undefined;
    const first = join(
        () =>
            new Promise<KeepOutcome>((resolve) => {
                answer = () => resolve(KeepOutcome.Again);
            }),
    );
    first.room.heard(record);
    change({ height: 2 });
    first.room.leave();
    answer();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(first.sent).toHaveLength(1);
});

it("starts no retry on an answer that comes while the player's copy is gone, and sends at once on the return", async () => {
    const { join, change } = follow();
    let answer = (): void => undefined;
    let isHolding = true;
    const { room, sent } = join(() =>
        isHolding
            ? new Promise<KeepOutcome>((resolve) => {
                  answer = () => resolve(KeepOutcome.Again);
              })
            : KeepOutcome.Taken,
    );
    room.heard(record);
    change({ height: 2 });
    room.lost();
    isHolding = false;
    answer();
    await vi.advanceTimersByTimeAsync(0);
    room.heard(record);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([
        { ...record, height: 2 },
        { ...record, height: 2 },
    ]);
});

it("sends a set due behind an unanswered send at once when the page goes away", async () => {
    const { follower, join, change } = follow();
    const { room, sent } = join(
        () => new Promise<KeepOutcome>(() => undefined),
    );
    room.heard(record);
    change({ height: 1.9 });
    change({ height: 2 });
    await vi.advanceTimersByTimeAsync(every);
    expect(sent).toHaveLength(1);
    follower.flush();
    expect(sent).toEqual([
        { ...record, height: 1.9 },
        { ...record, height: 2 },
    ]);
});

it("takes a copy from a new seat as a first copy, though the old one never showed as gone, and ignores the old seat's late answer", async () => {
    const { join, change } = follow();
    let answer = (): void => undefined;
    let isHolding = true;
    const { room, sent } = join(() =>
        isHolding
            ? new Promise<KeepOutcome>((resolve) => {
                  answer = () => resolve(KeepOutcome.Stop);
              })
            : KeepOutcome.Taken,
    );
    const oldSeat = {};
    room.heard(record, oldSeat);
    change({ height: 2 });
    isHolding = false;
    //  The rejoin's welcome replaces the old seat's copy in one frame.
    room.heard(record, {});
    answer();
    await vi.advanceTimersByTimeAsync(every * 4);
    expect(sent).toEqual([
        { ...record, height: 2 },
        { ...record, height: 2 },
    ]);
});

it("acts on the answer to a flush when the page comes back, sending again after a refusal", async () => {
    const { follower, join, change } = follow();
    let outcome = KeepOutcome.Taken;
    const { room, sent } = join(() => outcome);
    room.heard(record);
    change({ height: 1.9 });
    change({ height: 2 });
    outcome = KeepOutcome.Again;
    follower.flush();
    outcome = KeepOutcome.Taken;
    await vi.advanceTimersByTimeAsync(every * 8);
    expect(sent.at(-1)).toEqual({ ...record, height: 2 });
    expect(sent.filter((each) => each.height === 2)).toHaveLength(2);
});

it("sends again once a held seat's late send settles, though the welcome matched the stores", async () => {
    const { follower, join, change } = follow();
    const answers: (() => void)[] = [];
    const { room, sent } = join(
        () =>
            new Promise<KeepOutcome>((resolve) => {
                answers.push(() => resolve(KeepOutcome.Taken));
            }),
    );
    room.heard(record, {});
    change({ height: 1.9 });
    change({ height: 2 });
    follower.flush();
    //  The page rejoins the seat it held, under a new entity, and the
    //  welcome already shows the last set.
    room.heard({ ...record, height: 2 }, {});
    for (const answer of answers.splice(0)) answer();
    await vi.advanceTimersByTimeAsync(every);
    expect(sent.at(-1)).toEqual({ ...record, height: 2 });
    expect(sent).toHaveLength(3);
});

it("tells the player of a refusal only for the seat the player holds now", async () => {
    const { join, change } = follow();
    let answer = (): void => undefined;
    const { room, told } = join(
        () =>
            new Promise<KeepOutcome>((resolve) => {
                answer = () => resolve(KeepOutcome.Stop);
            }),
    );
    room.heard(record, {});
    change({ height: 2 });
    room.heard(record, {});
    answer();
    await vi.advanceTimersByTimeAsync(every);
    expect(told).toEqual([]);
    //  A refusal on the seat the player holds now is told.
    answer();
    await vi.advanceTimersByTimeAsync(every);
    expect(told).toEqual([{ ...record, height: 2 }]);
});

it("sends nothing while the player's copy is gone, and the stores on the player's return", () => {
    const { join, change } = follow();
    const { room, sent } = join();
    room.heard(record);
    room.lost();
    change({ height: 2 });
    vi.advanceTimersByTime(every * 4);
    expect(sent).toEqual([]);
    room.heard(record);
    expect(sent).toEqual([{ ...record, height: 2 }]);
});

it("reads each answer as taken, to send again, or to stop, and tells the player only of a stop the next seat cannot cure", () => {
    const refused = (reason: string) =>
        readKeepOutcome({ status: CommandStatus.Refused, reason });
    expect(readKeepOutcome({ status: CommandStatus.Accepted })).toEqual({
        outcome: KeepOutcome.Taken,
        isTold: false,
    });
    expect(readKeepOutcome({ status: CommandStatus.Unknown })).toEqual({
        outcome: KeepOutcome.Again,
        isTold: false,
    });
    for (const reason of [
        CommandRefusal.TooFast,
        CommandRefusal.TooMany,
        CommandRefusal.TimedOut,
        CommandRefusal.WorldFull,
    ])
        expect(refused(reason)).toEqual({
            outcome: KeepOutcome.Again,
            isTold: false,
        });
    //  The player left the seat: the next seat's first copy takes the
    //  stores, so nothing failed that the player should hear of.
    expect(refused(CommandRefusal.PlayerLeft)).toEqual({
        outcome: KeepOutcome.Stop,
        isTold: false,
    });
    expect(refused(CommandRefusal.Malformed)).toEqual({
        outcome: KeepOutcome.Stop,
        isTold: true,
    });
});
