// @vitest-environment node
import { afterEach, beforeEach, expect, it } from "vitest";
import {
    AimDepth,
    coreGame,
    createGameWorld,
    setCameraAim,
    type ViewWriter,
} from "@spawnite/engine";
import {
    advanceCameraAim,
    CameraTrait,
    type AimLive,
} from "@spawnite/engine/core";
import {
    openViewWriter,
    type WritableWorld as World,
} from "@spawnite/engine/testing";
import {
    aimLensDegrees,
    aimLensSeconds,
    scopeLensDegrees,
    aimReleaseSeconds,
    shoulderFraming,
    WeaponId,
} from "../../src/weapons/arms";
import { writeAim } from "../../src/weapons/aim";

//  The aim's camera in and out: in over the gun's raise, back to the hip
//  over the release, whether the game lets go or the engine does.

const frame = 1 / 60;
/** The hip framing the blend back lands on: Last Light's eye 5.9 m out. */
const live: AimLive = {
    distance: 5.9,
    shoulderOffset: 0.6,
    pivotRise: 0,
    eyeLineShare: 0,
};

let world: World;
let view: ReturnType<typeof openViewWriter>;
let writer: ViewWriter;
beforeEach(() => {
    world = createGameWorld(coreGame);
    world.spawn(CameraTrait);
    view = openViewWriter(world);
    writer = view.writer;
});
afterEach(() => {
    view.close();
    world.destroy();
});

/** Steps the aim's blend `seconds` on whole frames, as the follow camera
 *  does each frame, and hands back the last pose. */
function stepAim(seconds: number) {
    const camera = world.queryFirst(CameraTrait)!;
    let pose = null;
    for (let at = 0; at < seconds - 1e-9; at += frame)
        pose = advanceCameraAim(writer, camera, {
            live,
            deltaSeconds: frame,
            snap: false,
        });
    return pose;
}

/** The seconds a release from the shoulder takes to land, on whole frames. */
function measureRelease(release: () => void) {
    writeAim(writer, WeaponId.Revolver);
    stepAim(0.5);
    release();
    let seconds = 0;
    while (stepAim(frame) !== null) seconds += frame;
    return seconds;
}

it("brings the eye to the shoulder over the aim's blend", () => {
    writeAim(writer, WeaponId.Revolver);
    expect(stepAim(aimLensSeconds + frame)).toMatchObject({
        shoulderWeight: 1,
    });
});

it("lets the eye back to the hip over the release", () => {
    const seconds = measureRelease(() => writeAim(writer, null));
    expect(seconds).toBeCloseTo(aimReleaseSeconds, 1);
});

it("takes the same release when the engine lets the aim go itself, as on Escape or a lost focus", () => {
    const seconds = measureRelease(() => setCameraAim(writer, AimDepth.Off));
    expect(seconds).toBeCloseTo(aimReleaseSeconds, 1);
});

/** The aim's width across 16:9 in degrees: the zoom `writeAim` laid over
 *  a hip lens of `hipDegrees`. */
function readAimedDegrees(hipDegrees: number) {
    const zoom =
        world.queryFirst(CameraTrait)?.get(CameraTrait)?.aimFraming?.zoom ?? 1;
    return (
        (2 * Math.atan(Math.tan((hipDegrees * Math.PI) / 360) / zoom) * 180) /
        Math.PI
    );
}

it("aims through the scope's own 52 degree lens from the long gun's heavy refit, and never before it", () => {
    for (const hip of [72, 102]) {
        writeAim(writer, WeaponId.HeartwoodRifle, hip);
        expect(readAimedDegrees(hip)).toBeCloseTo(scopeLensDegrees, 6);
        writeAim(writer, WeaponId.Rifle, hip);
        expect(readAimedDegrees(hip)).toBeCloseTo(aimLensDegrees, 6);
    }
    expect(scopeLensDegrees).toBe(52);
});

it("frames the shoulder aim close behind and above the shoulder, through the aim's own 62 degree lens at a hip lens of 72 or 102", () => {
    for (const hip of [72, 102]) {
        writeAim(writer, WeaponId.Revolver, hip);
        const framing = world
            .queryFirst(CameraTrait)
            ?.get(CameraTrait)?.aimFraming;
        expect(framing?.distance).toBe(shoulderFraming.distance);
        expect(readAimedDegrees(hip)).toBeCloseTo(aimLensDegrees, 6);
    }
    //  Close: under 1.25 m back, about half the hip's 2.03.
    expect(shoulderFraming.distance).toBeLessThan(1.25);
    expect(shoulderFraming.pivotRise).toBeGreaterThan(0);
    expect(aimLensDegrees).toBe(62);
});

it("takes the hip's own lens where it is narrower than the aim's", () => {
    writeAim(writer, WeaponId.Revolver, 55);
    expect(readAimedDegrees(55)).toBeCloseTo(55, 6);
});

it("eases the eye in and out over 0.3 s for the revolver and the rifle", () => {
    for (const gun of [WeaponId.Revolver, WeaponId.Rifle]) {
        writeAim(writer, gun);
        const framing = world
            .queryFirst(CameraTrait)
            ?.get(CameraTrait)?.aimFraming;
        expect(framing?.blendSeconds).toBe(0.3);
        expect(framing?.blendOutSeconds).toBe(0.3);
    }
    expect(aimLensSeconds).toBe(0.3);
});

it("stands the eye back by the lens's zoom over the 72 degrees the close framing was fitted at, 0.95 m back there, so his head and the gun keep the framing's places", () => {
    const fitted =
        Math.tan((72 * Math.PI) / 360) /
        Math.tan((aimLensDegrees * Math.PI) / 360);
    expect(shoulderFraming.distance / fitted).toBeCloseTo(0.95, 6);
    expect(shoulderFraming.shoulderOffset).toBe(0.4);
    expect(shoulderFraming.pivotRise).toBe(0.2);
});

it("keeps the shoulder framing through the scope's own lens", () => {
    writeAim(writer, WeaponId.HeartwoodRifle, 72);
    const framing = world.queryFirst(CameraTrait)?.get(CameraTrait)?.aimFraming;
    expect(framing?.distance).toBe(shoulderFraming.distance);
    expect(framing?.shoulderOffset).toBe(shoulderFraming.shoulderOffset);
    expect(framing?.pivotRise).toBe(shoulderFraming.pivotRise);
    expect(readAimedDegrees(72)).toBeCloseTo(scopeLensDegrees, 6);
});

/** The eye's distance each frame for `seconds`, the last frame's pose
 *  carried while the blend lands on null. */
function readDistances(seconds: number) {
    const camera = world.queryFirst(CameraTrait)!;
    const distances: number[] = [];
    for (let at = 0; at < seconds - 1e-9; at += frame) {
        const pose = advanceCameraAim(writer, camera, {
            live,
            deltaSeconds: frame,
            snap: false,
        });
        distances.push(pose?.distance ?? live.distance);
    }
    return distances;
}

/** The largest change from one frame to the next. */
const readLargestStep = (distances: number[]) =>
    Math.max(
        ...distances.slice(1).map((d, i) => Math.abs(d - (distances[i] ?? d))),
    );

it("eases a quick tap of the aim in and back out with no jump, from wherever the eye stood", () => {
    writeAim(writer, WeaponId.Rifle);
    const inward = readDistances(0.06);
    writeAim(writer, null);
    const outward = readDistances(aimReleaseSeconds + 0.1);
    const all = [live.distance, ...inward, ...outward];
    //  The ease's own steepest frame, the whole move over the raise:
    //  a cubic's start runs three times the mean.
    const steepest =
        ((3 * (live.distance - shoulderFraming.distance)) / aimLensSeconds) *
        frame;
    expect(readLargestStep(all)).toBeLessThanOrEqual(steepest + 1e-6);
    expect(Math.min(...all)).toBeGreaterThan(shoulderFraming.distance);
    expect(outward.at(-1)).toBeCloseTo(live.distance, 6);
});

it("holds the eye where it stands through a gun swap while aimed", () => {
    writeAim(writer, WeaponId.Rifle);
    readDistances(0.5);
    writeAim(writer, WeaponId.Revolver);
    const after = readDistances(0.3);
    expect(Math.max(...after) - Math.min(...after)).toBeLessThan(1e-9);
    expect(after[0]).toBeCloseTo(shoulderFraming.distance, 6);
});
