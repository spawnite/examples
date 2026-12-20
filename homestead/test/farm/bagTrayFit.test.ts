// @vitest-environment node
import { expect, it } from "vitest";
import { fitBagTray, type BagTrayFitOptions } from "../../src/farm/BagTray";

//  Each screen's boxes as a play of the farm with a stocked bag measures
//  them: the bag tile's row, the minimap's plate and the skill row, with
//  the ✕ standing a quarter rem past the tray's corner. A browser's own
//  default text of 32 px moves the rem media queries too, which puts the
//  minimap at the 112 px a short or narrow screen already gives it, so
//  its boxes are the root font's and so is the fit: the tray reads a
//  phone from the screen's pixels, never from the text.

/** What every screen shares: the bag's eleven goods, no page open, and
 *  the screen's 16 px top margin. */
const shared = { itemCount: 11, pageWidth: 0, screenTop: 16, leftInset: 0 };

const sideways100: BagTrayFitOptions = {
    ...shared,
    screenWidth: 844,
    row: { left: 694, right: 738, top: 330, bottom: 374 },
    map: { left: 704, right: 828, top: 16, bottom: 140 },
    skillRow: { left: 299, right: 545, top: 310, bottom: 364 },
    closeOverhang: 8,
};

const sideways200: BagTrayFitOptions = {
    ...shared,
    screenWidth: 844,
    row: { left: 654, right: 698, top: 314, bottom: 358 },
    map: { left: 680, right: 812, top: 32, bottom: 164 },
    skillRow: { left: 299, right: 545, top: 294, bottom: 348 },
    closeOverhang: 16,
};

//  In the player app, whose controls take 56 px at the top, 44 px at each
//  side and 64 px at the foot, as the stories' player-app fixture sets
//  them. The screen's slots lift the skill row clear of them.
const sidewaysApp200: BagTrayFitOptions = {
    ...shared,
    screenWidth: 844,
    screenTop: 56 + 16,
    leftInset: 44,
    row: { left: 537, right: 654, top: 336, bottom: 380 },
    map: { left: 636, right: 768, top: 88, bottom: 220 },
    skillRow: { left: 299, right: 545, top: 230, bottom: 284 },
    closeOverhang: 16,
};

const upright100: BagTrayFitOptions = {
    ...shared,
    screenWidth: 390,
    row: { left: 330, right: 374, top: 694, bottom: 738 },
    map: { left: 250, right: 374, top: 16, bottom: 140 },
    skillRow: { left: 72, right: 318, top: 650, bottom: 704 },
    closeOverhang: 8,
};

const upright200: BagTrayFitOptions = {
    ...shared,
    screenWidth: 390,
    row: { left: 314, right: 358, top: 654, bottom: 698 },
    map: { left: 226, right: 358, top: 32, bottom: 164 },
    skillRow: { left: 72, right: 318, top: 521, bottom: 575 },
    closeOverhang: 16,
};

const desktop: BagTrayFitOptions = {
    ...shared,
    screenWidth: 1280,
    row: { left: 1080, right: 1144, top: 640, bottom: 704 },
    map: { left: 1060, right: 1264, top: 16, bottom: 220 },
    skillRow: { left: 522, right: 758, top: 614, bottom: 686 },
    closeOverhang: 8,
};

it.each([
    {
        screen: "a phone held sideways at 100%, left of the minimap",
        options: sideways100,
        fit: {
            columns: 4,
            right: 688,
            foot: 302,
            tallest: 278,
            pageTallest: 286,
        },
    },
    {
        screen: "a phone held sideways, the page's text at 200%",
        options: sideways200,
        fit: {
            columns: 4,
            right: 656,
            foot: 286,
            tallest: 254,
            pageTallest: 270,
        },
    },
    {
        screen: "a phone held sideways, the browser's default text at 32 px",
        options: sideways200,
        fit: {
            columns: 4,
            right: 656,
            foot: 286,
            tallest: 254,
            pageTallest: 270,
        },
    },
    {
        screen: "an upright phone at 100%, five tiles across",
        options: upright100,
        fit: {
            columns: 5,
            right: 374,
            foot: 642,
            tallest: 486,
            pageTallest: 494,
            isPhone: true,
        },
    },
    {
        screen: "an upright phone, the page's text at 200%, four tiles across",
        options: upright200,
        fit: {
            columns: 4,
            right: 358,
            foot: 513,
            tallest: 325,
            pageTallest: 341,
            isPhone: true,
        },
    },
    {
        screen: "an upright phone, the browser's default text at 32 px",
        options: upright200,
        fit: {
            columns: 4,
            right: 358,
            foot: 513,
            tallest: 325,
            pageTallest: 341,
            isPhone: true,
        },
    },
    {
        screen: "a desktop, over the bag's tile",
        options: desktop,
        fit: {
            columns: 4,
            right: 1144,
            foot: 632,
            tallest: 396,
            pageTallest: 616,
        },
    },
    {
        screen: "a desktop with a page beside the tray, over the skill row",
        options: { ...desktop, pageWidth: 360 },
        fit: {
            columns: 4,
            right: 1144,
            foot: 606,
            tallest: 370,
            pageTallest: 590,
        },
    },
])("fits the tray on $screen", ({ options, fit }) => {
    //  Every row shows here, so the tray may take all its room.
    expect(fitBagTray(options)).toEqual({
        isPhone: false,
        trayTallest: fit.tallest,
        ...fit,
    });
});

it("scrolls the tray where its rows outgrow its room in the player app, under the app's top edge and left of the minimap", () => {
    //  Two rows of the three, the second cut 52 px down, so the player
    //  sees more lies below.
    expect(fitBagTray(sidewaysApp200)).toEqual({
        columns: 4,
        right: 612,
        foot: 222,
        tallest: 134,
        trayTallest: 134,
        pageTallest: 150,
        isPhone: false,
    });
});

it("shows a row fewer and half the next where the row the tray cuts would show a sliver", () => {
    //  A skill row 30 px taller would leave 8 px of the third row.
    const fit = fitBagTray({
        ...sidewaysApp200,
        screenTop: 16,
        skillRow: { left: 299, right: 545, top: 200, bottom: 254 },
    });
    expect(fit).toMatchObject({ tallest: 160, trayTallest: 12 + 70 + 32 });
});

it("keeps every tile's row on the screen's left edge, however few columns fit", () => {
    const fit = fitBagTray({
        ...upright200,
        row: { ...upright200.row, right: 100 },
    });
    expect(fit.columns).toBe(1);
});
