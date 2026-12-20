// @vitest-environment node
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { useEffect } from "react";
import { Vector3, type Object3D } from "three";
import { expect, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
import { BurntCampYards } from "../../src/landmarks/BurntCampYards";
import { smokeSeenReach } from "../../src/landmarks/smokeReach";

//  What reaches each camp's smoke emitter as the camera and the camps
//  change: its rate by day and by night.

//  A smoke column stands as an empty group marked with its rate.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { createElement } = await import("react");
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Emitter: ({ rateMultiplier }: { rateMultiplier?: unknown }) =>
            createElement("group", {
                userData: { isSmoke: true, rate: rateMultiplier },
            }),
        PointLight: () => null,
    };
});

vi.mock("../../src/landmarks/LandmarkGround", async (importOriginal) => {
    const { MeshBasicMaterial } = await import("three");
    return {
        ...(await importOriginal<
            typeof import("../../src/landmarks/LandmarkGround")
        >()),
        //  Its painted ground draws on a canvas, which a node page has not.
        createGroundPatchMaterial: () => new MeshBasicMaterial(),
    };
});

const it = test;

type Point = [number, number, number];

/** Stands the page's camera at `x` on the ground's line. */
function CameraAt({ x }: { x: number }) {
    const camera = useThree((state) => state.camera);
    useEffect(() => {
        camera.position.set(x, 2, 0);
        camera.updateMatrixWorld();
    }, [camera, x]);
    return null;
}

/** Each smoke column mounted, by the x it stands at, with its rate. */
function readSmoke(root: Object3D) {
    root.updateMatrixWorld(true);
    const smoke = new Map<number, unknown>();
    root.traverse((node) => {
        if (!node.userData.isSmoke) return;
        smoke.set(
            Math.round(node.getWorldPosition(new Vector3()).x),
            node.userData.rate,
        );
    });
    return smoke;
}

function Camps({ embers, x }: { embers: Point[]; x: number }) {
    return (
        <>
            <CameraAt x={x} />
            <BurntCampYards
                sites={[]}
                readHeight={() => 0}
                camps={{ props: [], embers, solids: [], canvases: [] }}
            />
        </>
    );
}

it("gives each camp's emitter its rate by day and none by night, thinning it past the fade and keeping it at none to the leave reach", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const near: Point = [0, 0, 0];
    const fading: Point = [smokeSeenReach - 25, 0, 0];
    const embers = [near, fading];
    const page = await create(
        <WorldProvider world={world}>
            <Camps embers={embers} x={0} />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(2, 0.3));
    expect(readSmoke(page.scene.instance)).toEqual(
        new Map([
            [0, { day: 1, night: 0 }],
            [smokeSeenReach - 25, { day: 0.5, night: 0 }],
        ]),
    );
    //  Stepped back so the near camp stands 10 m past the seen reach: it
    //  stays mounted and emits nothing.
    await act(async () =>
        page.update(
            <WorldProvider world={world}>
                <Camps embers={embers} x={-(smokeSeenReach + 10)} />
            </WorldProvider>,
        ),
    );
    await act(async () => page.advanceFrames(2, 0.3));
    expect(readSmoke(page.scene.instance).get(0)).toEqual({
        day: 0,
        night: 0,
    });
    expect(readSmoke(page.scene.instance).has(smokeSeenReach - 25)).toBe(false);
    await act(async () => page.unmount());
});

it("keeps each rate with its own camp when the camps shrink or reorder", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const near: Point = [0, 0, 0];
    const fading: Point = [smokeSeenReach - 25, 0, 0];
    const page = await create(
        <WorldProvider world={world}>
            <Camps embers={[near, fading]} x={0} />
        </WorldProvider>,
    );
    await act(async () => page.advanceFrames(2, 0.3));
    expect(readSmoke(page.scene.instance).size).toBe(2);
    //  Reordered before the next pick: no camp takes the other's rate.
    await act(async () =>
        page.update(
            <WorldProvider world={world}>
                <Camps embers={[fading, near]} x={0} />
            </WorldProvider>,
        ),
    );
    const reordered = readSmoke(page.scene.instance);
    if (reordered.has(0))
        expect(reordered.get(0)).toEqual({ day: 1, night: 0 });
    if (reordered.has(smokeSeenReach - 25))
        expect(reordered.get(smokeSeenReach - 25)).toEqual({
            day: 0.5,
            night: 0,
        });
    //  Shrunk to the fading camp alone before the next pick: no column
    //  stands for a camp that is gone, and the page draws on.
    await act(async () =>
        page.update(
            <WorldProvider world={world}>
                <Camps embers={[fading]} x={0} />
            </WorldProvider>,
        ),
    );
    expect(readSmoke(page.scene.instance).has(0)).toBe(false);
    await act(async () => page.advanceFrames(2, 0.3));
    expect(readSmoke(page.scene.instance)).toEqual(
        new Map([[smokeSeenReach - 25, { day: 0.5, night: 0 }]]),
    );
    await act(async () => page.unmount());
});
