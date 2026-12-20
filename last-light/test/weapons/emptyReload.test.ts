// @vitest-environment node
import { CommandStatus } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import { RoundKind, weaponData, weaponIds } from "../../src/weapons/arms";
import {
    advanceReload,
    answerLoad,
    createEmptyReloadMemory,
    createHand,
    createLoadLedger,
    createShotLedger,
    forgetEmptyReload,
    isEmptyReloadEligible,
    isRoomCountEmpty,
    noteEmptyReloadTried,
    noteLoadSent,
    pullTrigger,
    PullResult,
    readBagRounds,
    readHandReloadStart,
    startReload,
    undoLoad,
    type EmptyReloadScene,
    type GunHand,
} from "../../src/weapons/hand";

//  An empty magazine starts its reload by itself, on every weapon: once
//  its last round is fired, the room confirms it empty and the reload is
//  due, and once an empty gun is drawn again. Never while the hand is
//  busy, before the gun is drawn, before the room confirms the magazine
//  empty or the cycle allows the reload, nor with no spare round, and once
//  for each emptying, so a load the room refuses is not asked again.

/** The magazine confirmed empty, the gun drawn, the hand free, spares in
 *  the bag and the reload due. */
const ready: EmptyReloadScene = {
    isConfirmedEmpty: true,
    isDrawn: true,
    isHandBusy: false,
    kind: RoundKind.Plain,
    inBag: 30,
    isDue: true,
};

/** A hand of `gun` that has just fired its last round, and the second it
 *  fired it. */
function fireEmpty(gun: (typeof weaponIds)[number]) {
    const hand = createHand(gun);
    hand.loaded = weaponData[gun].rounds.magazine;
    let now = 10;
    let last = now;
    while (hand.loaded > 0) {
        expect(pullTrigger(hand, now)).toBe(PullResult.Fired);
        last = now;
        now = hand.readyAt;
    }
    return { hand, firedAt: last };
}

/** Whether the reload of `hand` asked for at `now` would start then, as
 *  the trigger reads `isDue`. */
const isDueAt = (hand: GunHand, now: number) =>
    readHandReloadStart(hand, now) <= now;

describe("the reload an empty magazine starts by itself", () => {
    it.each(weaponIds)(
        "%s: starts once its last round is fired and the reload is due",
        (gun) => {
            const { hand, firedAt } = fireEmpty(gun);
            const memory = createEmptyReloadMemory();
            const dueAt = readHandReloadStart(hand, firedAt);
            expect(
                isEmptyReloadEligible(hand, memory, {
                    ...ready,
                    isDue: isDueAt(hand, dueAt),
                }),
            ).toBe(true);
            //  Inside the cycle of a gun that loads round by round, not
            //  yet: the trigger asks again on the frame the reload starts.
            if (dueAt > firedAt)
                expect(
                    isEmptyReloadEligible(hand, memory, {
                        ...ready,
                        isDue: isDueAt(hand, firedAt),
                    }),
                ).toBe(false);
        },
    );

    it.each(weaponIds)(
        "%s: starts nothing with no spare round, while busy, before the draw or before the room confirms it empty",
        (gun) => {
            const { hand } = fireEmpty(gun);
            const memory = createEmptyReloadMemory();
            for (const scene of [
                { ...ready, inBag: 0 },
                { ...ready, isHandBusy: true },
                { ...ready, isDrawn: false },
                { ...ready, isConfirmedEmpty: false },
            ])
                expect(isEmptyReloadEligible(hand, memory, scene)).toBe(false);
        },
    );

    it.each(weaponIds)(
        "%s: starts nothing while a reload runs or a round is in",
        (gun) => {
            const { hand } = fireEmpty(gun);
            const memory = createEmptyReloadMemory();
            expect(startReload(hand, hand.readyAt, ready.inBag)).toBe(true);
            expect(isEmptyReloadEligible(hand, memory, ready)).toBe(false);
            const loaded = createHand(gun);
            loaded.loaded = 1;
            expect(isEmptyReloadEligible(loaded, memory, ready)).toBe(false);
        },
    );

    it.each(weaponIds)(
        "%s: asks once an emptying though the room refuses the load, and again once drawn anew",
        (gun) => {
            const { hand } = fireEmpty(gun);
            const memory = createEmptyReloadMemory();
            noteEmptyReloadTried(hand, memory, RoundKind.Plain);
            //  The load starts, rounds enter and the room refuses them: the
            //  hand is empty again, its magazine counted on.
            const sent = hand.magazine;
            expect(
                startReload(hand, hand.readyAt, ready.inBag, RoundKind.Plain),
            ).toBe(true);
            const { reload } = hand;
            const count = advanceReload(hand, hand.readyAt + 10, ready.inBag);
            undoLoad(hand, {
                count,
                displaced: 0,
                magazine: hand.magazine,
                reload,
                isEarly: false,
            });
            hand.loaded = 0;
            hand.reload = null;
            expect(hand.magazine).toBeGreaterThanOrEqual(sent);
            expect(isEmptyReloadEligible(hand, memory, ready)).toBe(false);
            //  Put away and drawn: the page forgets, and the draw asks.
            forgetEmptyReload(memory);
            expect(isEmptyReloadEligible(hand, memory, ready)).toBe(true);
        },
    );

    it.each(weaponIds)("%s: asks again after the next emptying", (gun) => {
        const { hand } = fireEmpty(gun);
        const memory = createEmptyReloadMemory();
        noteEmptyReloadTried(hand, memory, RoundKind.Plain);
        hand.loaded = 1;
        hand.readyAt = 0;
        expect(pullTrigger(hand, 100)).toBe(PullResult.Fired);
        expect(isEmptyReloadEligible(hand, memory, ready)).toBe(true);
    });

    it.each(weaponIds)(
        "%s: asks afresh for a kind that comes to hand after a load of another kind ended with none in",
        (gun) => {
            const { hand } = fireEmpty(gun);
            const memory = createEmptyReloadMemory();
            //  The crafted spare left the bag before it entered the gun.
            noteEmptyReloadTried(hand, memory, RoundKind.Charcoal);
            expect(
                isEmptyReloadEligible(hand, memory, {
                    ...ready,
                    kind: RoundKind.Charcoal,
                }),
            ).toBe(false);
            expect(isEmptyReloadEligible(hand, memory, ready)).toBe(true);
        },
    );

    it.each(weaponIds)(
        "%s: asks no kind twice in one emptying, though the selection comes back to it",
        (gun) => {
            const { hand } = fireEmpty(gun);
            const memory = createEmptyReloadMemory();
            noteEmptyReloadTried(hand, memory, RoundKind.Charcoal);
            noteEmptyReloadTried(hand, memory, RoundKind.HeartCharcoal);
            for (const kind of [RoundKind.Charcoal, RoundKind.HeartCharcoal])
                expect(
                    isEmptyReloadEligible(hand, memory, { ...ready, kind }),
                ).toBe(false);
            expect(isEmptyReloadEligible(hand, memory, ready)).toBe(true);
            //  The next emptying asks every kind afresh.
            hand.loaded = 1;
            hand.readyAt = 0;
            expect(pullTrigger(hand, 100)).toBe(PullResult.Fired);
            expect(
                isEmptyReloadEligible(hand, memory, {
                    ...ready,
                    kind: RoundKind.Charcoal,
                }),
            ).toBe(true);
        },
    );
});

//  The room's count confirms a magazine empty only with no shot and no
//  load awaiting it: a load the room accepted ahead of the magazine's
//  update would otherwise read the old zero, and a refused shot then asks
//  a second load the room would refuse.
describe("the room's count of an empty magazine", () => {
    const item = "revolver-round";
    const applied = { id: 1, loadedAtSeconds: 50 };

    it("is not confirmed before the page has the room's first count", () => {
        expect(
            isRoomCountEmpty({
                isCounted: false,
                shots: createShotLedger(),
                loads: createLoadLedger(),
                roomLoaded: 0,
            }),
        ).toBe(false);
    });

    it("is not confirmed while a shot awaits its answer", () => {
        const shots = createShotLedger();
        shots.set(7, 1);
        expect(
            isRoomCountEmpty({
                isCounted: true,
                shots,
                loads: createLoadLedger(),
                roomLoaded: 0,
            }),
        ).toBe(false);
    });

    it.each([
        ["the answer", "the magazine's update"],
        ["the magazine's update", "the answer"],
    ])(
        "holds the old zero unconfirmed while an accepted load waits, %s first",
        (first) => {
            const loads = createLoadLedger();
            const shots = createShotLedger();
            const load = noteLoadSent(loads, item, 6, null);
            const read = (roomLoaded: number) =>
                isRoomCountEmpty({ isCounted: true, shots, loads, roomLoaded });
            //  The load is sent and the page still holds the room's zero.
            expect(read(0)).toBe(false);
            if (first === "the answer") {
                answerLoad(loads, load, CommandStatus.Accepted);
                //  Accepted, its rounds not yet counted: the zero is stale.
                expect(read(0)).toBe(false);
                readBagRounds(loads, item, 24, applied);
            } else {
                readBagRounds(loads, item, 24, applied);
                answerLoad(loads, load, CommandStatus.Accepted);
            }
            //  The count arrived with the load: six in, not empty.
            expect(loads.loads).toHaveLength(0);
            expect(read(6)).toBe(false);
            expect(read(0)).toBe(true);
        },
    );

    it("confirms a load the room refused, which put no round in", () => {
        const loads = createLoadLedger();
        const shots = createShotLedger();
        const load = noteLoadSent(loads, item, 6, null);
        answerLoad(loads, load, CommandStatus.Refused);
        expect(
            isRoomCountEmpty({ isCounted: true, shots, loads, roomLoaded: 0 }),
        ).toBe(true);
    });
});
