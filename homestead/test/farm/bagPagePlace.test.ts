// @vitest-environment node
import { expect, it } from "vitest";
import { BagPageSide, placeBagPage } from "../../src/farm/BagTray";

//  The bag's tile ends 168 px in from the right on every screen, and the
//  tray of four columns is 294 px wide, as a 1280x720 play measures them.
//  A tall screen leaves room for the whole page over the tray.
const trayWidth = 294;
const roomAboveTray = 400;
const isPhone = false;
const leftInset = 0;

it("stops the page's right edge 40 px left of the screen's centre at 1280 wide, where beside the tray would cover the character", () => {
    const place = placeBagPage({
        trayWidth,
        roomAboveTray,
        isPhone,
        leftInset,
        screenWidth: 1280,
        groupRight: 1112,
    });
    expect(place).toEqual({
        right: 1112 - 600,
        width: 352,
        side: BagPageSide.BesideTray,
    });
});

it("stands the page right beside the tray on a wide screen", () => {
    const place = placeBagPage({
        trayWidth,
        roomAboveTray,
        isPhone,
        leftInset,
        screenWidth: 1920,
        groupRight: 1752,
    });
    expect(place).toEqual({
        right: 294 + 8,
        width: 352,
        side: BagPageSide.BesideTray,
    });
});

it("narrows the page to the room between the left margin and the tray", () => {
    const place = placeBagPage({
        trayWidth,
        roomAboveTray,
        isPhone,
        leftInset,
        screenWidth: 800,
        groupRight: 632,
    });
    expect(place).toEqual({
        right: 294 + 8,
        width: 314,
        side: BagPageSide.BesideTray,
    });
});

it("stands the page above the tray, short of the character, where too little room is left beside it", () => {
    const place = placeBagPage({
        trayWidth,
        roomAboveTray,
        isPhone,
        leftInset,
        screenWidth: 700,
        groupRight: 532,
    });
    expect(place).toEqual({
        right: 532 - 310,
        width: 294,
        side: BagPageSide.AboveTray,
    });
});

it("stands the page in the tray's place where a short screen leaves it room neither beside the tray nor above it", () => {
    //  A phone held sideways at 667x375 with the sword, the book and the
    //  outfits right of the bag: 113 px beside the tray and a sliver over it.
    const place = placeBagPage({
        trayWidth,
        roomAboveTray: 40,
        isPhone,
        leftInset,
        screenWidth: 667,
        groupRight: 431,
    });
    expect(place).toEqual({
        right: 0,
        width: 352,
        side: BagPageSide.InTrayPlace,
    });
});

it("stands the page above the tray on a phone, where beside it would fit, so the place and the column agree", () => {
    //  Just under the phone's 640 px, where a narrow tray leaves room
    //  beside it.
    const place = placeBagPage({
        trayWidth: 224,
        roomAboveTray,
        screenWidth: 632,
        groupRight: 616,
        isPhone: true,
        leftInset,
    });
    expect(place.side).toBe(BagPageSide.AboveTray);
    expect(
        placeBagPage({
            trayWidth: 224,
            roomAboveTray,
            screenWidth: 632,
            groupRight: 616,
            isPhone: false,
            leftInset,
        }).side,
    ).toBe(BagPageSide.BesideTray);
});

it("bounds a phone's page by the group's right edge and the app's left inset, in a column", () => {
    //  A 632 px touch screen with the player app's 44 px at its left: the
    //  page's least width keeps it 16 px right of the app's edge.
    const place = placeBagPage({
        trayWidth: 224,
        roomAboveTray,
        screenWidth: 632,
        groupRight: 616,
        isPhone: true,
        leftInset: 44,
    });
    expect(place.side).toBe(BagPageSide.AboveTray);
    expect(place.width).toBe(616 - 44 - 16);
});
