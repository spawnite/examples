// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { stockSetup } from "../../../src/hud/carPreview/showroomSetup";
import {
    createShowroomShot,
    placeShowroomShot,
} from "../../../src/hud/carPreview/showroomShot";

//  The showroom's camera keeps the car in the right part of the centered
//  16:9 frame, where the menus leave the screen free, on every aspect.

/** Where the car's centre lands across the screen, -1 left to 1 right. */
function readScreenX(aspect: number) {
    const fieldOfViewDegrees = 45;
    const shot = placeShowroomShot(createShowroomShot(), {
        aspect,
        fieldOfViewDegrees,
    });
    const camera = new PerspectiveCamera(fieldOfViewDegrees, aspect, 0.1, 500);
    camera.position.copy(shot.eye);
    camera.lookAt(shot.target);
    camera.updateMatrixWorld();
    const car = new Vector3(
        stockSetup.place.x,
        stockSetup.place.y + stockSetup.height,
        stockSetup.place.z,
    );
    return car.project(camera).x;
}

describe("placeShowroomShot", () => {
    it("moves the eye and target with the studio floor", () => {
        const lens = {
            aspect: 16 / 9,
            fieldOfViewDegrees: stockSetup.fieldOfViewDegrees,
        };
        const original = placeShowroomShot(createShowroomShot(), lens);
        const place = {
            x: -8,
            y: 0.4,
            z: -35,
        };
        const moved = placeShowroomShot(createShowroomShot(), lens, {
            ...stockSetup,
            place,
        });
        const start = stockSetup.place;
        for (const point of ["eye", "target"] as const) {
            expect(moved[point].x - place.x).toBeCloseTo(
                original[point].x - start.x,
            );
            expect(moved[point].y - place.y).toBeCloseTo(
                original[point].y - start.y,
            );
            expect(moved[point].z - place.z).toBeCloseTo(
                original[point].z - start.z,
            );
        }
    });

    it("honors an item's higher target and shallower pitch without shifting the car sideways", () => {
        const aspect = 16 / 9;
        const setup = {
            ...stockSetup,
            height: 0.43,
            pitchDegrees: 6,
            fieldOfViewDegrees: 46,
        };
        const shot = placeShowroomShot(
            createShowroomShot(),
            { aspect, fieldOfViewDegrees: setup.fieldOfViewDegrees },
            setup,
        );
        expect(shot.target.y).toBeCloseTo(setup.height);
        const direction = shot.target.clone().sub(shot.eye).normalize();
        expect(direction.y).toBeCloseTo(-Math.sin(Math.PI / 30));
        const camera = new PerspectiveCamera(
            setup.fieldOfViewDegrees,
            aspect,
            0.1,
            500,
        );
        camera.position.copy(shot.eye);
        camera.lookAt(shot.target);
        camera.updateMatrixWorld();
        expect(
            new Vector3(
                stockSetup.place.x,
                setup.place.y + setup.height,
                stockSetup.place.z,
            ).project(camera).x,
        ).toBeCloseTo(stockSetup.frameX);
    });
    it("puts the car at the frame's right on a 16:9 screen", () => {
        expect(readScreenX(16 / 9)).toBeCloseTo(stockSetup.frameX, 2);
    });

    it("keeps the car at the same place in the 16:9 frame on an ultrawide screen", () => {
        const aspect = 3440 / 1440;
        expect(readScreenX(aspect)).toBeCloseTo(
            (stockSetup.frameX * 16) / 9 / aspect,
            2,
        );
    });

    it("keeps the car at the same place across a narrow window", () => {
        expect(readScreenX(4 / 3)).toBeCloseTo(stockSetup.frameX, 2);
    });
});
