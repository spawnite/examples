// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    HitMark,
    ShotOutcomeKind,
    type Entity,
    type FloatingTextHandle,
    type ShotHit,
    type ShotOutcome,
} from "@spawnite/engine";
import {
    readHitNumber,
    readHitNumberLook,
    ShownHitNumbers,
} from "../../src/hud/hitNumberRules";

const creature = 7 as unknown as Entity;
const other = 9 as unknown as Entity;

const hit = (fields: Partial<ShotHit> = {}): ShotHit => ({
    target: creature,
    healthTaken: 10,
    zone: "body",
    point: new Vector3(1, 1.4, -10),
    normal: new Vector3(0, 0, 1),
    surface: "ashen",
    isWeakSpot: false,
    isKill: false,
    ...fields,
});

const outcome = (
    kind:
        | ShotOutcomeKind.Landed
        | ShotOutcomeKind.Confirmed
        | ShotOutcomeKind.TakenBack,
    hits: ShotHit[],
): ShotOutcome => ({
    kind,
    shot: 1,
    weapon: "revolver",
    isWeakSpot: hits.some((each) => each.isWeakSpot),
    isKill: hits.some((each) => each.isKill),
    mark: HitMark.Hit,
    hits,
});

describe("readHitNumber", () => {
    it("reads the room's word on a body hit as its damage at the point struck", () => {
        const number = readHitNumber(
            outcome(ShotOutcomeKind.Confirmed, [hit()]),
        );
        expect(number).toEqual({
            amount: 10,
            isWeakSpot: false,
            target: creature,
            at: new Vector3(1, 1.4, -10),
        });
    });

    it("reads a weak spot's hit gold", () => {
        const number = readHitNumber(
            outcome(ShotOutcomeKind.Landed, [
                hit({ healthTaken: 20, isWeakSpot: true, zone: "core" }),
            ]),
        );
        expect(number?.amount).toBe(20);
        expect(number?.isWeakSpot).toBe(true);
    });

    it("gives one number a shot, its hits summed at the first one's point", () => {
        const number = readHitNumber(
            outcome(ShotOutcomeKind.Confirmed, [
                hit({ healthTaken: 4 }),
                hit({
                    healthTaken: 8,
                    isWeakSpot: true,
                    target: other,
                    point: new Vector3(3, 2, -9),
                }),
            ]),
        );
        expect(number?.amount).toBe(12);
        expect(number?.isWeakSpot).toBe(true);
        expect(number?.at).toEqual(new Vector3(1, 1.4, -10));
        expect(number?.target).toBe(creature);
    });

    it("shows nothing before the room's word or once it is taken back", () => {
        expect(
            readHitNumber({
                kind: ShotOutcomeKind.Predicted,
                shot: 1,
                weapon: "revolver",
                isWeakSpot: false,
                isKill: false,
                mark: HitMark.Hit,
                hits: [],
            }),
        ).toBeNull();
        expect(
            readHitNumber(outcome(ShotOutcomeKind.TakenBack, [hit()])),
        ).toBeNull();
    });

    it("shows nothing for a hit that took no health or has no point", () => {
        expect(
            readHitNumber(
                outcome(ShotOutcomeKind.Confirmed, [hit({ healthTaken: 0 })]),
            ),
        ).toBeNull();
        expect(
            readHitNumber(
                outcome(ShotOutcomeKind.Confirmed, [hit({ point: null })]),
            ),
        ).toBeNull();
    });

    it("rounds a fraction of health to a whole number", () => {
        expect(
            readHitNumber(
                outcome(ShotOutcomeKind.Confirmed, [hit({ healthTaken: 7.6 })]),
            )?.amount,
        ).toBe(8);
    });
});

describe("readHitNumberLook", () => {
    const number = (isWeakSpot: boolean) => ({
        amount: 10,
        isWeakSpot,
        target: creature,
        at: new Vector3(),
    });

    it("rises and pops a body's number, and holds a weak spot's longer in gold", () => {
        expect(readHitNumberLook(number(false), false)).toEqual({
            seconds: 0.6,
            rise: 0.9,
            className: "ll-hit",
        });
        expect(readHitNumberLook(number(true), false)).toEqual({
            seconds: 0.75,
            rise: 0.9,
            className: "ll-hit ll-hit-weak",
        });
    });

    it("stands a number still for a player who reduces motion", () => {
        expect(readHitNumberLook(number(true), true)).toEqual({
            seconds: 0.75,
            rise: 0,
            className: "ll-hit ll-hit-weak ll-hit-still",
        });
    });
});

describe("ShownHitNumbers", () => {
    const handle = () => {
        let isShowing = true;
        return {
            dismiss: vi.fn(() => {
                isShowing = false;
            }),
            isShowing: () => isShowing,
        } as unknown as FloatingTextHandle & {
            dismiss: ReturnType<typeof vi.fn>;
        };
    };

    it("takes a creature's earlier numbers away at once when several land in one frame", () => {
        const shown = new ShownHitNumbers();
        const [first, second, third] = [handle(), handle(), handle()];
        shown.place(creature, () => first);
        shown.place(creature, () => second);
        shown.place(creature, () => third);
        expect(first.dismiss).toHaveBeenCalledWith({ fadeSeconds: 0 });
        expect(second.dismiss).toHaveBeenCalledWith({ fadeSeconds: 0 });
        expect(third.dismiss).not.toHaveBeenCalled();
    });

    it("leaves another creature's number showing", () => {
        const shown = new ShownHitNumbers();
        const [mine, theirs] = [handle(), handle()];
        shown.place(creature, () => mine);
        shown.place(other, () => theirs);
        expect(mine.dismiss).not.toHaveBeenCalled();
        expect(theirs.dismiss).not.toHaveBeenCalled();
    });
});
