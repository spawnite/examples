import { act, create } from "@react-three/test-renderer";
import {
    Box3,
    Frustum,
    MathUtils,
    Matrix4,
    PerspectiveCamera,
    Vector3,
} from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorldDirectoryStatus } from "@spawnite/engine";
import { islandListHoldSeconds } from "../../src/lobby/islandListWait";
import { lobbyCentre, lobbyZoom } from "../../src/lobby/lobbyLayout";
import { LobbyView } from "../../src/lobby/LobbyView";
import { useLobby } from "../../src/lobby/lobbyStore";
import type { LobbyIslandsRead } from "../../src/lobby/useLobbyIslands";

//  From the loading screen's lift until the world directory answers, the
//  player sees the lobby's own sea, never the island behind it: the lobby
//  holds the loading screen while the island list is unanswered, and its
//  camera stands over the lobby's sea from the first frame.

let status = WorldDirectoryStatus.Loading;
/** Whether the lobby's hold on the loading screen holds, by its name. */
const holds = new Map<string, boolean>();

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorldDirectory: () => ({ status, directory: null }),
    useLoadingHold: (name: string, isHolding: boolean) =>
        holds.set(name, isHolding),
}));
const unanswered: LobbyIslandsRead = {
    islands: null,
    readPreview: () => {
        throw new Error("No island is listed.");
    },
    fetched: [],
};
vi.mock("../../src/lobby/useLobbyIslands", () => ({
    useLobbyIslands: () => unanswered,
}));
vi.mock("../../src/lobby/useSail", () => ({
    useTapIsland: () => () => undefined,
}));

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
    status = WorldDirectoryStatus.Loading;
    holds.clear();
    useLobby.setState(useLobby.getInitialState(), true);
});

/** Whether any of the lobby's holds holds the loading screen. */
function isHeld() {
    return [...holds.values()].some(Boolean);
}

it("holds the loading screen over the lobby's sea while the list is unanswered", async () => {
    const renderer = await create(<LobbyView />);
    expect(isHeld()).toBe(true);
    //  The camera looks at the lobby's sea, far north of the island.
    const stand = useLobby.getState().camera;
    expect(stand).not.toBeNull();
    expect(stand!.start.z).toBeLessThan(lobbyCentre[1] / 2);
    expect(stand!.bounds.maxZ).toBeLessThan(lobbyCentre[1] / 2);
    //  Nothing of the lobby's islands draws before the list.
    expect(renderer.scene.children).toHaveLength(0);
    await renderer.unmount();
});

it("lets the loading screen lift once the list is late, still over the lobby's sea", async () => {
    const renderer = await create(<LobbyView />);
    await act(async () => {
        vi.advanceTimersByTime(islandListHoldSeconds * 1000 - 1);
    });
    expect(isHeld()).toBe(true);
    await act(async () => {
        vi.advanceTimersByTime(1);
    });
    expect(isHeld()).toBe(false);
    expect(useLobby.getState().isListLate).toBe(true);
    expect(useLobby.getState().camera!.start.z).toBeLessThan(
        lobbyCentre[1] / 2,
    );
    await renderer.unmount();
});

it("holds nothing once the directory has failed", async () => {
    status = WorldDirectoryStatus.Unavailable;
    const renderer = await create(<LobbyView />);
    expect(isHeld()).toBe(false);
    expect(useLobby.getState().camera).not.toBeNull();
    await renderer.unmount();
});

/** The island and the sea round it, a generous box past its shores. */
const island = new Box3(new Vector3(-120, -5, -120), new Vector3(120, 40, 120));

/** The camera the island's rig stands over the lobby, as `IslandRig`
 *  places it, panned to the bounds' edge nearest the island and zoomed out
 *  as far as the lobby lets it. */
function standNearestIsland(aspect: number) {
    const stand = useLobby.getState().camera!;
    const distance = stand.distance * lobbyZoom.farthest;
    const polarRadians = MathUtils.degToRad(90 - stand.pitchDegrees);
    const target = new Vector3(stand.bounds.maxX, 0, stand.bounds.maxZ);
    const camera = new PerspectiveCamera(stand.fovDegrees, aspect, 0.1, 5000);
    camera.position.set(
        target.x,
        distance * Math.cos(polarRadians),
        target.z + distance * Math.sin(polarRadians),
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
        ),
    );
}

it.each([
    ["upright", 390, 844],
    ["sideways", 844, 390],
])(
    "keeps the island out of the camera's view while the list is out, held %s",
    async (_, width, height) => {
        const renderer = await create(<LobbyView />, { width, height });
        expect(standNearestIsland(width / height).intersectsBox(island)).toBe(
            false,
        );
        await renderer.unmount();
    },
);
