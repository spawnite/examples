// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    noButtons,
    stepWheelButtons,
    type WheelButtons,
} from "../../src/quickUse/wheelButtons";

const left = 1;
const right = 2;

/** Each event's `buttons` and whether the wheel is open, in turn. */
type Presses = readonly (readonly [buttons: number, isOpen: boolean])[];

/** The step's answer on the last of `presses`. */
function readLast(presses: Presses) {
    let state: WheelButtons = noButtons;
    let isPassedOn = true;
    for (const [buttons, isOpen] of presses) {
        const next = stepWheelButtons(state, buttons, isOpen);
        ({ isPassedOn } = next);
        state = next.state;
    }
    return { owned: state.owned, isPassedOn };
}

describe("the mouse's buttons under the wheel", () => {
    it.each<{
        what: string;
        presses: Presses;
        owned: number;
        isPassedOn: boolean;
    }>([
        {
            what: "a press with the wheel shut is play's",
            presses: [[left, false]],
            owned: 0,
            isPassedOn: true,
        },
        {
            what: "a press under the wheel is the wheel's",
            presses: [[right, true]],
            owned: right,
            isPassedOn: false,
        },
        {
            what: "a move under the wheel goes no further",
            presses: [[0, true]],
            owned: 0,
            isPassedOn: false,
        },
        {
            what: "a press older than the wheel is let go through it",
            presses: [
                [left, false],
                [left, true],
                [0, true],
            ],
            owned: 0,
            isPassedOn: true,
        },
        {
            what: "an older press let go as the wheel's own is held names that one alone",
            presses: [
                [left, false],
                [left | right, true],
                [right, true],
            ],
            owned: right,
            isPassedOn: true,
        },
        {
            what: "the wheel's own press let go under it goes no further",
            presses: [
                [right, true],
                [0, true],
            ],
            owned: 0,
            isPassedOn: false,
        },
        {
            what: "the wheel's own press stays its own once it shuts",
            presses: [
                [right, true],
                [right, false],
            ],
            owned: right,
            isPassedOn: true,
        },
        {
            what: "a press after the wheel shut is play's beside the wheel's own",
            presses: [
                [right, true],
                [left | right, false],
            ],
            owned: right,
            isPassedOn: true,
        },
        {
            what: "the button let go and pressed again is play's",
            presses: [
                [right, true],
                [0, false],
                [right, false],
            ],
            owned: 0,
            isPassedOn: true,
        },
    ])("$what", ({ presses, owned, isPassedOn }) => {
        expect(readLast(presses)).toEqual({ owned, isPassedOn });
    });
});
