// @vitest-environment node
import { cosine, sine } from "@spawnite/engine/core";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    privateSideSeats,
    readPrivateSeatSpot,
    readSetupBallSpot,
} from "../../../src/lobby/lobby";
import {
    plateHeight,
    readPlateOffset,
    readRestCentre,
} from "../../../src/hud/private/restCentre";
import { Side } from "../../../src/rules/sides";
import models from "../../../src/models.json";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { carBody } from "../../../src/views/car/carBodies";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";
import {
    createStageCameraHold,
    placePrivateStageShot,
    placeStageFrame,
    privateStageNumbers,
} from "../../../src/views/camera/privateStageCamera";

//  The private setup's side-on shot: both pairs inside the centered 16:9
//  area, Orange on the left, Blue on the right, above the bar.

/** Where `point` lands on a screen of `aspect` through `shot`. */
function project(
    shot: ReturnType<typeof createLobbyShot>,
    aspect: number,
    point: Vector3,
) {
    const lens = new PerspectiveCamera(
        privateStageNumbers.fieldOfViewDegrees,
        aspect,
    );
    lens.position.copy(shot.eye);
    lens.lookAt(shot.target);
    lens.updateMatrixWorld();
    return point.clone().project(lens);
}

describe("placePrivateStageShot", () => {
    it.each([Side.Orange, Side.Blue])(
        "keeps both plates clear of each other above %s so neither jumps up to the rail",
        (side) => {
            const aspect = 16 / 9;
            const shot = placePrivateStageShot(createLobbyShot(), { aspect });
            const plateX = (seat: number) => {
                const { centre } = readRestCentre(tuningDefaults, side, seat);
                const point = centre.clone();
                point.x += readPlateOffset(side, seat);
                point.y += plateHeight;
                return project(shot, aspect, point).x * 960;
            };
            // Each label occupies 184 design pixels. Leave space for the
            // anchored panel gap even when the page scales down to 1366.
            expect(Math.abs(plateX(0) - plateX(1))).toBeGreaterThan(192);
        },
    );
    it.each([
        { name: "1366 by 768", width: 1366, height: 768 },
        { name: "1920 by 1080", width: 1920, height: 1080 },
        { name: "3440 by 1440", width: 3440, height: 1440 },
    ])(
        "keeps every seat inside the centered 16:9 area at $name, Orange left of Blue",
        ({ width, height }) => {
            const aspect = width / height;
            const shot = placePrivateStageShot(createLobbyShot(), { aspect });
            // From the sideline, raised and a few degrees off the net.
            const turn = Math.abs(Math.atan2(shot.eye.x, shot.eye.z));
            expect(turn).toBeGreaterThan(0.04);
            expect(turn).toBeLessThan(0.1);
            expect(shot.eye.z).toBeGreaterThan(0);
            expect(shot.eye.y).toBeGreaterThan(shot.target.y);
            const across =
                privateStageNumbers.acrossShare * Math.min(1, 16 / 9 / aspect);
            const { min, max } = models[carBody].bounds;
            const half = { length: (max[2] - min[2]) / 2, width: max[0] };
            const roof = max[1] - min[1];
            for (const side of [Side.Orange, Side.Blue])
                for (let seat = 0; seat < privateSideSeats; seat++) {
                    const spot = readPrivateSeatSpot(side, seat);
                    // Project every corner, including the nearer headlamp.
                    for (const along of [-1, 1])
                        for (const sideways of [-1, 1])
                            for (const height of [0, roof]) {
                                const at = project(
                                    shot,
                                    aspect,
                                    new Vector3(
                                        spot.x +
                                            sideways *
                                                half.width *
                                                cosine(spot.yaw) +
                                            along *
                                                half.length *
                                                sine(spot.yaw),
                                        height,
                                        spot.z +
                                            along *
                                                half.length *
                                                cosine(spot.yaw) -
                                            sideways *
                                                half.width *
                                                sine(spot.yaw),
                                    ),
                                );
                                expect(Math.abs(at.x)).toBeLessThan(across);
                                expect(Math.sign(at.x)).toBe(
                                    side === Side.Orange ? -1 : 1,
                                );
                                expect(at.y).toBeGreaterThan(
                                    privateStageNumbers.lowest,
                                );
                                expect(at.y).toBeLessThan(
                                    privateStageNumbers.highest,
                                );
                            }
                }
        },
    );

    it.each([1366 / 768, 1920 / 1080, 3440 / 1440])(
        "holds the ball the room keeps over the net above the shot at aspect %d, so no part of it shows",
        (aspect) => {
            const shot = placePrivateStageShot(createLobbyShot(), { aspect });
            // The setup camera frames a 5 m net. Lowering it to 1 m brings
            // the held ball into the shot at all three aspect ratios.
            const ball = readSetupBallSpot({ ...tuningDefaults, netHeight: 5 });
            const bottom = project(
                shot,
                aspect,
                new Vector3(ball.x, ball.y - tuningDefaults.ballRadius, ball.z),
            );
            expect(bottom.y).toBeGreaterThan(1);
        },
    );

    it("draws each front car large, an eighth of the 16:9 width or more", () => {
        const aspect = 16 / 9;
        const shot = placePrivateStageShot(createLobbyShot(), { aspect });
        const { min, max } = models[carBody].bounds;
        const half = (max[2] - min[2]) / 2;
        const spot = readPrivateSeatSpot(Side.Orange, 0);
        const back = project(
            shot,
            aspect,
            new Vector3(spot.x - half, 0, spot.z),
        );
        const front = project(
            shot,
            aspect,
            new Vector3(spot.x + half, 0, spot.z),
        );
        //  Screen units span 2 across, so an eighth of the width is 0.25.
        expect(front.x - back.x).toBeGreaterThan(0.25);
    });

    it("frames the same shot on any 16:9 screen, whatever its size", () => {
        const small = placePrivateStageShot(createLobbyShot(), {
            aspect: 1366 / 768,
        });
        const large = placePrivateStageShot(createLobbyShot(), {
            aspect: 1920 / 1080,
        });
        expect(small.eye.distanceTo(large.eye)).toBeLessThan(0.3);
    });
});

describe("placeStageFrame", () => {
    it("stands at the shot on the setup's first frame and on the frame the window's shape changes, with no glide", () => {
        //  A glide from the home's shot behind the car swept the net's mesh
        //  across the player's car and cut cars at the screen's edge.
        const hold = createStageCameraHold();
        const out = createLobbyShot();
        const lens = { fieldOfViewDegrees: 58.7, aspect: 16 / 9 };
        placeStageFrame(hold, lens, out);
        const wide = placePrivateStageShot(createLobbyShot(), lens);
        expect(out.eye.distanceTo(wide.eye)).toBe(0);
        expect(out.target.distanceTo(wide.target)).toBe(0);
        expect(hold.isShown).toBe(true);
        const square = { fieldOfViewDegrees: 58.7, aspect: 1 };
        placeStageFrame(hold, square, out);
        const near = placePrivateStageShot(createLobbyShot(), square);
        expect(out.eye.distanceTo(near.eye)).toBe(0);
        expect(out.eye.distanceTo(wide.eye)).toBeGreaterThan(1);
    });
});
