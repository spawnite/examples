// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { type CameraProps } from "@spawnite/engine";
import { game } from "../../src/game";
import { downedClip, getUpClip } from "../../src/deep/knockout";
import {
    forestEdgeCamera,
    forestEdgeCameraReach,
    playLens,
} from "../../src/scenes/forestEdgeCamera";
import {
    PlayCamera,
    downedDistanceShare,
    lowGetUpSeconds,
    isLowGetUp,
    readPlayLensCamera,
} from "../../src/camera/playLens";
import { readHipLensDegrees } from "../../src/weapons/aim";
import { holdPlayCameraReach } from "../../src/camera/playCameraReach";

//  The play camera on its one lens, stood back over a knocked-out keeper.
//  The engine's camera records the props it is given.
const cameraProps = vi.hoisted(() => [] as CameraProps[]);
//  Whether the local keeper lies knocked out, as the camera reads it.
const downed = vi.hoisted(() => ({ isDown: false, isRising: false }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => undefined,
    useHas: () => downed.isDown,
    useWorldRead: () => downed.isRising,
    Camera: (props: CameraProps) => {
        cameraProps.push(props);
        return null;
    },
}));

afterEach(() => {
    cleanup();
    cameraProps.length = 0;
    downed.isDown = false;
    downed.isRising = false;
});

/** Half the screen's width over the eye's distance, which sets how wide
 *  the keeper draws. */
const keeperScale = (fieldOfView: number, distance: number) =>
    1 / (Math.tan(MathUtils.degToRad(fieldOfView) / 2) * distance);

it("updates the projection at the cut and restores the camera's own reach", () => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 720);
    const reach = holdPlayCameraReach(camera);
    const projection = camera.projectionMatrix.clone();

    expect(reach.fullReach).toBe(720);
    reach.setReach(95);
    expect(camera.far).toBe(95);
    expect(new Vector3(0, 0, -95).project(camera).z).toBeCloseTo(1, 8);
    expect(new Vector3(0, 0, -96).project(camera).z).toBeGreaterThan(1);

    reach.setReach(80);
    expect(camera.far).toBe(80);
    expect(new Vector3(0, 0, -80).project(camera).z).toBeCloseTo(1, 8);

    reach.setReach();
    expect(camera.far).toBe(720);
    expect(camera.projectionMatrix).toEqual(projection);
});

it("binds no key to the play camera's lens", () => {
    expect(game.composition.bindings.byKey.get("F7")).toBeUndefined();
});

it("stands the camera on the game's lens, the camera's figure", () => {
    expect(readPlayLensCamera(playLens)).toMatchObject({
        fieldOfView: forestEdgeCamera.fieldOfView,
        distance: forestEdgeCamera.distance,
        minDistance: forestEdgeCamera.distance,
        maxDistance: forestEdgeCamera.distance,
    });
    expect(playLens).toEqual({ fieldOfView: 90, distance: 2.03 });
});

it("mounts the camera on the lens and its distance, keeping the pitch it is given", () => {
    render(<PlayCamera {...forestEdgeCamera} pitch={8} />);
    expect(cameraProps.at(-1)).toMatchObject({
        fieldOfView: playLens.fieldOfView,
        distance: playLens.distance,
        minDistance: playLens.distance,
        maxDistance: playLens.distance,
        pitch: 8,
    });
});

it("pulls the eye back over a knocked-out keeper, and in again as he stands", () => {
    downed.isDown = true;
    const { rerender } = render(<PlayCamera {...forestEdgeCamera} />);
    const down = playLens.distance * downedDistanceShare;
    expect(cameraProps.at(-1)).toMatchObject({
        fieldOfView: playLens.fieldOfView,
        distance: down,
        minDistance: down,
        maxDistance: down,
    });
    downed.isDown = false;
    rerender(<PlayCamera {...forestEdgeCamera} />);
    expect(cameraProps.at(-1)?.distance).toBe(playLens.distance);
});

it("reads the get-up's low part from the play's own time", () => {
    const play = { name: getUpClip, atSeconds: 10 };
    expect(isLowGetUp(play, 10.1)).toBe(true);
    expect(isLowGetUp(play, 10 + lowGetUpSeconds - 0.01)).toBe(true);
    expect(isLowGetUp(play, 10 + lowGetUpSeconds + 0.01)).toBe(false);
    expect(isLowGetUp({ name: downedClip, atSeconds: 10 }, 10.1)).toBe(false);
    expect(isLowGetUp(undefined, 10.1)).toBe(false);
});

it("holds the downed distance while the get-up's low part plays", () => {
    downed.isRising = true;
    const { rerender } = render(<PlayCamera {...forestEdgeCamera} />);
    expect(cameraProps.at(-1)?.distance).toBe(
        playLens.distance * downedDistanceShare,
    );
    downed.isRising = false;
    rerender(<PlayCamera {...forestEdgeCamera} />);
    expect(cameraProps.at(-1)?.distance).toBe(playLens.distance);
});

it("keeps the keeper's size on screen within 1% of the 72 degree frame it was set at", () => {
    expect(
        keeperScale(playLens.fieldOfView, playLens.distance) /
            keeperScale(72, 2.8),
    ).toBeCloseTo(1, 1);
});

it("keeps the young growth clear past the eye, at the 2.84 m the map was planted to", () => {
    expect(forestEdgeCameraReach).toBeCloseTo(
        Math.hypot(2.8, forestEdgeCamera.shoulderOffset),
    );
    expect(forestEdgeCameraReach).toBeGreaterThan(
        Math.hypot(playLens.distance, forestEdgeCamera.shoulderOffset),
    );
});

it("reads the hip lens from the camera, unless the player's own Field of view replaces it", () => {
    expect(readHipLensDegrees(null)).toBe(playLens.fieldOfView);
    expect(readHipLensDegrees(95)).toBe(95);
    expect(readHipLensDegrees(30)).toBe(forestEdgeCamera.minFieldOfView);
    //  The store keeps a figure another camera offered; this one draws its
    //  own widest.
    expect(readHipLensDegrees(140)).toBe(forestEdgeCamera.maxFieldOfView);
});
