// @vitest-environment node
import { expect, it } from "vitest";
import { EndBeat } from "../../../src/rules/celebration";
import {
    stepEndEffects,
    type EndEffectsPlayed,
} from "../../../src/views/effects/endEffects";

//  The winners' burst and confetti across a page's frames: one burst as
//  the line-up shows, none for a page that sees it late or under a held
//  board, a shower of confetti that opens dense and stops before the way
//  home, and both again on a replay sought back before them.

interface Frame {
    now: number;
    beat?: EndBeat;
    left?: number;
    at?: number;
    /** The placement the page shows, or null where it shows none. */
    shown?: number | null;
}

/** What each frame fires: "burst", "opening" confetti, "throw", or "". */
const fired = (frames: Frame[], lineUpAt = 12) => {
    let played: EndEffectsPlayed | null = null;
    return frames.map(
        ({
            now,
            beat = EndBeat.Celebration,
            left = 30,
            at = 10,
            shown = lineUpAt,
        }) => {
            const step = stepEndEffects(played, {
                at,
                since: now - at,
                now,
                lineUpAt: shown,
                beat,
                secondsLeft: left,
            });
            played = step.played;
            return [
                step.isBurst ? "burst" : "",
                step.confetti === null
                    ? ""
                    : step.confetti.isOpening
                      ? "opening"
                      : "throw",
            ]
                .filter(Boolean)
                .join("+");
        },
    );
};

it.each([
    {
        what: "bursts once as the line-up shows, and opens the confetti dense",
        frames: [{ now: 12.1 }, { now: 12.2 }, { now: 12.45 }],
        fired: ["burst+opening", "", "throw"],
    },
    {
        what: "fires no burst and a plain first throw on a page that sees the line-up late",
        frames: [{ now: 14 }],
        fired: ["throw"],
    },
    {
        what: "fires no burst under a board held after a raised celebration",
        frames: [
            { now: 12.1, beat: EndBeat.Board },
            { now: 12.2, beat: EndBeat.Board },
        ],
        fired: ["opening", ""],
    },
    {
        what: "stops the confetti before the way home",
        frames: [{ now: 12.1 }, { now: 12.45, left: 3 }],
        fired: ["burst+opening", ""],
    },
    {
        what: "plays again on a replay sought back before the line-up",
        frames: [{ now: 12.1 }, { now: 15 }, { now: 12.05 }],
        fired: ["burst+opening", "throw", "burst+opening"],
    },
    {
        what: "plays again on a replay sought back before the placement, to the very frame it first fired",
        frames: [{ now: 12.1 }, { now: 11, shown: null }, { now: 12.1 }],
        fired: ["burst+opening", "", "burst+opening"],
    },
    {
        what: "starts afresh at the next match end",
        frames: [{ now: 12.1 }, { now: 42.1, at: 40 }],
        fired: ["burst+opening", "throw"],
    },
])("$what", ({ frames, fired: expected }) => {
    expect(fired(frames)).toEqual(expected);
});
