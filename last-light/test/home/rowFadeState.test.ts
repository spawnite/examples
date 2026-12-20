// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    changeRowVisualDraws,
    commitRowVisualExchange,
    decideExchangeLooks,
    decideRowWarmReadiness,
    ExchangeLook,
    initRowVisualState,
    PieceSweepState,
    readCommittedRowSweep,
    removeRowVisual,
    RowBodySource,
    stepRowVisualFrame,
    type RowVisualState,
} from "../../src/home/rowFadeState";

describe("decideRowWarmReadiness", () => {
    it.each([
        {
            name: "no initial keys releases loading immediately",
            initialKeys: [],
            completedKeys: [],
            expected: {
                isReady: true,
                shouldHoldLoading: false,
                missingCount: 0,
            },
        },
        {
            name: "none completed holds loading",
            initialKeys: ["a", "b", "c"],
            completedKeys: [],
            expected: {
                isReady: false,
                shouldHoldLoading: true,
                missingCount: 3,
            },
        },
        {
            name: "first key done, later keys missing holds loading",
            initialKeys: ["a", "b", "c"],
            completedKeys: ["a"],
            expected: {
                isReady: false,
                shouldHoldLoading: true,
                missingCount: 2,
            },
        },
        {
            name: "later key listed and unmounted before earlier key finishes (out-of-order)",
            initialKeys: ["a", "b", "c"],
            completedKeys: ["c", "b"],
            expected: {
                isReady: false,
                shouldHoldLoading: true,
                missingCount: 1,
            },
        },
        {
            name: "remount mid-load after out-of-order completion releases once remaining key finishes",
            initialKeys: ["a", "b", "c"],
            completedKeys: ["c", "b", "a"],
            expected: {
                isReady: true,
                shouldHoldLoading: false,
                missingCount: 0,
            },
        },
        {
            name: "extra runtime keys do not falsely satisfy missing initial keys",
            initialKeys: ["a", "b"],
            completedKeys: ["b", "extra-1", "extra-2"],
            expected: {
                isReady: false,
                shouldHoldLoading: true,
                missingCount: 1,
            },
        },
    ])("$name", ({ initialKeys, completedKeys, expected }) => {
        expect(
            decideRowWarmReadiness({
                initialKeys,
                completedKeys: new Set(completedKeys),
            }),
        ).toEqual(expected);
    });
});

describe("row visual handoff state machine", () => {
    it("forward Whole -> Sweeping -> Gone keeps rows visible before commit and hides cleanly", () => {
        const s0 = initRowVisualState(false);
        expect(s0.body).toBe(RowBodySource.Rows);
        expect(s0.committed).toBe(PieceSweepState.Whole);

        //  Cold gate keeps rows whole and does not mount exchange.
        const cold = stepRowVisualFrame(s0, {
            target: PieceSweepState.Sweeping,
            isWarm: false,
        });
        expect(cold.state.body).toBe(RowBodySource.Rows);
        expect(cold.state.committed).toBe(PieceSweepState.Whole);
        expect(cold.state.isExchanging).toBe(false);
        expect(
            readCommittedRowSweep(cold.state, PieceSweepState.Sweeping),
        ).toBe(PieceSweepState.Whole);

        //  Warm frame requests exchange, but BEFORE React commits body &
        //  footings/fills remain Whole.
        const requested = stepRowVisualFrame(cold.state, {
            target: PieceSweepState.Sweeping,
            isWarm: true,
        });
        expect(requested.state.body).toBe(RowBodySource.Rows);
        expect(requested.state.committed).toBe(PieceSweepState.Whole);
        expect(requested.state.isExchanging).toBe(true);
        expect(requested.effects.exchangeChanged).toBe(true);
        expect(
            readCommittedRowSweep(requested.state, PieceSweepState.Sweeping),
        ).toBe(PieceSweepState.Whole);

        //  React commits exchange: body, live parts, footings & fills move to
        //  Sweeping together.
        const committed = commitRowVisualExchange(requested.state, {
            generation: requested.state.exchangeGeneration,
            target: PieceSweepState.Sweeping,
            isWarm: true,
        });
        expect(committed.accepted).toBe(true);
        expect(committed.state.body).toBe(RowBodySource.Exchange);
        expect(committed.state.committed).toBe(PieceSweepState.Sweeping);
        expect(
            readCommittedRowSweep(committed.state, PieceSweepState.Sweeping),
        ).toBe(PieceSweepState.Sweeping);

        //  Advance to Gone: acquires hide, unmounts exchange, committed Gone.
        const gone = stepRowVisualFrame(committed.state, {
            target: PieceSweepState.Gone,
            isWarm: true,
        });
        expect(gone.state.body).toBe(RowBodySource.Hidden);
        expect(gone.state.committed).toBe(PieceSweepState.Gone);
        expect(gone.effects.acquireHide).toBe(true);
        expect(gone.effects.exchangeChanged).toBe(true);
        expect(readCommittedRowSweep(gone.state, PieceSweepState.Gone)).toBe(
            PieceSweepState.Gone,
        );
    });

    it("backward Gone/Held -> Sweeping -> Whole keeps footings, fills, and live parts Gone until commit", () => {
        const s0 = initRowVisualState(true);
        expect(s0.body).toBe(RowBodySource.Hidden);
        expect(s0.committed).toBe(PieceSweepState.Gone);
        expect(s0.isRowsHidden).toBe(true);

        //  Sweep retreats into Sweeping: exchange mounts, hide stays held,
        //  committed state stays Gone before React commits.
        const req = stepRowVisualFrame(s0, {
            target: PieceSweepState.Sweeping,
            isWarm: true,
        });
        expect(req.state.body).toBe(RowBodySource.Hidden);
        expect(req.state.committed).toBe(PieceSweepState.Gone);
        expect(req.state.isRowsHidden).toBe(true);
        expect(req.state.isExchanging).toBe(true);
        expect(readCommittedRowSweep(req.state, PieceSweepState.Sweeping)).toBe(
            PieceSweepState.Gone,
        );

        //  Commit finishes handoff: releases hide and moves committed state to
        //  Sweeping in one step.
        const committed = commitRowVisualExchange(req.state, {
            generation: req.state.exchangeGeneration,
            target: PieceSweepState.Sweeping,
            isWarm: true,
        });
        expect(committed.accepted).toBe(true);
        expect(committed.effects.releaseHide).toBe(true);
        expect(committed.state.body).toBe(RowBodySource.Exchange);
        expect(committed.state.committed).toBe(PieceSweepState.Sweeping);
        expect(committed.state.isRowsHidden).toBe(false);

        //  Exit to Whole: restores rows cleanly.
        const whole = stepRowVisualFrame(committed.state, {
            target: PieceSweepState.Whole,
            isWarm: true,
        });
        expect(whole.state.body).toBe(RowBodySource.Rows);
        expect(whole.state.committed).toBe(PieceSweepState.Whole);
        expect(whole.effects.exchangeChanged).toBe(true);
    });

    it("cold replacement freezes synchronously before hide, handles two tier changes, and accepts only latest generation", () => {
        //  Reach committed Exchange state (Tier II).
        const s0 = initRowVisualState(false);
        const s1 = stepRowVisualFrame(s0, {
            target: PieceSweepState.Sweeping,
            isWarm: true,
        }).state;
        const active = commitRowVisualExchange(s1, {
            generation: s1.exchangeGeneration,
            target: PieceSweepState.Sweeping,
            isWarm: true,
        }).state;

        //  Tier III arrives cold: clones synchronously before hiding old
        //  exchange so the draw before React's commit has zero blank frame.
        const tier3Cold = changeRowVisualDraws(active, {
            hasDraws: true,
            isWarm: false,
            hasLiveGroup: true,
        });
        expect(tier3Cold.effects.cloneFrozen).toBe(true);
        expect(tier3Cold.effects.acquireHide).toBe(true);
        expect(tier3Cold.effects.exchangeChanged).toBe(true);
        expect(tier3Cold.state.body).toBe(RowBodySource.FrozenClone);
        expect(tier3Cold.state.committed).toBe(PieceSweepState.Sweeping);
        expect(tier3Cold.state.isExchanging).toBe(false);
        expect(
            readCommittedRowSweep(tier3Cold.state, PieceSweepState.Sweeping),
        ).toBe(PieceSweepState.Sweeping);

        //  Tier III warms and starts mounting (gen A).
        const tier3Mount = stepRowVisualFrame(tier3Cold.state, {
            target: PieceSweepState.Sweeping,
            isWarm: true,
        });
        const genTier3 = tier3Mount.state.exchangeGeneration;
        expect(tier3Mount.state.isExchanging).toBe(true);
        expect(tier3Mount.state.body).toBe(RowBodySource.FrozenClone);

        //  Second tier change (Tier IV warm) arrives while Tier III is still
        //  waiting for React commit: bumps generation, keeps FrozenClone visible.
        const tier4Warm = changeRowVisualDraws(tier3Mount.state, {
            hasDraws: true,
            isWarm: true,
            hasLiveGroup: false,
        });
        const genTier4 = tier4Warm.state.exchangeGeneration;
        expect(genTier4).toBeGreaterThan(genTier3);
        expect(tier4Warm.state.body).toBe(RowBodySource.FrozenClone);
        expect(tier4Warm.state.isRowsHidden).toBe(true);
        expect(tier4Warm.effects.cloneFrozen).toBe(false);
        expect(tier4Warm.effects.exchangeChanged).toBe(true);

        //  Stale Tier III commit MUST be rejected (cannot drop FrozenClone or
        //  release hide).
        const staleCommit = commitRowVisualExchange(tier4Warm.state, {
            generation: genTier3,
            target: PieceSweepState.Sweeping,
            isWarm: true,
        });
        expect(staleCommit.accepted).toBe(false);
        expect(staleCommit.effects.dropFrozen).toBe(false);
        expect(staleCommit.effects.releaseHide).toBe(false);
        expect(staleCommit.state.body).toBe(RowBodySource.FrozenClone);

        //  Latest Tier IV commit succeeds, drops FrozenClone, releases hide.
        const latestCommit = commitRowVisualExchange(tier4Warm.state, {
            generation: genTier4,
            target: PieceSweepState.Sweeping,
            isWarm: true,
        });
        expect(latestCommit.accepted).toBe(true);
        expect(latestCommit.effects.dropFrozen).toBe(true);
        expect(latestCommit.effects.releaseHide).toBe(true);
        expect(latestCommit.state.body).toBe(RowBodySource.Exchange);
        expect(latestCommit.state.committed).toBe(PieceSweepState.Sweeping);
    });

    it.each([
        {
            name: "hold (Gone) during frozen cold wait drops clone and rejects late commit",
            action: "hold" as const,
        },
        {
            name: "removal during frozen cold wait drops clone and releases hide",
            action: "remove" as const,
        },
        {
            name: "long-frame exit to Whole during pending return releases hide and reads Whole immediately",
            action: "longFrameWhole" as const,
        },
    ])("$name", ({ action }) => {
        if (action === "longFrameWhole") {
            const held = initRowVisualState(true);
            const pendingReturn = stepRowVisualFrame(held, {
                target: PieceSweepState.Sweeping,
                isWarm: true,
            }).state;
            const pendingGen = pendingReturn.exchangeGeneration;
            //  Before HomeFadePieces runs on the long frame, readCommittedRowSweep
            //  already reports Whole for target === Whole.
            expect(
                readCommittedRowSweep(pendingReturn, PieceSweepState.Whole),
            ).toBe(PieceSweepState.Whole);
            const exit = stepRowVisualFrame(pendingReturn, {
                target: PieceSweepState.Whole,
                isWarm: true,
            });
            expect(exit.state.body).toBe(RowBodySource.Rows);
            expect(exit.state.committed).toBe(PieceSweepState.Whole);
            expect(exit.effects.releaseHide).toBe(true);
            expect(exit.effects.exchangeChanged).toBe(true);
            const late = commitRowVisualExchange(exit.state, {
                generation: pendingGen,
                target: PieceSweepState.Whole,
                isWarm: true,
            });
            expect(late.accepted).toBe(false);
            return;
        }

        //  Set up a FrozenClone with an in-flight replacement exchange.
        const s0 = initRowVisualState(false);
        const s1 = stepRowVisualFrame(s0, {
            target: PieceSweepState.Sweeping,
            isWarm: true,
        }).state;
        const active = commitRowVisualExchange(s1, {
            generation: s1.exchangeGeneration,
            target: PieceSweepState.Sweeping,
            isWarm: true,
        }).state;
        const frozen = changeRowVisualDraws(active, {
            hasDraws: true,
            isWarm: false,
            hasLiveGroup: true,
        }).state;
        const mounting = stepRowVisualFrame(frozen, {
            target: PieceSweepState.Sweeping,
            isWarm: true,
        }).state;
        const pendingGen = mounting.exchangeGeneration;

        if (action === "hold") {
            const held = stepRowVisualFrame(mounting, {
                target: PieceSweepState.Gone,
                isWarm: false,
            });
            expect(held.effects.dropFrozen).toBe(true);
            expect(held.effects.exchangeChanged).toBe(true);
            expect(held.state.body).toBe(RowBodySource.Hidden);
            expect(held.state.committed).toBe(PieceSweepState.Gone);
            expect(held.state.isRowsHidden).toBe(true);
            const late = commitRowVisualExchange(held.state, {
                generation: pendingGen,
                target: PieceSweepState.Gone,
                isWarm: true,
            });
            expect(late.accepted).toBe(false);
        } else {
            const removed = removeRowVisual(mounting);
            expect(removed.effects.dropFrozen).toBe(true);
            expect(removed.effects.releaseHide).toBe(true);
            expect(removed.effects.exchangeChanged).toBe(true);
            const late = commitRowVisualExchange(removed.state, {
                generation: pendingGen,
                target: PieceSweepState.Sweeping,
                isWarm: true,
            });
            expect(late.accepted).toBe(false);
        }
    });
});

/** Models `decidePieceDraws`, the looks `decideExchangeLooks` gives each
 *  mounted exchange group and the frozen clone's visibility, so the
 *  section-3 invariants hold on every reachable state. A mounted group holds
 *  the rows hidden, a hide hides every group, and a group whose look is
 *  `None` draws nothing. */
function readVisiblePicture(state: RowVisualState, mounted: readonly number[]) {
    const isHidden = state.isRowsHidden;
    const looks = decideExchangeLooks(state, mounted);
    const rowsVisible = !isHidden && mounted.length === 0;
    const drawnLooks = isHidden
        ? []
        : looks.filter((look) => look !== ExchangeLook.None);
    const cloneVisible = state.body === RowBodySource.FrozenClone;
    const visibleCount =
        (rowsVisible ? 1 : 0) + drawnLooks.length + (cloneVisible ? 1 : 0);

    let picture: PieceSweepState;
    if (visibleCount === 0) {
        picture = PieceSweepState.Gone;
    } else if (cloneVisible) {
        picture = PieceSweepState.Sweeping;
    } else if (drawnLooks.length > 0) {
        picture =
            drawnLooks[0] === ExchangeLook.Edge
                ? PieceSweepState.Sweeping
                : PieceSweepState.Whole;
    } else {
        picture = PieceSweepState.Whole;
    }

    return {
        rowsVisible,
        exchangeVisible: drawnLooks.length > 0,
        cloneVisible,
        visibleCount,
        picture,
        looks,
    };
}

function assertStateInvariants(state: RowVisualState) {
    if (state.body === RowBodySource.Rows) {
        expect(state.committed).toBe(PieceSweepState.Whole);
        expect(state.isRowsHidden).toBe(false);
    }
    if (
        state.body === RowBodySource.FrozenClone ||
        state.body === RowBodySource.Hidden
    ) {
        expect(state.isRowsHidden).toBe(true);
    }
}

const Edge = ExchangeLook.Edge;
const Whole = ExchangeLook.Whole;
const None = ExchangeLook.None;

describe("decideExchangeLooks and the section-3 picture table", () => {
    const makeCommittedExchange = () => {
        const s0 = initRowVisualState(false);
        const s1 = stepRowVisualFrame(s0, {
            target: PieceSweepState.Sweeping,
            isWarm: true,
        }).state;
        return commitRowVisualExchange(s1, {
            generation: s1.exchangeGeneration,
            target: PieceSweepState.Sweeping,
            isWarm: true,
        }).state;
    };

    const makeFrozenClone = () =>
        changeRowVisualDraws(makeCommittedExchange(), {
            hasDraws: true,
            isWarm: false,
            hasLiveGroup: true,
        }).state;

    it.each([
        {
            name: "1. Exchange G, target Whole (before unmount)",
            build: () => {
                const ex = makeCommittedExchange();
                const g = ex.committedGeneration;
                const next = stepRowVisualFrame(ex, {
                    target: PieceSweepState.Whole,
                    isWarm: true,
                }).state;
                return { state: next, mounted: [g], expectedBody: "exchange" };
            },
            expectedLooks: [Whole],
            expectedCommitted: PieceSweepState.Whole,
            expectedCount: 1,
        },
        {
            name: "2. Exchange G after long-frame jump from mid-sweep to Whole",
            build: () => {
                const ex = makeCommittedExchange();
                const g = ex.committedGeneration;
                const next = stepRowVisualFrame(ex, {
                    target: PieceSweepState.Whole,
                    isWarm: false,
                }).state;
                return { state: next, mounted: [g], expectedBody: "exchange" };
            },
            expectedLooks: [Whole],
            expectedCommitted: PieceSweepState.Whole,
            expectedCount: 1,
        },
        {
            name: "3. Exchange G, target Gone (hide wins)",
            build: () => {
                const ex = makeCommittedExchange();
                const g = ex.committedGeneration;
                const next = stepRowVisualFrame(ex, {
                    target: PieceSweepState.Gone,
                    isWarm: false,
                }).state;
                return { state: next, mounted: [g], expectedBody: "none" };
            },
            expectedLooks: [None],
            expectedCommitted: PieceSweepState.Gone,
            expectedCount: 0,
        },
        {
            name: "4. Rows, generation cancelled to G+1 with stale G still mounted",
            build: () => {
                const s0 = initRowVisualState(false);
                const req = stepRowVisualFrame(s0, {
                    target: PieceSweepState.Sweeping,
                    isWarm: true,
                }).state;
                const g = req.exchangeGeneration;
                const cancelled = stepRowVisualFrame(req, {
                    target: PieceSweepState.Whole,
                    isWarm: true,
                }).state;
                return {
                    state: cancelled,
                    mounted: [g],
                    expectedBody: "exchange",
                };
            },
            expectedLooks: [Whole],
            expectedCommitted: PieceSweepState.Whole,
            expectedCount: 1,
        },
        {
            name: "5. FrozenClone (hide held) with stale G mounted",
            build: () => {
                const frozen = makeFrozenClone();
                return {
                    state: frozen,
                    mounted: [frozen.exchangeGeneration - 1],
                    expectedBody: "clone",
                };
            },
            expectedLooks: [None],
            expectedCommitted: PieceSweepState.Sweeping,
            expectedCount: 1,
        },
        {
            name: "6. Hidden (hide held) with stale G mounted",
            build: () => ({
                state: initRowVisualState(true),
                mounted: [99],
                expectedBody: "none",
            }),
            expectedLooks: [None],
            expectedCommitted: PieceSweepState.Gone,
            expectedCount: 0,
        },
        {
            name: "7. Rows, cold, waiting (no mount)",
            build: () => {
                const s0 = initRowVisualState(false);
                const cold = stepRowVisualFrame(s0, {
                    target: PieceSweepState.Sweeping,
                    isWarm: false,
                }).state;
                return { state: cold, mounted: [], expectedBody: "rows" };
            },
            expectedLooks: [],
            expectedCommitted: PieceSweepState.Whole,
            expectedCount: 1,
        },
        {
            name: "8. Rows, G accepted",
            build: () => {
                const ex = makeCommittedExchange();
                return {
                    state: ex,
                    mounted: [ex.committedGeneration],
                    expectedBody: "exchange",
                };
            },
            expectedLooks: [Edge],
            expectedCommitted: PieceSweepState.Sweeping,
            expectedCount: 1,
        },
        {
            name: "9. Rows, latest G refused (!isWarm) turns into cancel and draws Whole",
            build: () => {
                const s0 = initRowVisualState(false);
                const req = stepRowVisualFrame(s0, {
                    target: PieceSweepState.Sweeping,
                    isWarm: true,
                }).state;
                const g = req.exchangeGeneration;
                const refused = commitRowVisualExchange(req, {
                    generation: g,
                    target: PieceSweepState.Sweeping,
                    isWarm: false,
                });
                expect(refused.accepted).toBe(false);
                expect(refused.state.isExchanging).toBe(false);
                expect(refused.state.exchangeGeneration).toBe(g + 1);
                expect(refused.effects.exchangeChanged).toBe(true);
                return {
                    state: refused.state,
                    mounted: [g],
                    expectedBody: "exchange",
                };
            },
            expectedLooks: [Whole],
            expectedCommitted: PieceSweepState.Whole,
            expectedCount: 1,
        },
        {
            name: "10. FrozenClone, target Whole (clone dropped, rows visible)",
            build: () => {
                const frozen = makeFrozenClone();
                const next = stepRowVisualFrame(frozen, {
                    target: PieceSweepState.Whole,
                    isWarm: false,
                }).state;
                return { state: next, mounted: [], expectedBody: "rows" };
            },
            expectedLooks: [],
            expectedCommitted: PieceSweepState.Whole,
            expectedCount: 1,
        },
        {
            name: "11. Exchange G+1 accepted, a stale G mounting late draws nothing",
            build: () => {
                const ex = makeCommittedExchange();
                const g = ex.committedGeneration;
                return {
                    state: ex,
                    mounted: [g - 1, g],
                    expectedBody: "exchange",
                };
            },
            expectedLooks: [None, Edge],
            expectedCommitted: PieceSweepState.Sweeping,
            expectedCount: 1,
        },
        {
            name: "12. Rows with an exited G and a stale H mounted: one stands in",
            build: () => {
                const ex = makeCommittedExchange();
                const g = ex.committedGeneration;
                const next = stepRowVisualFrame(ex, {
                    target: PieceSweepState.Whole,
                    isWarm: false,
                }).state;
                return {
                    state: next,
                    mounted: [g, g + 7],
                    expectedBody: "exchange",
                };
            },
            expectedLooks: [None, Whole],
            expectedCommitted: PieceSweepState.Whole,
            expectedCount: 1,
        },
    ])(
        "$name",
        ({ build, expectedLooks, expectedCommitted, expectedCount }) => {
            const { state, mounted, expectedBody } = build();
            assertStateInvariants(state);
            expect(state.committed).toBe(expectedCommitted);
            const vis = readVisiblePicture(state, mounted);
            expect(vis.looks).toEqual(expectedLooks);
            expect(vis.visibleCount).toBe(expectedCount);
            expect(vis.picture).toBe(state.committed);
            expect(vis.rowsVisible).toBe(expectedBody === "rows");
            expect(vis.exchangeVisible).toBe(expectedBody === "exchange");
            expect(vis.cloneVisible).toBe(expectedBody === "clone");
        },
    );
});
