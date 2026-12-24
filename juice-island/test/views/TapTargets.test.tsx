// @vitest-environment node
import {
    CommandStatus,
    Landscape,
    mountHeadlessScene,
    sendCommand,
    useCanvasTap,
} from "@spawnite/engine";
import { settleHeadlessScene } from "@spawnite/engine/testing";
import {
    createGameWorld,
    requireAuthority,
    sendWalk,
    setTrait,
} from "@spawnite/engine/core";
import { Ray, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { addCargo } from "@spawnite/engine/carrying";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import {
    findPressPart,
    findSocket,
    SocketTrait,
} from "../../src/juice/stations";
import { limeJuice } from "../../src/juice/cargo";
import { settleAtLevel, step } from "../island";
import { game } from "../../src/tapGame";
import type { Tutorial } from "@spawnite/engine/tutorials";
import { readTapKey, useHud } from "../../src/hud/hudStore";
import { plateau, type Spot } from "../../src/land/layout";
import { IslandChain } from "../../src/scenes/IslandChain";
import {
    listTargetIslanders,
    TapKind,
    type TapTarget,
} from "../../src/controls/tap";
import { choreTutorials, walkTutorial } from "../../src/controls/tutorials";
import { OrderKind } from "../../src/workers/helpers";
import {
    OrderRefusal,
    readQueuedOrders,
    workers,
} from "../../src/workers/workers";
import { TapTargets } from "../../src/views/TapTargets";

//  A tap on empty ground walks the player's islander to where the tap's
//  ray meets the island, and a tap at the sky walks it nowhere. A tap on
//  a thing with no work says why in its bubble.

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  The commands a tap sends, which the test reads as they run.
        sendCommand: vi.fn(engine.sendCommand),
        //  The options the view hands the canvas, which the test taps through.
        useCanvasTap: vi.fn(),
        useCharacter: () => islander,
        usePlayer: () => seat,
    };
});
vi.mock("@react-three/fiber", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/fiber")>()),
    useFrame: (run: () => void) => {
        frame = run;
    },
    //  The page's camera, which only a chore step's hole reads, and which
    //  the hole's own test in tutorials.test.ts projects for real.
    useThree: (select: (state: { get: () => object }) => unknown) =>
        select({ get: () => ({}) }),
}));
vi.mock("../../src/hud/crew", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/crew")>()),
    //  The page's own player, seated in the world the test makes.
    findSeated: () => seat,
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    isNavMeshBaking: () => baking,
    readInput: () => ({ x: moving ? 1 : 0, y: 0 }),
    //  The walk a tap sends, which the test reads rather than runs.
    sendWalk: vi.fn(() => null),
}));

vi.mock("@spawnite/engine/orders", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/orders")>()),
    isWorkerIdle: () => idle,
}));
vi.mock("../../src/workers/orderState", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/workers/orderState")>()),
    isOrderOpenTo: () => true,
}));

vi.mock("@spawnite/engine/tutorials", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/tutorials")>()),
    useActiveTutorial: () => activeTutorial,
}));
vi.mock("../../src/workers/workers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/workers/workers")>()),
    //  The fake seat queues nothing, and holds no traits to read.
    readQueuedOrders: () => queuedOrders,
    //  The fake islander carries no basket, so it has no fruit to drop
    //  off, but where a test hands it some.
    isDepositAvailable: () => isHoldingFruit,
}));
vi.mock("../../src/controls/tap", async (importOriginal) => {
    const tap = await importOriginal<typeof import("../../src/controls/tap")>();
    return {
        ...tap,
        //  The islanders on a tapped thing, a crewmate's where a test
        //  names one.
        listTargetIslanders: (
            ...args: Parameters<typeof tap.listTargetIslanders>
        ) => crewOnTarget ?? tap.listTargetIslanders(...args),
    };
});
vi.mock("../../src/controls/tutorials", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/controls/tutorials")>()),
    //  The spot the walk step points at, beside a tree the test plants
    //  nowhere.
    findWalkSpot: () => walkSpot,
    //  Which of the chore step's holes a tap lands in, or -1 for none.
    findChoreHoleTap: () => holeTap,
}));

const islander = { id: () => 1 };
let frame: () => void;
let baking = false;
let moving = false;
let idle = true;
const seat = { id: () => 2 };
let activeTutorial: Tutorial | null = null;
let holeTap = -1;
let isHoldingFruit = false;
let queuedOrders: ReturnType<typeof readQueuedOrders> = [];
let crewOnTarget: ReturnType<typeof listTargetIslanders> | null = null;
const walkSpot: Spot = [-12, plateau, 0];

/** The core frame's eye, which the island's camera opens on. */
const eye = new Vector3(1, 51, 68);

/** The ray from the core frame's eye through `point`. */
function rayThrough(point: Vector3) {
    return new Ray(eye.clone(), point.clone().sub(eye).normalize());
}

afterEach(() => {
    baking = false;
    moving = false;
    idle = true;
    activeTutorial = null;
    holeTap = -1;
    isHoldingFruit = false;
    queuedOrders = [];
    crewOnTarget = null;
    vi.clearAllMocks();
});

it("answers Pick at once but sends it once the upgraded shore has a route", async () => {
    activeTutorial = choreTutorials[OrderKind.Pick];
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(() => <TapTargets />, world);
    try {
        baking = true;
        holeTap = 3;
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        onTap({ target: null, ray: rayThrough(new Vector3()) } as never);
        expect(useHud.getState().selection).toEqual({
            kind: TapKind.Socket,
            index: 3,
        });
        expect(vi.mocked(sendCommand).mock.calls.length).toBe(0);
        frame();
        expect(vi.mocked(sendCommand).mock.calls.length).toBe(0);
        baking = false;
        frame();
        frame();
        expect(vi.mocked(sendCommand).mock.calls).toEqual([
            [
                world,
                workers.commands.sendOrder,
                { kind: OrderKind.Pick, index: 3 },
            ],
        ]);
    } finally {
        await scene.unmount();
        world.destroy();
    }
});

it("lets a ground tap replace a waiting job, then walks only to the last spot", async () => {
    activeTutorial = choreTutorials[OrderKind.Pick];
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(
        () => (
            <Landscape map="island">
                <TapTargets />
            </Landscape>
        ),
        world,
    );
    try {
        baking = true;
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        holeTap = 3;
        onTap({ target: null, ray: rayThrough(new Vector3()) } as never);
        holeTap = -1;
        for (const x of [-5, 5])
            onTap({
                target: null,
                ray: rayThrough(new Vector3(x, plateau, 7)),
            } as never);
        expect(vi.mocked(sendWalk).mock.calls.length).toBe(0);
        baking = false;
        frame();
        frame();
        expect(vi.mocked(sendCommand).mock.calls.length).toBe(0);
        expect(sendWalk).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendWalk).mock.lastCall![2]?.x).toBeCloseTo(5);
    } finally {
        await scene.unmount();
        world.destroy();
    }
});

it.each(["movement", "deselection", "level change", "unmount"])(
    "forgets a waiting Pick on %s",
    async (cancel) => {
        activeTutorial = choreTutorials[OrderKind.Pick];
        const world = createGameWorld(game);
        const mount = () =>
            mountHeadlessScene(
                () => (
                    <>
                        <IslandChain />
                        <TapTargets />
                    </>
                ),
                world,
            );
        let scene = await mount();
        try {
            baking = true;
            holeTap = 3;
            const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
            onTap({ target: null, ray: rayThrough(new Vector3()) } as never);
            if (cancel === "movement") moving = true;
            if (cancel === "deselection") useHud.getState().select(null);
            if (cancel === "level change") settleAtLevel(world, 2);
            if (cancel === "unmount") {
                await scene.unmount();
                scene = await mount();
            }
            frame();
            moving = false;
            baking = false;
            frame();
            expect(vi.mocked(sendCommand).mock.calls.length).toBe(0);
        } finally {
            await scene.unmount();
            world.destroy();
        }
    },
);

it("walks a tap on empty ground to where its ray meets the island: the plateau, the slope north of the plots on the ray, and nowhere at the sky", async () => {
    //  Inside the island's Landscape, as the scene mounts the view.
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(
        () => (
            <Landscape map="island">
                <TapTargets />
            </Landscape>
        ),
        world,
    );
    try {
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        const walks = vi.mocked(sendWalk).mock.calls;
        /** Taps along `ray` and copies the walk it sent, if any. */
        function tap(ray: Ray) {
            const before = walks.length;
            onTap({ target: null, ray } as never);
            if (walks.length === before) return undefined;
            const [, walker, to] = walks.at(-1)!;
            expect(walker).toBe(islander);
            expect(to).not.toBeNull();
            return new Vector3(to!.x, to!.y, to!.z);
        }

        //  The plateau, flat at its height.
        expect(tap(rayThrough(new Vector3(-5, plateau, 7)))?.toArray()).toEqual(
            [
                expect.closeTo(-5, 6),
                expect.closeTo(plateau, 6),
                expect.closeTo(7, 6),
            ],
        );
        //  The rising ground behind the north plots, met on the tap's own ray.
        const slope = rayThrough(new Vector3(-26, 2, -28));
        const onSlope = tap(slope)!;
        expect(slope.distanceToPoint(onSlope)).toBeLessThan(1e-6);
        expect(onSlope.y).toBeGreaterThan(plateau + 0.5);
        expect(tap(new Ray(eye.clone(), new Vector3(0, 1, 0)))).toBeUndefined();
    } finally {
        await unmount();
        world.destroy();
    }
});

it("walks the walk step's tap to the spot its hand points at, though the tap meets the tree beside it, and a far tap where it lands", async () => {
    activeTutorial = walkTutorial;
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(
        () => (
            <Landscape map="island">
                <TapTargets />
            </Landscape>
        ),
        world,
    );
    try {
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        onTap({
            target: { kind: TapKind.Socket, index: 0 },
            ray: rayThrough(new Vector3(-10, plateau, -2)),
        } as never);

        const [, walker, to] = vi.mocked(sendWalk).mock.lastCall!;
        expect(walker).toBe(islander);
        expect([to?.x, to?.y, to?.z]).toEqual(walkSpot);

        //  A tap far from the spot passed no hole, as while the hand points
        //  from the screen's edge, and walks where it lands.
        onTap({
            target: null,
            ray: rayThrough(new Vector3(5, plateau, 7)),
        } as never);
        const [, , far] = vi.mocked(sendWalk).mock.lastCall!;
        expect(far?.x).toBeCloseTo(5, 6);
        expect(far?.z).toBeCloseTo(7, 6);
    } finally {
        await unmount();
        world.destroy();
    }
});

it("says why a tap on a thing with no work sends nobody: the boat at sea, short of bottles or full, a press whose bottles are the boat's, and nothing on the counter", async () => {
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(
        () => (
            <>
                <IslandChain />
                <TapTargets />
            </>
        ),
        world,
    );
    try {
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        /** Taps `target` and reads the line its bubble shows. */
        function tap(target: TapTarget) {
            onTap({ target, ray: rayThrough(new Vector3()) } as never);
            expect(useHud.getState().selection).toBe(target);
            return useHud.getState().orderLine;
        }

        expect(tap({ kind: TapKind.Boat, index: 0 })).toBeNull();
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            state: BoatState.Moored,
            sailed: 0,
            arrivesAtSeconds: 1,
            waitLeftSeconds: 300,
            asks: [4, 0, 0, 0],
            loaded: [0, 0, 0, 0],
        });
        expect(tap({ kind: TapKind.Boat, index: 0 })).toBeNull();
        //  A press holding bottles the boat wants points at the boat, whose
        //  bottles they are, at the level whose press stands.
        settleAtLevel(world, 3);
        await settleHeadlessScene(scene, () => step(world));
        addCargo(
            requireAuthority(world),
            findPressPart(world, { part: "spout", press: 0 })!,
            [{ cargo: limeJuice }],
        );
        expect(tap({ kind: TapKind.Press, index: 0 })).toBeNull();
        //  The bubble reads the live order, so no answer sticks at full.
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            loaded: [4, 0, 0, 0],
        });
        expect(tap({ kind: TapKind.Boat, index: 0 })).toBeNull();
        //  An empty socket's bubble sells its tree, and the counter's opens
        //  its sheets.
        expect(tap({ kind: TapKind.Socket, index: 0 })).toBeNull();
        expect(tap({ kind: TapKind.Counter, index: 0 })).toBeNull();

        // The last bottle can leave before the room gets a tap on the press.
        vi.mocked(sendCommand).mockResolvedValueOnce({
            requestId: 1,
            isPredicted: false,
            status: CommandStatus.Refused,
            payload: { kind: OrderKind.Carry, index: 0 },
            reason: OrderRefusal.NothingToDo,
        });
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            state: BoatState.Away,
        });
        await tap({ kind: TapKind.Press, index: 0 });
        expect(vi.mocked(sendCommand)).toHaveBeenCalled();
        expect(useHud.getState().orderLine).toBeNull();
        setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
            planted: true,
        });
        expect(tap({ kind: TapKind.Socket, index: 0 })).toBeNull();
    } finally {
        useHud.getState().select(null);
        await scene.unmount();
        world.destroy();
    }
});

it("answers each tap on a thing, a second tap on it as well, and neither a tap on another thing nor on empty ground", async () => {
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(() => <TapTargets />, world);
    try {
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        const press = { kind: TapKind.Press, index: 0 };
        const tree = { kind: TapKind.Socket, index: 6 };
        const count = () => useHud.getState().taps[readTapKey(press)];
        const tap = (target: typeof press | null) =>
            onTap({ target, ray: rayThrough(new Vector3()) } as never);

        tap(press);
        const first = count();
        expect(first).toBeGreaterThan(0);
        tap(press);
        expect(count()).toBe(first + 1);
        //  A tap on a tree, or on nothing, leaves the press's count, so its
        //  squash does not play again.
        tap(tree);
        tap(null);
        expect(count()).toBe(first + 1);
    } finally {
        await unmount();
    }
});

it("sends the load step's order for a tap in its hole that meets only ground, and walks nobody there", async () => {
    // A hire can go while the player's own islander is busy and the
    // page is still rebuilding the shore.
    idle = false;
    baking = true;
    activeTutorial = choreTutorials[OrderKind.Load];
    holeTap = 0;
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(
        () => (
            <Landscape map="island">
                <TapTargets />
            </Landscape>
        ),
        world,
    );
    try {
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        onTap({
            target: null,
            ray: rayThrough(new Vector3(5, plateau, 7)),
        } as never);
        expect(sendCommand).toHaveBeenCalledWith(
            world,
            workers.commands.sendOrder,
            { kind: OrderKind.Load, index: 0 },
        );
        expect(sendWalk).not.toHaveBeenCalled();
        //  Its station's upgrade waits behind its arrow, as any tap's does.
        expect(useHud.getState().isUpgradeHidden).toBe(true);
    } finally {
        await unmount();
        world.destroy();
    }
});

it("takes back the order the player queued at the load step's place for a tap in its hole, and sends no other", async () => {
    activeTutorial = choreTutorials[OrderKind.Load];
    holeTap = 0;
    queuedOrders = [{ kind: OrderKind.Load, index: 0, id: 9 }];
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(
        () => (
            <Landscape map="island">
                <TapTargets />
            </Landscape>
        ),
        world,
    );
    try {
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        onTap({
            target: null,
            ray: rayThrough(new Vector3(5, plateau, 7)),
        } as never);

        expect(vi.mocked(sendCommand).mock.calls).toEqual([
            [world, workers.commands.cancelOrder, { id: 9 }],
        ]);
    } finally {
        await unmount();
        world.destroy();
    }
});

it("drops the basket off on a tap on a press a crewmate already works", async () => {
    isHoldingFruit = true;
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(
        () => (
            <>
                <IslandChain />
                <TapTargets />
            </>
        ),
        world,
    );
    try {
        settleAtLevel(world, 2);
        step(world);
        crewOnTarget = [{ id: () => 3 } as never, { id: () => 4 } as never];
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        onTap({
            target: { kind: TapKind.Press, index: 0 },
            ray: rayThrough(new Vector3()),
        } as never);

        expect(sendCommand).toHaveBeenCalledWith(
            world,
            workers.commands.sendOrder,
            { kind: OrderKind.Deposit, index: 0 },
        );
        expect(useHud.getState().litWorkers).toEqual([]);
    } finally {
        await unmount();
        world.destroy();
    }
});

it("takes back the order the player queued on a thing at a tap on it, and sends no other", async () => {
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(() => <TapTargets />, world);
    try {
        queuedOrders = [{ kind: OrderKind.Pick, index: 6, id: 7 }];
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        onTap({
            target: { kind: TapKind.Socket, index: 6 },
            ray: rayThrough(new Vector3()),
        } as never);

        expect(vi.mocked(sendCommand).mock.calls).toEqual([
            [world, workers.commands.cancelOrder, { id: 7 }],
        ]);
    } finally {
        await unmount();
        world.destroy();
    }
});

it("selects a tapped station with its upgrade behind its arrow", async () => {
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(() => <TapTargets />, world);
    try {
        const { onTap } = vi.mocked(useCanvasTap).mock.lastCall![0];
        onTap({
            target: { kind: TapKind.Press, index: 0 },
            ray: rayThrough(new Vector3()),
        } as never);

        expect(useHud.getState().isUpgradeHidden).toBe(true);
    } finally {
        await unmount();
        world.destroy();
    }
});
