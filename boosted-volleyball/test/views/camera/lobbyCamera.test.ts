// @vitest-environment node
import { it as worldTest } from "@spawnite/engine/testing";
import { MathUtils } from "three";
import { describe, expect, it } from "vitest";
import {
    coverLobbyCamera,
    createLobbyCameraHold,
    placeLobbyCamera,
    readHomeLensDegrees,
    readShowroomLensDegrees,
} from "../../../src/views/camera/lobbyCamera";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";
import { LobbyTrait, LobbyView } from "../../../src/lobby/lobby";
import { homeStage } from "../../../src/views/lobby/lobbyStage";

describe("the Home shot across frames", () => {
    worldTest.for([
        { from: "the court", covers: [false] },
        { from: "the showroom", covers: [true, true] },
        { from: "a covered menu after leaving it", covers: [true, false] },
    ])(
        "cuts to the current framing on return from $from",
        ({ covers }, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const hold = createLobbyCameraHold();
            const shot = createLobbyShot();
            const frame = (frameHeight: number) =>
                placeLobbyCamera(
                    world,
                    hold,
                    {
                        frameHeight,
                        deltaSeconds: 1 / 60,
                        isLeaverHome: false,
                        isStill: false,
                    },
                    shot,
                );
            expect(coverLobbyCamera(hold, true)).toBe(false);
            frame(1080);
            expect(shot.eye).toEqual(homeStage.eye);
            expect(shot.target).toEqual(homeStage.target);

            frame(360);
            expect(shot.target.y).toBeLessThan(homeStage.target.y);
            for (const [index, isHome] of covers.entries())
                expect(coverLobbyCamera(hold, isHome)).toBe(index === 0);
            frame(1080);
            expect(shot.eye).toEqual(homeStage.eye);
            expect(shot.target).toEqual(homeStage.target);
            expect(hold.isCovered).toBe(false);
        },
    );
});

/** Three's \`fov\` for a field of view across 16:9, as the engine's camera
 *  turns it: a landscape screen keeps the 16:9 height, an upright one the
 *  16:9 height across its width. */
function convertFieldOfViewToFov(degrees: number, aspect: number) {
    const half = MathUtils.degToRad(degrees) / 2;
    const short = 2 * Math.atan(Math.tan(half) / (16 / 9));
    return MathUtils.radToDeg(
        aspect >= 1 ? short : 2 * Math.atan(Math.tan(short / 2) / aspect),
    );
}

/** The degrees across a screen of `aspect` that three's `fov` shows. */
function readAcross(fov: number, aspect: number) {
    const half = MathUtils.degToRad(fov) / 2;
    return MathUtils.radToDeg(2 * Math.atan(Math.tan(half) * aspect));
}

describe("Home and showroom lenses", () => {
    it.for([
        1920 / 1080,
        1366 / 768,
        1.9,
        2,
        3440 / 1440,
        2.4,
        2.401,
        32 / 9,
        48 / 9,
    ])(
        "keeps the stage's vertical field on every screen at least 16:9, %f",
        (aspect) => {
            expect(readHomeLensDegrees(aspect)).toBe(56);
        },
    );

    it.for([26, 40])(
        "keeps the showroom's %f degree lens within the studio at 32:9",
        (fieldOfView) => {
            const aspect = 32 / 9;
            const degrees = readShowroomLensDegrees(fieldOfView, aspect);
            const fov = convertFieldOfViewToFov(degrees, aspect);
            const widest = convertFieldOfViewToFov(fieldOfView, 2.4);
            expect(readAcross(fov, aspect)).toBeCloseTo(
                readAcross(widest, 2.4),
                6,
            );
        },
    );

    it.for([1.6, 4 / 3, 1, 9 / 16])(
        "shows the 16:9 frame's whole width on a narrower screen, %f",
        (aspect) => {
            const degrees = readHomeLensDegrees(aspect);
            const fov = convertFieldOfViewToFov(degrees, aspect);
            expect(readAcross(fov, aspect)).toBeCloseTo(56, 6);
        },
    );
});
