// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { HubFocus, readHubAction } from "../../src/home/BuildWheel";
import { BuildTab, listTabPieces } from "../../src/home/palette";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import {
    closeBuildWheel,
    findWheelTarget,
    gripBuildWheel,
    holdBuildWheelOpen,
    holdSheetInput,
    isPickerOpen,
    isWheelTap,
    moveBuildWheel,
    OfferState,
    openBuildWheel,
    readPieceOffer,
    readSliceMiddle,
    readWheelPick,
    showBuildTab,
    showPieceSheet,
    stepBuildTab,
    useBuildWheel,
    WheelTargetKind,
    wheelOutsideBand,
    wheelRadii,
    type Holdings,
} from "../../src/home/wheel";

//  The hammer's wheel: what the pointer's travel from the middle points
//  at, what a release or a click picks, the tabs, and the pieces a player
//  can focus to read why and cannot pick.

/** The travel to `degrees` clockwise from the top, `away` from the
 *  middle. */
function toward(degrees: number, away: number) {
    const turn = (degrees * Math.PI) / 180;
    return { x: Math.sin(turn) * away, y: -Math.cos(turn) * away };
}

const onRing = (wheelRadii.hub + wheelRadii.outer) / 2;
const inHub = (wheelRadii.dead + wheelRadii.hub) / 2;

const plenty: Holdings = {
    level: 20,
    counts: {
        [Material.Wood]: 999,
        [Material.Iron]: 999,
        [Material.Blackwood]: 999,
    },
};

afterEach(() => {
    closeBuildWheel();
    showPieceSheet(false);
    holdSheetInput(false);
});

describe("what the pointer points at", () => {
    it("points at nothing in the dead zone", () => {
        expect(findWheelTarget(0, 0, 9, true)).toBeNull();
        const { x, y } = toward(90, wheelRadii.dead - 1);
        expect(findWheelTarget(x, y, 9, true)).toBeNull();
    });

    it("points at the slice whose middle is nearest past the hub's edge, the first at the top", () => {
        for (let index = 0; index < 9; index++) {
            const { x, y } = toward(readSliceMiddle(index, 9), onRing);
            expect(findWheelTarget(x, y, 9, false)).toEqual({
                kind: WheelTargetKind.Piece,
                index,
            });
        }
        //  Just short of halfway to the next slice stays on this one.
        const { x, y } = toward(360 / 9 / 2 - 1, onRing);
        expect(findWheelTarget(x, y, 9, false)).toEqual({
            kind: WheelTargetKind.Piece,
            index: 0,
        });
        const back = toward(360 - 360 / 9 / 2 + 1, onRing);
        expect(findWheelTarget(back.x, back.y, 9, false)?.kind).toBe(
            WheelTargetKind.Piece,
        );
        expect(findWheelTarget(back.x, back.y, 9, false)).toEqual({
            kind: WheelTargetKind.Piece,
            index: 0,
        });
    });

    it("holds the take-down at the hub's bottom and the facing at its top, outside the slices", () => {
        const down = toward(180, inHub);
        expect(findWheelTarget(down.x, down.y, 9, true)).toEqual({
            kind: WheelTargetKind.TakeDown,
        });
        const up = toward(0, inHub);
        expect(findWheelTarget(up.x, up.y, 9, true)).toEqual({
            kind: WheelTargetKind.Facing,
        });
        const side = toward(90, inHub);
        expect(findWheelTarget(side.x, side.y, 9, true)).toBeNull();
    });

    it("offers no facing in the hub until the player has reached it", () => {
        const up = toward(0, inHub);
        expect(findWheelTarget(up.x, up.y, 9, false)).toBeNull();
    });
});

describe("a piece the player cannot place yet", () => {
    it("is locked under its lantern level, with the level named", () => {
        const offer = readPieceOffer(HomePiece.LargeKiln, Facing.Wood, {
            ...plenty,
            level: 1,
        });
        expect(offer.state).toBe(OfferState.Locked);
        expect(offer.level).toBeGreaterThan(1);
    });

    it("is short where the bag lacks its cost, with the material named", () => {
        const offer = readPieceOffer(HomePiece.Wall, Facing.Wood, {
            level: 20,
            counts: {
                [Material.Wood]: 2,
                [Material.Iron]: 0,
                [Material.Blackwood]: 0,
            },
        });
        expect(offer).toMatchObject({
            state: OfferState.Short,
            short: Material.Wood,
        });
    });

    it("is costed in the facing in hand where it takes it, and in wood where it does not", () => {
        const counts = {
            [Material.Wood]: 50,
            [Material.Iron]: 50,
            [Material.Blackwood]: 0,
        };
        expect(
            readPieceOffer(HomePiece.Wall, Facing.Blackwood, {
                level: 20,
                counts,
            }),
        ).toMatchObject({
            state: OfferState.Short,
            short: Material.Blackwood,
        });
        expect(
            readPieceOffer(HomePiece.Chest, Facing.Blackwood, {
                level: 20,
                counts,
            }).state,
        ).toBe(OfferState.Ready);
    });

    it("can be in focus and cannot be picked while it is locked", () => {
        const offers = [
            readPieceOffer(HomePiece.Floor, Facing.Wood, plenty),
            readPieceOffer(HomePiece.LargeKiln, Facing.Wood, {
                ...plenty,
                level: 1,
            }),
        ];
        expect(
            readWheelPick({ kind: WheelTargetKind.Piece, index: 1 }, offers),
        ).toBeNull();
        expect(
            readWheelPick({ kind: WheelTargetKind.Piece, index: 0 }, offers),
        ).toEqual({ kind: WheelTargetKind.Piece, piece: HomePiece.Floor });
    });

    it("can be picked while the bag cannot pay for it, so its preview says what is missing", () => {
        const offer = readPieceOffer(HomePiece.Wall, Facing.Wood, {
            level: 20,
            counts: {
                [Material.Wood]: 0,
                [Material.Iron]: 0,
                [Material.Blackwood]: 0,
            },
        });
        expect(offer.state).toBe(OfferState.Short);
        expect(
            readWheelPick({ kind: WheelTargetKind.Piece, index: 0 }, [offer]),
        ).toEqual({ kind: WheelTargetKind.Piece, piece: HomePiece.Wall });
    });

    it("leaves the take-down and the facing pickable, and nothing picked off every target", () => {
        expect(readWheelPick({ kind: WheelTargetKind.TakeDown }, [])).toEqual({
            kind: WheelTargetKind.TakeDown,
        });
        expect(readWheelPick(null, [])).toBeNull();
    });
});

describe("the open wheel", () => {
    it("opens held, its pointer in the middle and nothing in focus", () => {
        openBuildWheel(BuildTab.Build, false);
        expect(useBuildWheel.getState()).toMatchObject({
            isOpen: true,
            isHeld: true,
            tab: BuildTab.Build,
            target: null,
        });
    });

    it("follows the pointer's travel to a slice", () => {
        openBuildWheel(BuildTab.Build, false);
        const { x, y } = toward(readSliceMiddle(2, 9), onRing);
        moveBuildWheel(x, y);
        expect(useBuildWheel.getState().target).toEqual({
            kind: WheelTargetKind.Piece,
            index: 2,
        });
    });

    it("points at nothing outside the ring, so a release there picks nothing, and comes back in short", () => {
        openBuildWheel(BuildTab.Build, false);
        const out = toward(readSliceMiddle(2, 9), 1000);
        moveBuildWheel(out.x, out.y);
        const outside = useBuildWheel.getState();
        expect(Math.hypot(outside.x, outside.y)).toBeCloseTo(
            wheelRadii.outer + wheelOutsideBand,
        );
        expect(outside.target).toBeNull();
        expect(readWheelPick(outside.target, [])).toBeNull();
        //  A tab change outside keeps nothing in focus.
        stepBuildTab(1);
        expect(useBuildWheel.getState().target).toBeNull();
        stepBuildTab(-1);
        //  Back in by the band and a little, the slice is in focus again.
        const back = toward(readSliceMiddle(2, 9), -(wheelOutsideBand + 40));
        moveBuildWheel(back.x, back.y);
        expect(useBuildWheel.getState().target).toMatchObject({
            kind: WheelTargetKind.Piece,
            index: 2,
        });
    });

    it("changes its tab round, and reads the focus again on the new tab's slices", () => {
        openBuildWheel(BuildTab.Build, false);
        const stations = listTabPieces(BuildTab.Stations).length;
        const { x, y } = toward(readSliceMiddle(2, stations), onRing);
        moveBuildWheel(x, y);
        stepBuildTab(1);
        expect(useBuildWheel.getState()).toMatchObject({
            tab: BuildTab.Stations,
            target: { kind: WheelTargetKind.Piece, index: 2 },
        });
        expect(listTabPieces(BuildTab.Stations)[2]).toBe(HomePiece.LargeKiln);
        stepBuildTab(-2);
        expect(useBuildWheel.getState().tab).toBe(BuildTab.Yard);
        showBuildTab(BuildTab.Build);
        expect(useBuildWheel.getState().tab).toBe(BuildTab.Build);
    });

    it("takes no travel and no tab while shut", () => {
        moveBuildWheel(100, 0);
        stepBuildTab(1);
        expect(useBuildWheel.getState()).toMatchObject({
            isOpen: false,
            x: 0,
            tab: BuildTab.Build,
        });
    });

    it("reads a quick release with no travel as a tap that leaves it open, and anything else as a pick or a cancel", () => {
        expect(isWheelTap(0.1, 0)).toBe(true);
        expect(isWheelTap(0.4, 0)).toBe(false);
        expect(isWheelTap(0.1, wheelRadii.dead + 1)).toBe(false);
        //  A quick flick out to a slice and back to the middle is no tap.
        openBuildWheel(BuildTab.Build, false);
        moveBuildWheel(0, -onRing);
        moveBuildWheel(0, onRing);
        const flicked = useBuildWheel.getState();
        expect(Math.hypot(flicked.x, flicked.y)).toBeCloseTo(0);
        expect(isWheelTap(0.1, flicked.farthest)).toBe(false);
        closeBuildWheel();
        openBuildWheel(BuildTab.Build, false);
        holdBuildWheelOpen();
        expect(useBuildWheel.getState()).toMatchObject({
            isOpen: true,
            isHeld: false,
        });
        closeBuildWheel();
        expect(useBuildWheel.getState().isOpen).toBe(false);
    });

    it("holds a tapped-open wheel again under a press, where it points", () => {
        gripBuildWheel();
        expect(useBuildWheel.getState().isOpen).toBe(false);
        openBuildWheel(BuildTab.Build, false);
        holdBuildWheelOpen();
        moveBuildWheel(0, -onRing);
        const pointed = useBuildWheel.getState().target;
        gripBuildWheel();
        expect(useBuildWheel.getState()).toMatchObject({
            isOpen: true,
            isHeld: true,
            target: pointed,
        });
        closeBuildWheel();
    });
});

describe("the hub's line", () => {
    const line = (focus: HubFocus, isReady = true, isHeld = true) =>
        readHubAction({
            focus,
            isReady,
            isHeld,
            inHand: HomePiece.Floor,
            facing: Facing.Wood,
        });

    it("says what a release or a click does wherever the pointer is", () => {
        expect(line(HubFocus.None)).toBe("Point at a piece");
        expect(line(HubFocus.Piece)).toBe("Release to pick");
        expect(line(HubFocus.Piece, true, false)).toBe("Click to pick");
        expect(line(HubFocus.Piece, false)).toBe(
            "Can't pick: release keeps Floor",
        );
        expect(line(HubFocus.TakeDown)).toBe("Release to take down");
        expect(line(HubFocus.Facing, true, false)).toBe("Click for blackwood");
        expect(line(HubFocus.Outside)).toBe("Release to close");
    });
});

describe("a picker holding the input", () => {
    it("counts the wheel and a mounted piece sheet, and each opening", () => {
        const before = useBuildWheel.getState().opens;
        expect(isPickerOpen(useBuildWheel.getState())).toBe(false);
        //  A sheet asked open holds nothing until it mounts.
        showPieceSheet(true);
        expect(isPickerOpen(useBuildWheel.getState())).toBe(false);
        holdSheetInput(true);
        expect(isPickerOpen(useBuildWheel.getState())).toBe(true);
        //  Unmounted, as on a change to a fine pointer, it gives it back,
        //  whatever was asked.
        holdSheetInput(false);
        expect(isPickerOpen(useBuildWheel.getState())).toBe(false);
        openBuildWheel(BuildTab.Build, false);
        expect(isPickerOpen(useBuildWheel.getState())).toBe(true);
        closeBuildWheel();
        expect(useBuildWheel.getState().opens).toBe(before + 2);
    });
});
