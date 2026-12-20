// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    closeRallyRoom,
    describeRallies,
    hasNoDoubleTouch,
    playRallies,
} from "./rallyRoom";

//  Two Casual bots rally from three lobs: the ball comes back over the net
//  wall in most rallies, and no car touches it twice in a row. How long
//  they rally is the extended sweep's, rally.extended.test.ts, since three
//  rallies cannot hold a bar on their length.

const timeout = 360_000;
/** Where each rally's lob starts across the court. */
const lobs = [-4, 0, 4];

afterEach(closeRallyRoom);

it(
    "returns the ball over the net in most rallies, with no double touch",
    async () => {
        const rallies = await playRallies(lobs);
        console.info(describeRallies(lobs, rallies));
        const returned = rallies.filter(({ crossings }) => crossings >= 2);
        expect(returned.length).toBeGreaterThanOrEqual(2);
        expect(hasNoDoubleTouch(rallies)).toBe(true);
    },
    timeout,
);
