// @vitest-environment node
import { sendCommand, useCanvasTap } from "@spawnite/engine";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { addCargo } from "@spawnite/engine/carrying";
import { addWorker } from "@spawnite/engine/orders";
import { TutorialTarget, type Tutorial } from "@spawnite/engine/tutorials";
import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import {
    findIslandCrate,
    IslandCrateTrait,
    findPressPart,
    findSocket,
    SocketTrait,
} from "../../src/juice/stations";
import { lime, limeJuice } from "../../src/juice/cargo";
import { OrderKind } from "../../src/workers/helpers";
import { ChoreTutorialTargets } from "../../src/hud/ChoreTutorialTargets";
import { useHud } from "../../src/hud/hudStore";
import { findNearestEmptySocket } from "../../src/juice/chain";
import { plateau, PlotCrop, plotsMiddle, sockets } from "../../src/land/layout";
import { IslandChain } from "../../src/scenes/IslandChain";
import { findTapTarget, TapKind } from "../../src/controls/tap";
import {
    choreTutorials,
    findChoreHoleTap,
    plantTutorial,
    readChoreHole,
    readChoreHoleCircle,
} from "../../src/controls/tutorials";
import { TapTargets } from "../../src/views/TapTargets";
import { workers } from "../../src/workers/workers";
import { join, openBareIslandAt, renderIsland, step } from "../island";

//  A press in the hole a chore step's overlay draws does the step's
//  chore, whatever the island's layout would select there: the crate in
//  front of the press, a ripe tree pressed on its crown, or the ground
//  round a far tree inside the least hole the overlay draws.

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    //  The options the view hands the canvas, which the test taps through.
    useCanvasTap: vi.fn(),
    useCharacter: () => seat.character,
    usePlayer: () => seat.player,
    //  The order a tap sends, which the test reads rather than runs.
    sendCommand: vi.fn(async () => ({ status: "accepted" })),
}));
vi.mock("@react-three/fiber", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/fiber")>()),
    //  The page's camera and canvas, which a headless scene has not.
    useFrame: vi.fn(),
    useThree: (select: (state: typeof view) => unknown) => select(view),
}));
vi.mock("../../src/hud/crew", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/crew")>()),
    findSeated: () => seat.player,
}));
vi.mock("@spawnite/engine/tutorials", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/tutorials")>()),
    useActiveTutorial: () => activeTutorial,
    //  The hole each step's pointer frames, which the test reads.
    TutorialTarget: vi.fn(() => null),
}));

let seat = {} as ReturnType<typeof join>;
let activeTutorial: Tutorial | null = null;

/** The core frame's eye, which the island's camera opens on. */
const eye = new Vector3(1, 51, 68);

/** The canvas, a phone held sideways, in CSS pixels. */
const canvasSize = { width: 800, height: 360 };

/** The page's camera and canvas as the view reads them. */
const view = {
    camera: new PerspectiveCamera(
        40,
        canvasSize.width / canvasSize.height,
        0.1,
        1000,
    ),
    size: canvasSize,
    get: () => view,
};

/** Turns the scene's camera at `from` to `toward`. */
function aim(from: Vector3, toward: Vector3) {
    const { camera } = view;
    camera.position.copy(from);
    camera.lookAt(toward);
    camera.updateMatrixWorld();
}

/** The ray from the scene's camera through the canvas point `x`, `y`. */
function rayAtPixel(x: number, y: number) {
    const caster = new Raycaster();
    caster.setFromCamera(
        new Vector2(
            (x / canvasSize.width) * 2 - 1,
            1 - (y / canvasSize.height) * 2,
        ),
        view.camera,
    );
    return caster.ray.clone();
}

/** The canvas point the scene's camera shows `point` at. */
function readPixel(point: Vector3) {
    const projected = point.clone().project(view.camera);
    return {
        x: ((projected.x + 1) / 2) * canvasSize.width,
        y: ((1 - projected.y) / 2) * canvasSize.height,
    };
}

/** The ray from the scene's camera through `point`. */
function rayThrough(point: Vector3) {
    const { x, y } = readPixel(point);
    return rayAtPixel(x, y);
}

afterEach(() => {
    activeTutorial = null;
    useHud.getState().select(null);
    vi.clearAllMocks();
});

/** The island at level 2, with its west press, the page's player and the
 *  player's own islander, and the view that turns a tap into an order,
 *  mounted while `tutorial`'s step shows, its camera on the core frame. */
async function openWithTaps(tutorial: Tutorial) {
    activeTutorial = tutorial;
    const island = await openBareIslandAt(
        2,
        null,
        undefined,
        undefined,
        undefined,
        {
            scene: () => (
                <>
                    <IslandChain />
                    <TapTargets />
                    <ChoreTutorialTargets />
                </>
            ),
        },
    );
    seat = join(island.world);
    addWorker(requireAuthority(island.world), seat.character);
    step(island.world);
    const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
    return { world: island.world, onTap };
}

/** A ripe lime on socket 0's tree, which the pick step points at. */
async function ripenTree(world: Parameters<typeof step>[0]) {
    const tree = findSocket(world, 0)!;
    setTrait(requireAuthority(world), tree, SocketTrait, { planted: true });
    addCargo(requireAuthority(world), tree, [{ cargo: lime }]);
    step(world);
    await renderIsland(world);
}

it("opens the highlighted plot even at the edge of the plant hole", async () => {
    const { world, onTap } = await openWithTaps(plantTutorial);
    const index = findNearestEmptySocket(world, {
        from: plotsMiddle,
        fruit: PlotCrop.Lime,
    })!;
    const [x, z] = sockets[index].spot;
    const centre = new Vector3(x, plateau, z);
    aim(eye, centre);
    const pixel = readPixel(centre);
    // At this distance the ring is narrower than the engine's 32 px touch radius.
    const ray = rayAtPixel(pixel.x - 30, pixel.y);
    const target = findTapTarget(world, ray, { isRingShown: true });
    const plot = { kind: TapKind.Socket, index };
    expect(target).not.toEqual(plot);
    onTap({ target, ray } as never);
    expect(useHud.getState().selection).toEqual(plot);
    expect(sendCommand).not.toHaveBeenCalled();
});

it("sends the carry step's order for a press in its hole that the crate in front of the press would take", async () => {
    const { world, onTap } = await openWithTaps(
        choreTutorials[OrderKind.Carry],
    );
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice }],
    );
    step(world);
    setTrait(
        requireAuthority(world),
        findIslandCrate(world)!,
        IslandCrateTrait,
        { count: 1 },
    );
    const { position } = readChoreHole(OrderKind.Carry, 0);
    aim(eye, new Vector3(...position));
    //  On the ground at the hut's front, inside the step's own sphere.
    const front = rayThrough(new Vector3(-5, plateau, 1.6));
    expect(findTapTarget(world, front)?.kind).toBe(TapKind.Crate);

    onTap({ target: findTapTarget(world, front), ray: front } as never);

    expect(vi.mocked(sendCommand)).toHaveBeenCalledWith(
        world,
        workers.commands.sendOrder,
        { kind: OrderKind.Carry, index: 0 },
    );
    expect(useHud.getState().selection).toEqual({
        kind: TapKind.Press,
        index: 0,
    });
});

it("frames a ripe tree whole in the pick step's hole, and sends its pick for a press on its crown", async () => {
    const { world, onTap } = await openWithTaps(choreTutorials[OrderKind.Pick]);
    await ripenTree(world);
    const [x, z] = sockets[0].spot;
    //  The hole the page draws round the tree: its foot and its crown's
    //  top, 4.4 m up, both inside it.
    const props = vi
        .mocked(TutorialTarget)
        .mock.calls.map(([each]) => each)
        .filter((each) => each.tutorial === choreTutorials[OrderKind.Pick])
        .at(-1)!;
    const middle = new Vector3(...props.position!);
    const crown = new Vector3(x, plateau + 4.2, z);
    expect(middle.distanceTo(new Vector3(x, plateau, z))).toBeLessThanOrEqual(
        props.radius,
    );
    expect(middle.distanceTo(crown)).toBeLessThanOrEqual(props.radius);
    aim(eye, middle);

    const ray = rayThrough(crown);
    onTap({ target: findTapTarget(world, ray), ray } as never);

    expect(vi.mocked(sendCommand)).toHaveBeenCalledWith(
        world,
        workers.commands.sendOrder,
        { kind: OrderKind.Pick, index: 0 },
    );
});

it("sends the pick for a press inside the least hole the overlay draws round a far tree", async () => {
    const { world, onTap } = await openWithTaps(choreTutorials[OrderKind.Pick]);
    await ripenTree(world);
    const middle = new Vector3(...readChoreHole(OrderKind.Pick, 0).position);
    //  200 m out, where the tree's sphere spans a few pixels and the
    //  overlay's least hole, 24 px plus 8 px round it, takes over.
    aim(middle.clone().add(new Vector3(0, 120, 160)), middle);
    const { x, y } = readPixel(middle);

    const ray = rayAtPixel(x + 28, y);
    onTap({ target: findTapTarget(world, ray), ray } as never);

    expect(vi.mocked(sendCommand)).toHaveBeenCalledWith(
        world,
        workers.commands.sendOrder,
        { kind: OrderKind.Pick, index: 0 },
    );
});

it("sends the pick for a press that went down in the least hole and drifted past its rim before release", async () => {
    const { world, onTap } = await openWithTaps(choreTutorials[OrderKind.Pick]);
    await ripenTree(world);
    const middle = new Vector3(...readChoreHole(OrderKind.Pick, 0).position);
    aim(middle.clone().add(new Vector3(0, 120, 160)), middle);
    const { x, y } = readPixel(middle);
    const { radius } = readChoreHoleCircle(OrderKind.Pick, 0, view)!;

    //  Down 1 px inside the rim, up 3.5 px on, within the tap's travel.
    const ray = rayAtPixel(x + radius + 2.5, y);
    onTap({ target: findTapTarget(world, ray), ray } as never);

    expect(vi.mocked(sendCommand)).toHaveBeenCalledWith(
        world,
        workers.commands.sendOrder,
        { kind: OrderKind.Pick, index: 0 },
    );
});

it("takes no tap as the step's while its hole's middle is off the canvas, where the hand points from the edge", async () => {
    const { world } = await openWithTaps(choreTutorials[OrderKind.Pick]);
    await ripenTree(world);
    const middle = new Vector3(...readChoreHole(OrderKind.Pick, 0).position);
    //  Turned east until the tree's middle stands 8 px past the left edge.
    let east = 0;
    for (; east < 200; east += 0.05) {
        aim(eye, middle.clone().add(new Vector3(east, 0, 0)));
        if (readPixel(middle).x <= -8) break;
    }
    const ray = rayAtPixel(4, readPixel(middle).y);
    //  Close enough to the tree's sphere that a check in the world, with
    //  no eye on the canvas's edge, would take it.
    expect(ray.distanceToPoint(middle)).toBeLessThan(2.86);

    expect(
        findChoreHoleTap(world, seat.player, {
            chore: OrderKind.Pick,
            ray,
            ...view,
        }),
    ).toBe(-1);
});

it("leaves a tap far from the step's hole to select what it lands on", async () => {
    const { world, onTap } = await openWithTaps(
        choreTutorials[OrderKind.Carry],
    );
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice }],
    );
    step(world);
    aim(eye, new Vector3(...readChoreHole(OrderKind.Carry, 0).position));
    //  The ground east of the main path.
    const far = rayThrough(new Vector3(8, plateau, 14));

    onTap({ target: findTapTarget(world, far), ray: far } as never);

    expect(vi.mocked(sendCommand)).not.toHaveBeenCalled();
});
