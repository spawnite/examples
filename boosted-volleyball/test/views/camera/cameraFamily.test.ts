// @vitest-environment node
import { MathUtils, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { readEndRest } from "../../../src/views/camera/endCamera";
import { homeStage } from "../../../src/views/lobby/lobbyStage";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";
import {
    placePrivateStageShot,
    privateStageNumbers,
    stageLens,
} from "../../../src/views/camera/privateStageCamera";

//  One camera family for the home, the private setup and the results: the
//  eye at about the cars' roofs and looking level or a little up, so each
//  car stands large against the venue and the sky behind it.

/** The eye's height and how far it looks up, degrees, negative down. */
function readAngle(eye: Vector3, target: Vector3) {
    const look = target.clone().sub(eye);
    const up = Math.atan2(look.y, Math.hypot(look.x, look.z));
    return { height: eye.y, upDegrees: MathUtils.radToDeg(up) };
}

const shots = {
    home: () => readAngle(homeStage.eye, homeStage.target),
    setup: () => {
        const shot = createLobbyShot();
        placePrivateStageShot(shot, {
            aspect: 16 / 9,
            fieldOfViewDegrees: 58.7,
        });
        return readAngle(shot.eye, shot.target);
    },
    results: () => {
        const rest = readEndRest(Side.Orange, readArenaNumbers(tuningDefaults));
        return {
            height: rest.eye.y,
            upDegrees: -MathUtils.radToDeg(rest.pitchRadians),
        };
    },
};

describe("the lobby's camera family", () => {
    it.each(Object.keys(shots) as (keyof typeof shots)[])(
        "stands the %s shot's eye at about the cars' roofs, looking level or a little up",
        (name) => {
            const { height, upDegrees } = shots[name]();
            expect(height).toBeGreaterThan(0.3);
            expect(height).toBeLessThanOrEqual(1);
            expect(upDegrees).toBeGreaterThan(-3);
            expect(upDegrees).toBeLessThan(8);
        },
    );
});

it("keeps the setup's lens whatever the player's Field of view, so its eye stays in the family", () => {
    //  The engine holds a landscape screen's height at the 16:9 figure, so
    //  the setup's degrees across 16:9 give the vertical lens its shot is
    //  placed for.
    expect(stageLens.fixed).toBe(true);
    expect(stageLens.min).toBe(stageLens.degrees);
    expect(stageLens.max).toBe(stageLens.degrees);
    const across = MathUtils.degToRad(stageLens.degrees);
    expect(
        MathUtils.radToDeg(2 * Math.atan(Math.tan(across / 2) / (16 / 9))),
    ).toBeCloseTo(privateStageNumbers.fieldOfViewDegrees, 1);
});

it.each([
    ["16:9", 16 / 9],
    ["21:9", 21 / 9],
    ["4:3", 4 / 3],
    ["upright 9:16", 9 / 16],
])(
    "stands the setup's eye at about the cars' roofs on a %s window",
    (_name, aspect) => {
        //  The engine holds a landscape screen's height and an upright
        //  one's width at the 16:9 figure.
        const across = MathUtils.degToRad(stageLens.degrees);
        const vertical = 2 * Math.atan(Math.tan(across / 2) / (16 / 9));
        const degrees = MathUtils.radToDeg(
            aspect >= 1
                ? vertical
                : 2 * Math.atan(Math.tan(across / 2) / aspect),
        );
        const shot = createLobbyShot();
        placePrivateStageShot(shot, { aspect, fieldOfViewDegrees: degrees });
        const { height, upDegrees } = readAngle(shot.eye, shot.target);
        expect(height).toBeGreaterThan(0.3);
        expect(height).toBeLessThanOrEqual(1);
        expect(upDegrees).toBeGreaterThan(-3);
        expect(upDegrees).toBeLessThan(8);
    },
);
