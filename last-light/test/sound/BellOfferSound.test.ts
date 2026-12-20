// @vitest-environment node
import { expect, it } from "vitest";
import { isOfferCued } from "../../src/sound/BellOfferSound";

//  The offer's cue: the home hears a place offered to its waiting ring.

it("cues each offer once while it is held, on a first sight too", () => {
    //  Offered until 160 at 100, with nothing sounded on this page: cued,
    //  whether the page saw the wait before the offer or with it.
    expect(isOfferCued(-1, 160, 100)).toBe(true);
    //  The same offer on the next frame, or after a resync: once.
    expect(isOfferCued(160, 160, 100.02)).toBe(false);
    //  No offer, or one already past, sounds nothing.
    expect(isOfferCued(160, -1, 110)).toBe(false);
    expect(isOfferCued(-1, 90, 100)).toBe(false);
    //  A second offer is a new one.
    expect(isOfferCued(160, 300, 240)).toBe(true);
});
