/** Where a piece stands in its sweeps' fade. */
export enum PieceSweepState {
    Whole = "whole",
    Sweeping = "sweeping",
    Gone = "gone",
}

/** Input to `decideRowWarmReadiness`, derived from the shared row warm-up
 *  snapshot rather than per-mount local counters. */
export interface RowWarmReadinessInput {
    /** Initial `(model, material)` keys that must complete before loading
     *  releases. */
    readonly initialKeys: readonly string[];
    /** Keys whose dissolve twins have listed into `warmParts` and whose source
     *  `<WarmRowDrawModel>` copies have completed in the shared snapshot. */
    readonly completedKeys: ReadonlySet<string>;
}

/** Pure loading-hold decision for initial row dissolve-twin warming. */
export interface RowWarmReadiness {
    /** Whether every key in `initialKeys` is in `completedKeys`. */
    readonly isReady: boolean;
    /** Whether `useLoadingHold("home row sweep twins")` should stay active. */
    readonly shouldHoldLoading: boolean;
    /** Number of `initialKeys` still absent from `completedKeys`. */
    readonly missingCount: number;
}

/** Derives loading-screen readiness purely from every initial key against the
 *  shared `completedKeys` set, so out-of-order completion, mid-load remounts,
 *  and unmounted source models never strand the loading hold. */
export function decideRowWarmReadiness({
    initialKeys,
    completedKeys,
}: RowWarmReadinessInput): RowWarmReadiness {
    let missingCount = 0;
    for (const key of initialKeys) {
        if (!completedKeys.has(key)) missingCount++;
    }
    const isReady = missingCount === 0;
    return {
        isReady,
        shouldHoldLoading: initialKeys.length > 0 && !isReady,
        missingCount,
    };
}

/** Which visual body currently represents a row-drawn piece on screen. */
export const enum RowBodySource {
    /** Building rows draw the piece whole. */
    Rows = "rows",
    /** Nothing draws on screen (rows hidden, no exchange or clone). */
    Hidden = "hidden",
    /** Live `<PieceDrawsView>` dissolve exchange stands on screen. */
    Exchange = "exchange",
    /** Synchronously attached clone of the prior dressed exchange stands on
     *  screen while a cold replacement draw warms and commits. */
    FrozenClone = "frozenClone",
}

/** Committed visual handoff state shared by a row piece's body, its split live
 *  parts, and dependent views (footings and storey fill lights). */
export interface RowVisualState {
    /** Which visual representation currently stands on screen. */
    readonly body: RowBodySource;
    /** Committed sweep state visible on screen right now. */
    readonly committed: PieceSweepState;
    /** Whether `HomeFadeViews` currently holds `hidePieceDraws`. */
    readonly isRowsHidden: boolean;
    /** Whether a `<PieceDrawsView>` exchange is requested to mount. */
    readonly isExchanging: boolean;
    /** Monotonic token for the latest requested exchange; only a commit with a
     *  matching generation may finish a handoff. */
    readonly exchangeGeneration: number;
    /** Generation of the currently committed exchange, or `0` when none stands
     *  committed. */
    readonly committedGeneration: number;
}

/** Side effects to execute synchronously for one visual state transition. */
export interface RowVisualEffects {
    /** Clone the currently mounted exchange group and attach it to the scene's
     *  frozen container BEFORE acquiring a hide hold. */
    readonly cloneFrozen: boolean;
    /** Detach and drop any attached frozen clone from the scene. */
    readonly dropFrozen: boolean;
    /** Acquire `hidePieceDraws` (keeps rows and any mounted exchange hidden). */
    readonly acquireHide: boolean;
    /** Release `hidePieceDraws`. */
    readonly releaseHide: boolean;
    /** Whether the mounted `<SweepingRowExchange>` list or key changed. */
    readonly exchangeChanged: boolean;
}

export interface RowVisualTransition {
    readonly state: RowVisualState;
    readonly effects: RowVisualEffects;
}

export interface RowVisualCommitResult extends RowVisualTransition {
    /** Whether this commit belonged to the latest requested exchange and
     *  finished the handoff. */
    readonly accepted: boolean;
}

const noEffects: RowVisualEffects = {
    cloneFrozen: false,
    dropFrozen: false,
    acquireHide: false,
    releaseHide: false,
    exchangeChanged: false,
};

/** Initial committed visual state for a newly tracked row piece. */
export function initRowVisualState(isHeld: boolean): RowVisualState {
    if (isHeld) {
        return {
            body: RowBodySource.Hidden,
            committed: PieceSweepState.Gone,
            isRowsHidden: true,
            isExchanging: false,
            exchangeGeneration: 0,
            committedGeneration: 0,
        };
    }
    return {
        body: RowBodySource.Rows,
        committed: PieceSweepState.Whole,
        isRowsHidden: false,
        isExchanging: false,
        exchangeGeneration: 0,
        committedGeneration: 0,
    };
}

/** Steps `state` for one frame given the classified `target` sweep state and
 *  whether the piece's current draws are warm (`isWarm`). Keeps the old
 *  representation on screen until a replacement commits, and settles `Whole`
 *  or `Gone` (including `HomeHeldTrait` or a long-frame exit to `Whole`)
 *  synchronously on the frame. */
export function stepRowVisualFrame(
    state: RowVisualState,
    {
        target,
        isWarm,
    }: {
        readonly target: PieceSweepState;
        readonly isWarm: boolean;
    },
): RowVisualTransition {
    if (target === PieceSweepState.Whole) {
        const dropFrozen = state.body === RowBodySource.FrozenClone;
        const releaseHide = state.isRowsHidden;
        const unmountExchange = state.isExchanging;
        if (
            state.body === RowBodySource.Rows &&
            state.committed === PieceSweepState.Whole &&
            !releaseHide &&
            !unmountExchange
        ) {
            return { state, effects: noEffects };
        }
        return {
            state: {
                body: RowBodySource.Rows,
                committed: PieceSweepState.Whole,
                isRowsHidden: false,
                isExchanging: false,
                exchangeGeneration: unmountExchange
                    ? state.exchangeGeneration + 1
                    : state.exchangeGeneration,
                committedGeneration: 0,
            },
            effects: {
                cloneFrozen: false,
                dropFrozen,
                acquireHide: false,
                releaseHide,
                exchangeChanged: unmountExchange,
            },
        };
    }

    if (target === PieceSweepState.Gone) {
        const dropFrozen = state.body === RowBodySource.FrozenClone;
        const acquireHide = !state.isRowsHidden;
        const unmountExchange = state.isExchanging;
        if (
            state.body === RowBodySource.Hidden &&
            state.committed === PieceSweepState.Gone &&
            !acquireHide &&
            !unmountExchange
        ) {
            return { state, effects: noEffects };
        }
        return {
            state: {
                body: RowBodySource.Hidden,
                committed: PieceSweepState.Gone,
                isRowsHidden: true,
                isExchanging: false,
                exchangeGeneration: unmountExchange
                    ? state.exchangeGeneration + 1
                    : state.exchangeGeneration,
                committedGeneration: 0,
            },
            effects: {
                cloneFrozen: false,
                dropFrozen,
                acquireHide,
                releaseHide: false,
                exchangeChanged: unmountExchange,
            },
        };
    }

    //  target === PieceSweepState.Sweeping:
    //  Keep the committed body (Rows, Hidden, FrozenClone, or Exchange) until
    //  a warm replacement exchange commits.
    if (state.isExchanging) {
        return { state, effects: noEffects };
    }
    if (!isWarm) {
        return { state, effects: noEffects };
    }
    return {
        state: {
            ...state,
            isExchanging: true,
            exchangeGeneration: state.exchangeGeneration + 1,
            committedGeneration: 0,
        },
        effects: {
            cloneFrozen: false,
            dropFrozen: false,
            acquireHide: false,
            releaseHide: false,
            exchangeChanged: true,
        },
    };
}

/** Handles a change to the piece's draw list (e.g. a crafting table tier or
 *  roof stain change). When a live exchange receives a cold draw, clones the
 *  old dressed exchange synchronously before hiding the old exchange so no
 *  blank frame occurs. When a replacement is already pending, advances
 *  `exchangeGeneration` so only the latest requested draw can finish a
 *  handoff. */
export function changeRowVisualDraws(
    state: RowVisualState,
    {
        hasDraws,
        isWarm,
        hasLiveGroup = state.body === RowBodySource.Exchange,
    }: {
        readonly hasDraws: boolean;
        readonly isWarm: boolean;
        readonly hasLiveGroup?: boolean;
    },
): RowVisualTransition {
    if (!hasDraws) return { state, effects: noEffects };

    //  Active committed exchange receiving a cold replacement: synchronously
    //  freeze a clone of the currently dressed meshes before hiding and
    //  unmounting the old exchange.
    if (state.body === RowBodySource.Exchange) {
        if (isWarm) return { state, effects: noEffects };
        if (!hasLiveGroup) {
            return {
                state: {
                    body: state.isRowsHidden
                        ? RowBodySource.Hidden
                        : RowBodySource.Rows,
                    committed: state.isRowsHidden
                        ? PieceSweepState.Gone
                        : PieceSweepState.Whole,
                    isRowsHidden: state.isRowsHidden,
                    isExchanging: false,
                    exchangeGeneration: state.exchangeGeneration + 1,
                    committedGeneration: 0,
                },
                effects: {
                    cloneFrozen: false,
                    dropFrozen: false,
                    acquireHide: false,
                    releaseHide: false,
                    exchangeChanged: state.isExchanging,
                },
            };
        }
        return {
            state: {
                body: RowBodySource.FrozenClone,
                committed: PieceSweepState.Sweeping,
                isRowsHidden: true,
                isExchanging: false,
                exchangeGeneration: state.exchangeGeneration + 1,
                committedGeneration: 0,
            },
            effects: {
                cloneFrozen: true,
                dropFrozen: false,
                acquireHide: !state.isRowsHidden,
                releaseHide: false,
                exchangeChanged: true,
            },
        };
    }

    //  Already holding a frozen clone or waiting for an uncommitted exchange:
    //  invalidate any in-flight exchange generation so an earlier tier cannot
    //  finish the handoff after a newer tier was requested.
    if (state.isExchanging) {
        if (!isWarm) {
            return {
                state: {
                    ...state,
                    isExchanging: false,
                    exchangeGeneration: state.exchangeGeneration + 1,
                    committedGeneration: 0,
                },
                effects: {
                    cloneFrozen: false,
                    dropFrozen: false,
                    acquireHide: false,
                    releaseHide: false,
                    exchangeChanged: true,
                },
            };
        }
        return {
            state: {
                ...state,
                exchangeGeneration: state.exchangeGeneration + 1,
                committedGeneration: 0,
            },
            effects: {
                cloneFrozen: false,
                dropFrozen: false,
                acquireHide: false,
                releaseHide: false,
                exchangeChanged: true,
            },
        };
    }

    //  Frozen clone waiting with no mounted exchange: bump generation to record
    //  the newer requested draw while keeping the clone on screen.
    if (state.body === RowBodySource.FrozenClone) {
        return {
            state: {
                ...state,
                exchangeGeneration: state.exchangeGeneration + 1,
            },
            effects: noEffects,
        };
    }

    return { state, effects: noEffects };
}

/** What a mounted `<PieceDrawsView>` exchange group draws this frame. */
export const enum ExchangeLook {
    /** The active sweep's cutout edge (`row.vector`). */
    Edge = "edge",
    /** The piece whole (`wholeSweep`), standing in for the rows its hold
     *  hides until it unmounts. */
    Whole = "whole",
    /** Nothing: another body draws the piece. */
    None = "none",
}

/** What each of a piece's mounted exchange groups draws, one look for each
 *  generation in `mounted`, oldest first. The committed exchange of a
 *  sweeping piece draws its edge. While the rows are the body, every
 *  mounted group holds them hidden, so exactly one group, the newest,
 *  draws the piece whole in their place. Every other group draws nothing,
 *  so a stale, refused or late mount never adds a second body and never
 *  leaves the piece blank. */
export function decideExchangeLooks(
    state: RowVisualState,
    mounted: readonly number[],
): ExchangeLook[] {
    const committed =
        state.body === RowBodySource.Exchange &&
        state.committed === PieceSweepState.Sweeping
            ? state.committedGeneration
            : 0;
    const standIn = state.body === RowBodySource.Rows ? mounted.length - 1 : -1;
    return mounted.map((generation, index) =>
        committed !== 0 && generation === committed
            ? ExchangeLook.Edge
            : index === standIn
              ? ExchangeLook.Whole
              : ExchangeLook.None,
    );
}

/** Finishes a `<PieceDrawsView>` handoff once React has committed both the
 *  exchange meshes and `<HoldExchange>`. Accepts only the latest requested
 *  generation while `target` is still `Sweeping` and draws are warm. A refusal
 *  of the latest generation turns into a cancel (`isExchanging: false`, bumped
 *  generation, `exchangeChanged: true`) so nothing stays mounted holding rows. */
export function commitRowVisualExchange(
    state: RowVisualState,
    {
        generation,
        target,
        isWarm,
    }: {
        readonly generation: number;
        readonly target: PieceSweepState;
        readonly isWarm: boolean;
    },
): RowVisualCommitResult {
    const isLatestMount =
        state.isExchanging && generation === state.exchangeGeneration;
    if (!isLatestMount) {
        return { state, effects: noEffects, accepted: false };
    }
    if (target !== PieceSweepState.Sweeping || !isWarm) {
        return {
            state: {
                ...state,
                isExchanging: false,
                exchangeGeneration: state.exchangeGeneration + 1,
                committedGeneration: 0,
            },
            effects: {
                cloneFrozen: false,
                dropFrozen: false,
                acquireHide: false,
                releaseHide: false,
                exchangeChanged: true,
            },
            accepted: false,
        };
    }
    const dropFrozen = state.body === RowBodySource.FrozenClone;
    const releaseHide = state.isRowsHidden;
    if (
        state.body === RowBodySource.Exchange &&
        state.committed === PieceSweepState.Sweeping &&
        state.committedGeneration === generation &&
        !dropFrozen &&
        !releaseHide
    ) {
        return { state, effects: noEffects, accepted: true };
    }
    return {
        state: {
            body: RowBodySource.Exchange,
            committed: PieceSweepState.Sweeping,
            isRowsHidden: false,
            isExchanging: true,
            exchangeGeneration: state.exchangeGeneration,
            committedGeneration: generation,
        },
        effects: {
            cloneFrozen: false,
            dropFrozen,
            acquireHide: false,
            releaseHide,
            exchangeChanged: false,
        },
        accepted: true,
    };
}

/** Cleans up all visual holds when a tracked row piece is removed or the world
 *  tears down. */
export function removeRowVisual(state: RowVisualState): RowVisualTransition {
    const dropFrozen = state.body === RowBodySource.FrozenClone;
    const releaseHide = state.isRowsHidden;
    const unmountExchange = state.isExchanging;
    return {
        state: {
            body: RowBodySource.Hidden,
            committed: PieceSweepState.Gone,
            isRowsHidden: false,
            isExchanging: false,
            exchangeGeneration: state.exchangeGeneration + 1,
            committedGeneration: 0,
        },
        effects: {
            cloneFrozen: false,
            dropFrozen,
            acquireHide: false,
            releaseHide,
            exchangeChanged: unmountExchange,
        },
    };
}

/** Pure committed sweep state visible to dependent views (footings, storey
 *  fills, and live parts) on the current frame, even when read before
 *  `HomeFadePieces` runs its frame pass. */
export function readCommittedRowSweep(
    state: RowVisualState,
    target: PieceSweepState,
): PieceSweepState {
    if (target === PieceSweepState.Whole) return PieceSweepState.Whole;
    if (target === PieceSweepState.Gone) return PieceSweepState.Gone;
    return state.committed;
}
