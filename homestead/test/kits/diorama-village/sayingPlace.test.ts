// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    holdSayingRaise,
    isSpeakerOutOfView,
    fitRaiseOnScreen,
    readMostRaise,
    readNeededRaise,
    readSayingRaise,
} from "../../../src/kits/diorama-village/sayingPlace";

//  The boxes of a sideways phone at the mill's site, 852 by 393: the dog
//  sits at the farmer's right and its bubble stands over the farmer.
const farmer = { left: 412, right: 438, top: 192, bottom: 232 };
const dogBubble = { left: 414, right: 572, top: 172, bottom: 198 };

describe("readSayingRaise", () => {
    it("raises a bubble over the dog beside the character until its foot clears the character", () => {
        const raise = readSayingRaise(dogBubble, farmer);
        expect(raise).toBe(10);
        expect(dogBubble.bottom - raise).toBeLessThan(farmer.top);
    });

    it("leaves a bubble that misses the character where it stands", () => {
        const beside = { ...dogBubble, left: 450, right: 600 };
        const over = { ...dogBubble, top: 100, bottom: 126 };
        expect(readSayingRaise(beside, farmer)).toBe(0);
        expect(readSayingRaise(over, farmer)).toBe(0);
    });
});

describe("holdSayingRaise", () => {
    it("rises at once and holds while the dog runs on past the character", () => {
        const raised = holdSayingRaise({ pixels: 0, clearAt: null }, 10, 1);
        expect(raised).toEqual({ pixels: 10, clearAt: null });
        //  Less needed as the dog moves off: the bubble never sinks back.
        expect(holdSayingRaise(raised, 4, 1.1).pixels).toBe(10);
        const clear = holdSayingRaise(raised, 0, 1.2);
        expect(clear.pixels).toBe(10);
        expect(holdSayingRaise(clear, 0, 1.6).pixels).toBe(10);
        expect(holdSayingRaise(clear, 0, 1.7).pixels).toBe(0);
    });
});

describe("readNeededRaise", () => {
    it("rises further where the layout drew the raised bubble back over the character", () => {
        //  Raised 43 px, the layout moved it down between a press plate
        //  above and a tag below, back over the farmer.
        const drawn = { left: 414, right: 572, top: 205, bottom: 231 };
        const needed = readNeededRaise({
            drawn,
            raisedPixels: 43,
            character: farmer,
        });
        expect(needed).toBe(43 + 43);
    });

    it("keeps a raise the layout lifted further while the bubble stands over the character's column", () => {
        //  Raised 86 px, the layout drew it over the press plate; its home
        //  would read clear, but at no raise the plate pushes it back down.
        const drawn = { left: 414, right: 572, top: 76, bottom: 102 };
        expect(
            readNeededRaise({ drawn, raisedPixels: 86, character: farmer }),
        ).toBe(86);
        //  The farmer walks out from under it: the raise may come down.
        const beside = { ...farmer, left: 590, right: 616 };
        expect(
            readNeededRaise({ drawn, raisedPixels: 86, character: beside }),
        ).toBe(0);
    });

    it("holds the raise its home needs while the drawn bubble is clear", () => {
        const drawn = { ...dogBubble, top: 162, bottom: 188 };
        expect(
            readNeededRaise({ drawn, raisedPixels: 10, character: farmer }),
        ).toBe(10);
        expect(
            readNeededRaise({
                drawn: dogBubble,
                raisedPixels: 0,
                character: farmer,
            }),
        ).toBe(10);
    });
});

describe("isSpeakerOutOfView", () => {
    const screen = { left: 0, right: 852, top: 0, bottom: 393 };
    const corner = { left: 16, right: 64, top: 64, bottom: 108 };

    it("finds a speaker past the screen's edge, though its raised point is on it", () => {
        expect(
            isSpeakerOutOfView({
                point: { x: 426, y: 401 },
                screen,
                panels: [],
            }),
        ).toBe(true);
    });

    it("finds a speaker under the HUD, and none in view beside it", () => {
        expect(
            isSpeakerOutOfView({
                point: { x: 28, y: 80 },
                screen,
                panels: [corner],
            }),
        ).toBe(true);
        expect(
            isSpeakerOutOfView({
                point: { x: 426, y: 200 },
                screen,
                panels: [corner],
            }),
        ).toBe(false);
    });

    it("shows the line again as its speaker comes back beside the HUD", () => {
        const corner = { left: 0, right: 180, top: 0, bottom: 105 };
        const seen = (y: number) =>
            !isSpeakerOutOfView({
                point: { x: 190, y },
                screen,
                panels: [corner],
            });
        expect([81, -1, 81].map(seen)).toEqual([true, false, true]);
    });
});

describe("readMostRaise", () => {
    it("keeps a raised point on the screen, where the engine still draws the bubble", () => {
        //  A speaker near the top on the phone: a lift of 54 px would put
        //  its point above the screen, and the engine would hide the line.
        expect(readMostRaise({ speakerY: 44, screenTop: 0 })).toBe(38);
        expect(readMostRaise({ speakerY: 1, screenTop: 0 })).toBe(0);
    });
});

describe("fitRaiseOnScreen", () => {
    //  The phone's camera looks down, so each metre of lift covers more
    //  pixels than the last: 100 px of lift at 37 px a metre is 2.65 m,
    //  which lands above the screen.
    const readAnchorY = (raise: number) => 100 - 37 * raise - 4 * raise * raise;

    it("lowers a lift whose raised point would land above the screen", () => {
        const raise = fitRaiseOnScreen({
            raise: 2.65,
            readAnchorY,
            screenTop: 0,
        });
        expect(readAnchorY(raise)).toBeGreaterThanOrEqual(6);
        expect(readAnchorY(raise)).toBeLessThan(8);
    });

    it("keeps a lift whose point stands on the screen", () => {
        expect(fitRaiseOnScreen({ raise: 1, readAnchorY, screenTop: 0 })).toBe(
            1,
        );
    });
});
