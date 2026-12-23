// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { describe, expect, it } from "vitest";
import {
    HopStrikeAct,
    hopStrikeRow,
    hopStrikeTuning,
} from "../../../src/combat/hopStrike";
import {
    hopScrapeReplaySeconds,
    isScrapeReplayDue,
    readHopArc,
} from "../../../src/combat/views/HopStrike";

holdTestTempo();

const hop = (act: HopStrikeAct, seconds = 0, aimX = 1, aimZ = 0) => ({
    act,
    seconds,
    aimX,
    aimZ,
});

/** The hop's seconds into its landing at which the body shows `frame`. */
const landedAt = (frame: number) =>
    hopStrikeRow.frameSeconds[frame] -
    hopStrikeRow.frameSeconds[hopStrikeRow.strikeFrame];

describe("the hop strike's arc", () => {
    it("shows nothing before the blade comes down, nor after the strike's fade", () => {
        expect(readHopArc(hop(HopStrikeAct.Idle))).toBeUndefined();
        expect(readHopArc(hop(HopStrikeAct.Coil))).toBeUndefined();
        expect(readHopArc(hop(HopStrikeAct.Rise, 0.1))).toBeUndefined();
        expect(readHopArc(hop(HopStrikeAct.Land, landedAt(7)))).toBeUndefined();
    });

    it("draws with the body's frames 3 and 4, lands on 5 and fades through 6", () => {
        expect(readHopArc(hop(HopStrikeAct.Fall, 0))?.frame).toBe(0);
        expect(
            readHopArc(hop(HopStrikeAct.Fall, hopStrikeTuning.turnSeconds))
                ?.frame,
        ).toBe(1);
        expect(readHopArc(hop(HopStrikeAct.Land, 0))?.frame).toBe(2);
        expect(readHopArc(hop(HopStrikeAct.Land, landedAt(6)))?.frame).toBe(3);
    });

    it("takes the way the hop aims", () => {
        const wayOf = (aimX: number, aimZ: number) =>
            readHopArc(hop(HopStrikeAct.Fall, 0, aimX, aimZ))?.way;
        expect(wayOf(1, 0)).toBe("right");
        expect(wayOf(-1, 0)).toBe("left");
        expect(wayOf(0, 1)).toBe("down");
        expect(wayOf(0, -1)).toBe("up");
        expect(wayOf(0.8, -0.6)).toBe("right");
    });
});

it("plays the scrape again once, as a hit's burst clears", () => {
    const frame = 1 / 60;
    expect(isScrapeReplayDue(0, frame)).toBe(false);
    expect(isScrapeReplayDue(hopScrapeReplaySeconds - frame / 2, frame)).toBe(
        true,
    );
    expect(isScrapeReplayDue(hopScrapeReplaySeconds, frame)).toBe(false);
});
