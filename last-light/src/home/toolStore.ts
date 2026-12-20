import { create } from "zustand";
import type { KeyHint } from "./hammerHints";
import { palette } from "./palette";
import { Facing, type HomePiece } from "./pieces";

//  The hammer's state on the player's page: whether it is out, what it
//  does, the piece in hand and its facing and turn, and what its aim
//  reads, for the HUD.

/** What the hammer does where it aims. */
export enum HammerMode {
    Build = "build",
    Remove = "remove",
}

export interface HammerState {
    isHolding: boolean;
    mode: HammerMode;
    /** The piece in hand. */
    piece: HomePiece;
    facing: Facing;
    quarterTurns: number;
    /** Whether the aim meets something to act on. */
    isAimed: boolean;
    /** Why the hammer may not act where it aims, as a player reads it, or
     *  null where it may. */
    refusalLine: string | null;
    /** Whether the aimed request waits for the room's answer: another
     *  cell's never holds a click. */
    isPending: boolean;
    /** Whether the preview's materials are still on their way: the hammer
     *  keeps its click and acts on nothing till they land. */
    isLoading: boolean;
    /** The kind of the placed piece R turns where it stands in take-down,
     *  or null where the aim meets none the player may turn. */
    turnable: HomePiece | null;
    /** Each press of R on a placed piece, counted, which the hammer's aim
     *  sends as a turn. */
    turnPresses: number;
    /** The pieces this page has placed since it opened, which the strip's
     *  keys fade after. */
    placements: number;
    /** The strip's keys, by what each does, this page has shown long
     *  enough to count as seen. */
    seenKeys: readonly KeyHint[];
}

export const useHammer = create<HammerState>(() => ({
    isHolding: false,
    mode: HammerMode.Build,
    piece: palette[0],
    facing: Facing.Wood,
    quarterTurns: 0,
    isAimed: false,
    refusalLine: null,
    isPending: false,
    isLoading: false,
    turnable: null,
    turnPresses: 0,
    placements: 0,
    seenKeys: [],
}));

/** Counts the strip's key for `hint`, what it does, seen. */
export function markKeySeen(hint: KeyHint) {
    useHammer.setState((state) =>
        state.seenKeys.includes(hint)
            ? state
            : { seenKeys: [...state.seenKeys, hint] },
    );
}

/** Counts a piece the room placed for this page. */
export function countPlacement() {
    useHammer.setState((state) => ({ placements: state.placements + 1 }));
}

/** Asks the hammer to turn the placed piece it aims at in take-down. */
export function pressTurn() {
    useHammer.setState((state) => ({ turnPresses: state.turnPresses + 1 }));
}

/** Takes `piece` in hand to build with, unturned, so a piece with a front
 *  starts facing the player whatever turned before it. */
export function takePiece(piece: HomePiece) {
    useHammer.setState({ piece, mode: HammerMode.Build, quarterTurns: 0 });
}

/** Takes the take-down in hand, or back to building with the piece in
 *  hand. */
export function toggleTakeDown() {
    useHammer.setState((state) => ({
        mode:
            state.mode === HammerMode.Remove
                ? HammerMode.Build
                : HammerMode.Remove,
    }));
}
