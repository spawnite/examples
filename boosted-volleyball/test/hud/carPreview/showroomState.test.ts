// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { inspectionSetups } from "../../../src/hud/shop/inspectionSetups";
import { PerspectiveCamera, Vector3 } from "three";
import {
    createShowroomShot,
    readBoostYaw,
} from "../../../src/hud/carPreview/showroomShot";
import {
    addTurn,
    effectSpot,
    placeShowroomCamera,
    previewSpeed,
    useShowroom,
} from "../../../src/hud/carPreview/showroomState";

import { PreviewPlay, runPlay } from "../../../src/hud/carPreview/showroomPlay";
import { stockSetup } from "../../../src/hud/carPreview/showroomSetup";

const showroomSpot = stockSetup.place;
const boostYaw = readBoostYaw(stockSetup);

afterEach(() => {
    useShowroom.setState(useShowroom.getInitialState());
    vi.restoreAllMocks();
});

it("travels with the boost until a turn takes the car back to its mark", () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(500);
    const lens = { aspect: 16 / 9, fieldOfViewDegrees: 45 };
    const shot = createShowroomShot();
    useShowroom.setState({ isShown: true, turnRadians: 0.45 });
    placeShowroomCamera(lens, shot);
    const eye = shot.eye.clone();
    const target = shot.target.clone();
    useShowroom.setState({ boostUntil: 2100 });
    placeShowroomCamera(lens, shot);
    expect(shot.eye.z - eye.z).toBeCloseTo(
        1.6 * previewSpeed * Math.cos(boostYaw),
    );
    expect(shot.target.z - target.z).toBeCloseTo(
        1.6 * previewSpeed * Math.cos(boostYaw),
    );
    expect(shot.eye.x - eye.x).toBeCloseTo(
        1.6 * previewSpeed * Math.sin(boostYaw),
    );
    expect(useShowroom.getState().turnRadians).toBe(0.45);
    time.mockReturnValue(1200);
    addTurn(0.1);
    time.mockReturnValue(1900);
    placeShowroomCamera(lens, shot);
    expect(shot.eye).toEqual(eye);
    expect(shot.target).toEqual(target);
});

it("opens the lens on the scoring spot for the duration of the effect", () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(500);
    const lens = { aspect: 16 / 9, fieldOfViewDegrees: 45 };
    const shot = createShowroomShot();
    useShowroom.setState({ isShown: true, effectUntil: 1500 });
    placeShowroomCamera(lens, shot);
    expect(shot.target.x).toBe(effectSpot.x);
    expect(shot.target.z).toBeLessThan(effectSpot.z);
    const wide = shot.eye.distanceTo(shot.target);
    time.mockReturnValue(1500);
    placeShowroomCamera(lens, shot);
    expect(
        shot.target.distanceTo(new Vector3().copy(showroomSpot)),
    ).toBeLessThan(2);
    expect(shot.eye.distanceTo(shot.target)).toBeLessThan(wide);
});

it("keeps the inspection on the left and the bloom on the studio floor even when the replay ends", () => {
    const lens = { aspect: 16 / 9, fieldOfViewDegrees: 40 };
    const shot = createShowroomShot();
    for (const [key, setup] of Object.entries(inspectionSetups)) {
        useShowroom.setState({ isShown: true, setup, effectUntil: 0 });
        lens.fieldOfViewDegrees = setup.fieldOfViewDegrees;
        placeShowroomCamera(lens, shot);
        const camera = new PerspectiveCamera(
            lens.fieldOfViewDegrees,
            lens.aspect,
            0.1,
            500,
        );
        camera.position.copy(shot.eye);
        camera.lookAt(shot.target);
        camera.updateMatrixWorld();
        const spot = setup.place;
        expect(new Vector3().copy(spot).project(camera).x).toBeCloseTo(
            -0.34,
            1,
        );
        if (key === "pearlBloom") {
            expect(shot.eye.y).toBeCloseTo(4.36);
            expect(shot.target.z).toBeCloseTo(setup.place.z);
            expect(shot.target.y).toBeCloseTo(2.45);
        }
    }
});

it.each([15, 26, 40])(
    "centres the car vertically while the lens is at %i degrees",
    (fieldOfViewDegrees) => {
        const shot = createShowroomShot();
        for (const setup of [
            inspectionSetups.predator,
            inspectionSetups.nightTide,
        ]) {
            for (const aspect of [1.6, 16 / 9, 3440 / 1440]) {
                useShowroom.setState({ isShown: true, setup });
                placeShowroomCamera({ fieldOfViewDegrees, aspect }, shot);
                const camera = new PerspectiveCamera(
                    fieldOfViewDegrees,
                    aspect,
                    0.1,
                    500,
                );
                camera.position.copy(shot.eye);
                camera.lookAt(shot.target);
                camera.updateMatrixWorld();
                const centre = new Vector3().copy(setup.place);
                centre.y += 0.25;
                expect(Math.abs(centre.project(camera).y)).toBeLessThan(0.05);
            }
        }
    },
);

it("eases out to fit the studio wake and holds that framing across boost cutoff", () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(1000);
    const setup = inspectionSetups.predator;
    const lens = { aspect: 16 / 9, fieldOfViewDegrees: 15 };
    const shot = createShowroomShot();
    const distance = (ms: number) => {
        time.mockReturnValue(1000 + ms);
        placeShowroomCamera(lens, shot);
        return shot.eye.distanceTo(shot.target);
    };
    useShowroom.setState({ isShown: true, setup });
    const idle = distance(0);
    useShowroom.setState({ boostUntil: 2600 });
    expect(distance(0)).toBeCloseTo(idle);
    const full = distance(900);
    expect(full).toBeGreaterThan(1.8 * idle);
    expect(distance(1600)).toBeCloseTo(full);
    expect(distance(1700)).toBeGreaterThan(0.94 * full);
    expect(distance(2400)).toBeCloseTo(idle);
});

it("keeps the same framing on a second press and eases home after a manual turn", () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(1000);
    const shot = createShowroomShot();
    const distance = () => {
        placeShowroomCamera({ aspect: 16 / 9, fieldOfViewDegrees: 15 }, shot);
        return shot.eye.distanceTo(shot.target);
    };
    useShowroom.setState({ isShown: true, setup: inspectionSetups.predator });
    const parked = distance();
    const play = () => runPlay({ kind: PreviewPlay.Boost });
    play();
    time.mockReturnValue(1900);
    const wide = distance();
    play();
    expect(distance()).toBeCloseTo(wide);
    time.mockReturnValue(3800);
    const returning = distance();
    expect(returning).toBeLessThan(wide);
    addTurn(0.1);
    expect(distance()).toBeCloseTo(returning);
    time.mockReturnValue(4000);
    expect(distance()).toBeLessThan(returning);
    const interrupted = distance();
    play();
    expect(distance()).toBeCloseTo(interrupted);
    time.mockReturnValue(4900);
    addTurn(Math.PI / 6);
    expect(distance()).toBeCloseTo(wide);
    time.mockReturnValue(5800);
    expect(distance()).toBeCloseTo(parked);
});
