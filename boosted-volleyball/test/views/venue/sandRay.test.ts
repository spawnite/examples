// @vitest-environment node
import { PerspectiveCamera, Vector3 } from "three";
import { vec3 } from "three/tsl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { it as worldTest } from "@spawnite/engine/testing";
import { HomePage, useHomePage } from "../../../src/lobby/homePage";
import { LobbyTrait, LobbyView } from "../../../src/lobby/lobbyRecord";
import {
    createLobbyCameraHold,
    placeLobbyCamera,
    readHomeLensDegrees,
} from "../../../src/views/camera/lobbyCamera";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";
import { homeStage, practiceStep } from "../../../src/views/lobby/lobbyStage";
import { readGrains } from "../../../src/views/court/sandGrain";
import { readSandRay } from "../../../src/views/venue/sandRay";
import { beachView } from "../../../src/views/light/seasideLight";

//  The beach's grain lies on rays from an eye. Where that eye is not the
//  camera's, each grain smears into a streak, so these read the material's
//  own nodes on the CPU and measure a grain's shape on the screen.

/** The parts of a shader node the rays are built from. */
interface RayNode {
    type?: string;
    value?: number | { toArray: () => number[] };
    op?: string;
    method?: string;
    components?: string;
    node?: RayNode;
    nodes?: RayNode[];
    aNode?: RayNode;
    bNode?: RayNode;
    cNode?: RayNode;
}

const operators: Readonly<Record<string, (a: number, b: number) => number>> = {
    "+": (a, b) => a + b,
    "-": (a, b) => a - b,
    "*": (a, b) => a * b,
    "/": (a, b) => a / b,
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const methods: Readonly<Record<string, (...each: number[]) => number>> = {
    max: Math.max,
    min: Math.min,
    negate: (a) => -a,
    clamp: (a, low, high) => Math.min(high, Math.max(low, a)),
    mix: (a, b, share) => a + (b - a) * share,
    smoothstep: (low, high, at) => {
        const share = clamp01((at - low) / (high - low));
        return share * share * (3 - 2 * share);
    },
};

/** Works `node` out, one number for each of its components. */
function solve(node: RayNode): number[] {
    const { value, components, op, method } = node;
    if (value !== undefined)
        return typeof value === "number" ? [value] : value.toArray();
    if (components && node.node) {
        const from = solve(node.node);
        return components.split("").map((axis) => from["xyzw".indexOf(axis)]);
    }
    if (node.nodes) return node.nodes.flatMap(solve);
    const parts = [node.aNode, node.bNode, node.cNode]
        .filter((part) => part != null)
        .map(solve);
    if (method === "length") return [Math.hypot(...parts[0])];
    const work = (op && operators[op]) || (method && methods[method]);
    if (work) {
        const count = Math.max(...parts.map((part) => part.length));
        return Array.from({ length: count }, (_, index) =>
            work(...parts.map((part) => part[part.length > 1 ? index : 0])),
        );
    }
    if (node.node) return solve(node.node);
    throw new Error(`No way to work out ${node.type ?? "a node"}.`);
}

const toNode = (at: Vector3) => vec3(at.x, at.y, at.z);

function readRay(at: Vector3, camera: PerspectiveCamera) {
    const seen = at.clone().applyMatrix4(camera.matrixWorldInverse);
    const { ray, shore, shoreUv } = readSandRay({
        at: toNode(at),
        camera: toNode(camera.position),
        seen: toNode(seen),
    });
    const [x, y] = solve(ray);
    return { x, y, shore: solve(shore)[0], shoreUv };
}

/** The level sand under a point of the screen. */
function readGround(camera: PerspectiveCamera, x: number, y: number) {
    const down = new Vector3(x, y, 0.5).unproject(camera).sub(camera.position);
    return down
        .multiplyScalar(-camera.position.y / down.y)
        .add(camera.position);
}

/** How many times as long as wide a round grain is drawn at a point of
 *  the screen, and how many fit its height. */
function measureGrain(camera: PerspectiveCamera, x: number, y: number) {
    const step = 1e-4;
    const here = readRay(readGround(camera, x, y), camera);
    const right = readRay(readGround(camera, x + step, y), camera);
    const up = readRay(readGround(camera, x, y + step * camera.aspect), camera);
    const a = (right.x - here.x) / step;
    const b = (up.x - here.x) / step;
    const c = (right.y - here.y) / step;
    const d = (up.y - here.y) / step;
    const sum = a * a + b * b + c * c + d * d;
    const area = Math.abs(a * d - b * c);
    const long =
        (sum + Math.sqrt(Math.max(0, sum * sum - 4 * area * area))) / 2;
    return { stretch: long / area, scale: Math.sqrt(area) };
}

const points = [-0.9, -0.4, 0, 0.4, 0.9].flatMap((x) =>
    [-0.97, -0.8, -0.6, -0.45].map((y) => ({ x, y })),
);

/** The lobby's camera at rest on `page`. */
function settle(
    world: Parameters<typeof placeLobbyCamera>[0],
    page: HomePage,
    aspect: number,
) {
    useHomePage.getState().setPage(page);
    const shot = createLobbyShot();
    const lens = {
        frameHeight: 1080 * Math.min(1, aspect / (16 / 9)),
        deltaSeconds: 1 / 60,
        isLeaverHome: false,
        isStill: false,
    };
    placeLobbyCamera(world, createLobbyCameraHold(), lens, shot);
    return aim(shot.eye, shot.target, aspect);
}

/** The home's lens at `eye`, as the engine fits it to a window. */
function aim(eye: Vector3, target: Vector3, aspect: number) {
    const degrees = readHomeLensDegrees(aspect);
    const wide = Math.tan((degrees * Math.PI) / 360);
    const high = (wide * 9) / 16;
    const camera = new PerspectiveCamera(
        (Math.atan(high) * 360) / Math.PI,
        aspect,
        0.1,
        500,
    );
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return camera;
}

describe("the beach grain's rays", () => {
    beforeEach(() => {
        beachView.value = 1;
    });
    afterEach(() => {
        beachView.value = 0;
        useHomePage.getState().setPage(HomePage.Modes);
    });

    worldTest.for([HomePage.Modes, HomePage.Training])(
        "resolves fine grains beside the wash at 1080p on %s",
        (page, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const camera = settle(world, page, 16 / 9);
            const width = readGrains().image.width;
            // The same patch of level sand just above the slope in both
            // shots. A texel should cover one or two pixels at this lens.
            const at = new Vector3(-48.6, 0, -47.1);
            const { x, y } = at.clone().project(camera);
            const next = readGround(camera, x + 2 / 1920, y);
            const [u, v] = solve(readRay(at, camera).shoreUv);
            const [right, up] = solve(readRay(next, camera).shoreUv);
            const texelsPerPixel = Math.hypot(right - u, up - v) * width;
            expect(texelsPerPixel).toBeGreaterThanOrEqual(0.5);
            expect(texelsPerPixel).toBeLessThanOrEqual(1);
        },
    );

    worldTest(
        "draws round grains on the Practice page at every window shape, at Home's size",
        ({ createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            for (const aspect of [
                1,
                4 / 3,
                16 / 10,
                16 / 9,
                3440 / 1440,
                32 / 9,
            ]) {
                const practice = settle(world, HomePage.Training, aspect);
                const home = settle(world, HomePage.Modes, aspect);
                for (const { x, y } of points) {
                    const grain = measureGrain(practice, x, y);
                    expect(grain.stretch).toBeLessThan(1.15);
                    const kept = measureGrain(home, x, y);
                    expect(kept.stretch).toBeLessThan(1.15);
                    expect(grain.scale / kept.scale).toBeGreaterThan(0.9);
                    expect(grain.scale / kept.scale).toBeLessThan(1.1);
                }
            }
        },
    );

    worldTest.for([HomePage.Modes, HomePage.Training])(
        "pins each grain to the sand near the %s end of the Practice slide",
        (page, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const still = settle(world, page, 16 / 9);
            const direction = page === HomePage.Modes ? 1 : -1;
            for (const share of [0.005, 0.01, 0.015]) {
                const eye = still.position
                    .clone()
                    .addScaledVector(practiceStep, direction * share);
                const moved = aim(eye, homeStage.target, 16 / 9);
                for (const { x, y } of points) {
                    const at = readGround(still, x, y);
                    const before = readRay(at, still);
                    const after = readRay(at, moved);
                    expect(after.x).toBeCloseTo(before.x, 6);
                    expect(after.y).toBeCloseTo(before.y, 6);
                }
            }
        },
    );

    worldTest(
        "keeps the grains from smearing all the way between the two pages",
        ({ createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view: LobbyView.Menu }));
            const home = settle(world, HomePage.Modes, 16 / 9).position;
            const practice = settle(world, HomePage.Training, 16 / 9).position;
            for (let share = 0; share <= 1; share += 0.1) {
                const eye = home.clone().lerp(practice, share);
                const camera = aim(
                    eye,
                    eye.clone().add(new Vector3(30, 2.6 * share + 1.3, 0.6)),
                    16 / 9,
                );
                for (const { x, y } of points)
                    expect(measureGrain(camera, x, y).stretch).toBeLessThan(
                        1.8,
                    );
            }
        },
    );

    it("leaves Home's own grain where it lay and the Garage on its camera's rays", () => {
        const { eye, target } = homeStage;
        const home = aim(eye, target, 16 / 9);
        for (const { x, y } of points) {
            const at = readGround(home, x, y);
            const ahead = at.x - eye.x;
            const ray = readRay(at, home);
            expect(ray.x).toBeCloseTo((at.z - eye.z) / ahead, 6);
            expect(ray.y).toBeCloseTo(-eye.y / ahead, 6);
            expect(ray.shore).toBeCloseTo(ray.x, 6);
        }
        const garage = aim(
            new Vector3(0, 1, -172),
            new Vector3(0, 0.25, -180),
            16 / 9,
        );
        const at = new Vector3(0.8, 0, -181);
        const seen = at.clone().applyMatrix4(garage.matrixWorldInverse);
        const ray = readRay(at, garage);
        expect(ray.x).toBeCloseTo(seen.x / seen.z, 6);
        expect(ray.y).toBeCloseTo(-seen.y / seen.z, 6);
    });
});
