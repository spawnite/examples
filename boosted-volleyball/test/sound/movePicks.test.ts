// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { StoreApi, UseBoundStore } from "zustand";
import {
    FlipCandidate,
    flipCandidateNames,
    HitCandidate,
    hitCandidateNames,
    JumpCandidate,
    jumpCandidateNames,
    useFlipCandidate,
    useHitCandidate,
    useJumpCandidate,
    type MovePickStore,
} from "../../src/sound/movePicks";

//  The page's picks of the flip's, the jump's and the hit's sounds: each starts on its
//  default and holds the candidate last picked. `courtPicks.test.ts` checks
//  that a pick reaches the recordings played.

function describePick<Candidate extends string>(
    sound: string,
    store: UseBoundStore<StoreApi<MovePickStore<Candidate>>>,
    names: Readonly<Record<Candidate, string>>,
    first: Candidate,
) {
    const values = Object.keys(names) as Candidate[];
    describe(`the ${sound}'s pick`, () => {
        afterEach(() => store.getState().pick(first));

        it("starts on its default", () => {
            expect(store.getState().candidate).toBe(first);
        });

        it.each(values)("holds %s from its pick on", (each) => {
            store.getState().pick(each);
            expect(store.getState().candidate).toBe(each);
        });

        it("names each candidate apart", () => {
            expect(new Set(values.map((each) => names[each])).size).toBe(
                values.length,
            );
        });
    });
}

describePick("flip", useFlipCandidate, flipCandidateNames, FlipCandidate.Air);
describePick("jump", useJumpCandidate, jumpCandidateNames, JumpCandidate.Ram);
describePick("hit", useHitCandidate, hitCandidateNames, HitCandidate.Punch);
