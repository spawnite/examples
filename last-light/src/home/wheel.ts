import { create } from "zustand";
import { BuildTab, listTabPieces, stepTab } from "./palette";
import {
    doorShare,
    Facing,
    findFacingRow,
    HomePiece,
    Material,
    pieceRows,
    readPieceLevel,
} from "./pieces";
import { DoorRefusalLine } from "./refusals";

//  The hammer's wheel, on the player's page: held open on the right mouse
//  button round the screen's middle, as Rust's building plan opens its
//  radial menu, and steered by the mouse's travel under the captured
//  cursor, as the quick item's wheel is. A ring of the tab's pieces, and a
//  hub that names the piece in focus and holds the take-down and the
//  facing, outside the ring's slices.

/** The wheel's radii in HUD units: the ring's outside, the hub's edge, and
 *  the dead zone in the middle where nothing is in focus. */
export const wheelRadii = { outer: 340, hub: 190, dead: 26 } as const;

/** HUD units past the ring's outside the pointer may travel, where a
 *  release closes the wheel and picks nothing. The travel stops there, so
 *  a turn back into the ring stays short. */
export const wheelOutsideBand = 160;

/** Seconds under which a press and release of the button that opened it,
 *  with no travel past the dead zone, is a tap that leaves it open for a
 *  click. */
export const wheelTapSeconds = 0.25;

/** Degrees from the bottom, each way, of the hub's take-down, and from the
 *  top of its facing. */
const hubSpan = 50;

/** What the wheel's pointer is on. */
export type WheelTarget =
    | { kind: WheelTargetKind.Piece; index: number }
    | { kind: WheelTargetKind.TakeDown }
    | { kind: WheelTargetKind.Facing };

export enum WheelTargetKind {
    Piece = "piece",
    TakeDown = "take-down",
    Facing = "facing",
}

/** Degrees clockwise from the top of the point `x` right and `y` down. */
function readDegrees(x: number, y: number) {
    return ((((Math.atan2(x, -y) * 180) / Math.PI) % 360) + 360) % 360;
}

/** Degrees each of `count` slices spans. */
export function readSliceSpan(count: number) {
    return 360 / Math.max(1, count);
}

/** The middle of slice `index` of `count`, in degrees clockwise from the
 *  top: the first slice at the top. */
export function readSliceMiddle(index: number, count: number) {
    return index * readSliceSpan(count);
}

/** What the travel `x`, `y` (right and down, HUD units) points at on a
 *  wheel of `count` slices: a slice between the hub's edge and the ring's
 *  outside, the take-down or, where `hasFacing`, the facing inside the
 *  hub, or nothing in the dead zone, between the hub's two entries and
 *  outside the ring. */
export function findWheelTarget(
    x: number,
    y: number,
    count: number,
    hasFacing: boolean,
): WheelTarget | null {
    const away = Math.hypot(x, y);
    if (away < wheelRadii.dead) return null;
    const degrees = readDegrees(x, y);
    if (away < wheelRadii.hub) {
        if (Math.abs(degrees - 180) <= hubSpan)
            return { kind: WheelTargetKind.TakeDown };
        if (hasFacing && (degrees <= hubSpan || degrees >= 360 - hubSpan))
            return { kind: WheelTargetKind.Facing };
        return null;
    }
    if (count === 0 || away > wheelRadii.outer) return null;
    const span = readSliceSpan(count);
    const index = Math.round(degrees / span) % count;
    return { kind: WheelTargetKind.Piece, index };
}

/** Whether a piece in focus may be picked, and why not. */
export enum OfferState {
    Ready = "ready",
    /** The player's lantern has not reached its level. */
    Locked = "locked",
    /** The bag holds too little of what it costs: it can be taken in hand
     *  and not placed yet. */
    Short = "short",
}

/** One piece as the wheel offers it: its state, the level it needs, and
 *  the first material the bag is short of. */
export interface PieceOffer {
    piece: HomePiece;
    state: OfferState;
    level: number;
    short: Material | null;
}

/** What the wheel reads of the player: the group's lantern level and the
 *  bag's count of each material. */
export interface Holdings {
    level: number;
    counts: Readonly<Record<Material, number>>;
}

/** The cost of `piece` in the facing in hand, or its wood cost where it
 *  takes no such facing; a door's share alone, since its doorway stands
 *  already. */
export function readOfferCost(piece: HomePiece, facing: Facing) {
    if (piece === HomePiece.Door) return doorShare;
    return (
        findFacingRow(piece, facing) ?? pieceRows[piece].facings[Facing.Wood]
    ).cost;
}

/** The facing `piece` takes from `facing`: the one in hand where it takes
 *  it, wood otherwise. A door takes its doorway's, whatever the hand's. */
export function readOfferFacing(piece: HomePiece, facing: Facing): Facing {
    if (piece === HomePiece.Door) return Facing.Wood;
    return findFacingRow(piece, facing) ? facing : Facing.Wood;
}

/** The short line the hub shows under a piece's name, or null for a
 *  piece that needs none. */
export function readPieceHint(piece: HomePiece): string | null {
    return piece === HomePiece.Door ? DoorRefusalLine.Fits : null;
}

/** The line a wheel left open by a tap shows: the hold and release that
 *  picks in one move. */
export const wheelTapHint = "Hold the right button and release on a piece";

/** `piece` as the wheel offers it to a player of `holdings`, faced with
 *  `facing` where it takes it: locked under its level, short where the bag
 *  lacks its cost, ready otherwise. */
export function readPieceOffer(
    piece: HomePiece,
    facing: Facing,
    holdings: Holdings,
): PieceOffer {
    const faced = readOfferFacing(piece, facing);
    const level = readPieceLevel(piece, faced);
    if (holdings.level < level)
        return { piece, state: OfferState.Locked, level, short: null };
    const cost = readOfferCost(piece, faced);
    for (const material of Object.values(Material))
        if ((holdings.counts[material] ?? 0) < (cost[material] ?? 0))
            return { piece, state: OfferState.Short, level, short: material };
    return { piece, state: OfferState.Ready, level, short: null };
}

/** What a pick does: take a piece in hand, take the take-down, or switch
 *  the facing. */
export type WheelPick =
    | { kind: WheelTargetKind.Piece; piece: HomePiece }
    | { kind: WheelTargetKind.TakeDown }
    | { kind: WheelTargetKind.Facing };

/** The pick `target` makes among `offers`, the tab's pieces in order, or
 *  null where it makes none: no target, or a locked piece, which can be in
 *  focus to read why and cannot be picked. A piece the bag cannot pay for
 *  can: the player plans with its preview, and the line under the
 *  crosshair says what is missing. */
export function readWheelPick(
    target: WheelTarget | null,
    offers: readonly PieceOffer[],
): WheelPick | null {
    if (!target) return null;
    if (target.kind !== WheelTargetKind.Piece) return target;
    const offer = offers[target.index];
    if (!offer || offer.state === OfferState.Locked) return null;
    return { kind: WheelTargetKind.Piece, piece: offer.piece };
}

/** Whether the release of the button that opened the wheel, `heldSeconds`
 *  after it, is a tap that leaves the wheel open for a click: quick, and
 *  with the pointer never `farthest` past the dead zone, so a flick out
 *  and back is no tap. */
export function isWheelTap(heldSeconds: number, farthest: number) {
    return heldSeconds < wheelTapSeconds && farthest < wheelRadii.dead;
}

export interface BuildWheelState {
    isOpen: boolean;
    tab: BuildTab;
    /** The pointer's travel since it opened, within the band outside the
     *  ring, and the farthest it has been from the middle. */
    x: number;
    y: number;
    farthest: number;
    /** Whether the button that opened it is still held: its release picks.
     *  False after a tap, while a click picks. */
    isHeld: boolean;
    /** Whether the hub offers the facing: the player has reached it. */
    hasFacing: boolean;
    target: WheelTarget | null;
    /** Whether a phone's piece sheet is asked open, the wheel's touch
     *  twin, and whether a mounted sheet holds the input: a sheet that
     *  unmounts, as on a change to a fine pointer, gives it back. */
    isSheetOpen: boolean;
    isSheetHolding: boolean;
    /** How many times a picker has opened, so a press play took before
     *  one opened is not acted on after it closes. */
    opens: number;
}

export const useBuildWheel = create<BuildWheelState>(() => ({
    isOpen: false,
    tab: BuildTab.Build,
    x: 0,
    y: 0,
    isHeld: false,
    hasFacing: false,
    target: null,
    farthest: 0,
    isSheetOpen: false,
    isSheetHolding: false,
    opens: 0,
}));

/** Whether the wheel or a mounted piece sheet holds the player's input. */
export function isPickerOpen(state: BuildWheelState) {
    return state.isOpen || state.isSheetHolding;
}

/** Asks a phone's piece sheet open or shut. */
export function showPieceSheet(isShown: boolean) {
    if (useBuildWheel.getState().isSheetOpen !== isShown)
        useBuildWheel.setState({ isSheetOpen: isShown });
}

/** Marks a mounted piece sheet as holding the input, or no longer. */
export function holdSheetInput(isHolding: boolean) {
    useBuildWheel.setState((state) =>
        state.isSheetHolding === isHolding
            ? state
            : {
                  isSheetHolding: isHolding,
                  opens: isHolding ? state.opens + 1 : state.opens,
              },
    );
}

/** Opens the wheel on `tab`, held, its pointer in the middle. */
export function openBuildWheel(tab: BuildTab, hasFacing: boolean) {
    useBuildWheel.setState((state) => ({
        isOpen: true,
        tab,
        x: 0,
        y: 0,
        farthest: 0,
        isHeld: true,
        hasFacing,
        target: null,
        opens: state.opens + 1,
    }));
}

/** Closes the wheel, picking nothing. */
export function closeBuildWheel() {
    if (useBuildWheel.getState().isOpen)
        useBuildWheel.setState({
            isOpen: false,
            isHeld: false,
            x: 0,
            y: 0,
            farthest: 0,
            target: null,
        });
}

/** Leaves the wheel open for a click after a tap. */
export function holdBuildWheelOpen() {
    useBuildWheel.setState({ isHeld: false });
}

/** Holds the wheel a tap left open again, under a new press of the button
 *  that opened it, so its release picks what the wheel points at. */
export function gripBuildWheel() {
    if (useBuildWheel.getState().isOpen)
        useBuildWheel.setState({ isHeld: true });
}

/** Moves the open wheel's pointer by `x`, `y` HUD units, held within the
 *  band outside the ring, so a turn back toward the hub is short. */
export function moveBuildWheel(x: number, y: number) {
    useBuildWheel.setState((state) => {
        if (!state.isOpen) return state;
        let nextX = state.x + x;
        let nextY = state.y + y;
        const reach = wheelRadii.outer + wheelOutsideBand;
        const away = Math.hypot(nextX, nextY);
        if (away > reach) {
            nextX *= reach / away;
            nextY *= reach / away;
        }
        return {
            x: nextX,
            y: nextY,
            farthest: Math.max(state.farthest, Math.min(away, reach)),
            target: findWheelTarget(
                nextX,
                nextY,
                listTabPieces(state.tab).length,
                state.hasFacing,
            ),
        };
    });
}

/** Shows `tab` on the open wheel, its focus read again from the pointer. */
export function showBuildTab(tab: BuildTab) {
    useBuildWheel.setState((state) =>
        state.isOpen
            ? {
                  tab,
                  target: findWheelTarget(
                      state.x,
                      state.y,
                      listTabPieces(tab).length,
                      state.hasFacing,
                  ),
              }
            : state,
    );
}

/** Steps the open wheel's tab by `steps`, round. */
export function stepBuildTab(steps: number) {
    showBuildTab(stepTab(useBuildWheel.getState().tab, steps));
}
