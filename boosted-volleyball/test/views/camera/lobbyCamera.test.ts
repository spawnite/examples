// @vitest-environment node
import { MathUtils, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    coverLobbyCamera,
    createLobbyCameraHold,
    easeLobbyCamera,
    readHomeLensDegrees,
    readShowroomLensDegrees,
} from "../../../src/views/camera/lobbyCamera";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";

//  The Home shot's hold across frames: the framing on a fresh entry, and a
//  cut to the current framing when a held shot, such as the showroom,
//  gives the camera back.

function shotAt(eye: Vector3, target: Vector3) {
    const shot = createLobbyShot();
    shot.eye.copy(eye);
    shot.target.copy(target);
    return shot;
}

const frame = 1 / 60;

describe("easeLobbyCamera", () => {
    it("cuts to the shot on the page's first entry, the stage is already in place", () => {
        const hold = createLobbyCameraHold();
        const shot = shotAt(new Vector3(0, 1, 5), new Vector3(0, 0.5, 0));
        easeLobbyCamera(hold, shot, frame);
        expect(hold.isShown).toBe(true);
        expect(hold.now.eye.toArray()).toEqual(shot.eye.toArray());
        expect(hold.now.target.toArray()).toEqual(shot.target.toArray());
    });

    it("returns from the court without dragging the sand under the cars", () => {
        const hold = createLobbyCameraHold();
        const shot = shotAt(new Vector3(0, 1, 5), new Vector3(0, 0.5, 0));
        easeLobbyCamera(hold, shot, frame);
        //  A match took the lobby off its menu.
        coverLobbyCamera(hold, false);
        easeLobbyCamera(hold, shot, frame);
        expect(hold.isShown).toBe(true);
        expect(hold.now.eye.toArray()).toEqual(shot.eye.toArray());
        expect(hold.now.target.toArray()).toEqual(shot.target.toArray());
    });

    it("cuts to the current framing when a held shot gives the camera back", () => {
        const hold = createLobbyCameraHold();
        easeLobbyCamera(
            hold,
            shotAt(new Vector3(0, 1, 5), new Vector3(0, 0.5, 0)),
            frame,
        );
        //  The showroom holds the camera while the party changes.
        coverLobbyCamera(hold, true);
        const now = shotAt(new Vector3(4, 1, 9), new Vector3(2, 0.5, 0));
        easeLobbyCamera(hold, now, frame);
        expect(hold.now.eye.toArray()).toEqual(now.eye.toArray());
        expect(hold.now.target.toArray()).toEqual(now.target.toArray());
        expect(hold.isCovered).toBe(false);
    });

    it("returns to the current mark after leaving a covered menu", () => {
        const hold = createLobbyCameraHold();
        const shot = shotAt(new Vector3(0, 1, 5), new Vector3(0, 0.5, 0));
        easeLobbyCamera(hold, shot, frame);
        coverLobbyCamera(hold, true);
        coverLobbyCamera(hold, false);
        shot.eye.x += 3;
        easeLobbyCamera(hold, shot, frame);
        expect(hold.now.eye.toArray()).toEqual(shot.eye.toArray());
    });
});

describe("coverLobbyCamera", () => {
    it("answers whether the home held the camera the frame before", () => {
        const hold = createLobbyCameraHold();
        expect(coverLobbyCamera(hold, true)).toBe(false);
        easeLobbyCamera(
            hold,
            shotAt(new Vector3(0, 1, 5), new Vector3(0, 0.5, 0)),
            frame,
        );
        expect(coverLobbyCamera(hold, true)).toBe(true);
        //  Already covered: the home did not hold the camera.
        expect(coverLobbyCamera(hold, true)).toBe(false);
    });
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
