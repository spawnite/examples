// @vitest-environment node
import { useFrame } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { useEntityRef, useLoading, WorldProvider } from "@spawnite/engine";
import {
    addOrSetTrait,
    type AuthoritativeStep,
    control,
    type Entity,
    equipProduct,
    findController,
    PlayerTrait,
    ProductOwnership,
    readGameSeconds,
    readPlayers,
    readTrait,
    releaseControl,
    setTrait,
    Simulation,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    editTraitForTest,
    setOwnedProductsForTest,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { drawPosesForTest } from "@spawnite/engine/testing/page";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Profiler, useImperativeHandle, useMemo, type ReactNode } from "react";
import {
    Color,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    PerspectiveCamera,
    Quaternion,
    Texture,
    Vector3,
} from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findBall } from "../../../src/ball/ball";
import { addBot, BotRole } from "../../../src/bots/botDrivers";
import { CarTrait, readLocalCar } from "../../../src/car/car";
import {
    CarLookTrait,
    defaultCarNumber,
    defaultPaint,
    PaintKey,
    paintColors,
    readCarBodyKey,
} from "../../../src/car/carLook";
import { game } from "../../../src/game";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import { findLobby, LobbyTrait, LobbyView } from "../../../src/lobby/lobby";
import models from "../../../src/models.json";
import { products } from "../../../src/products";
import { EndBeat, readPointSeconds } from "../../../src/rules/celebration";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
} from "../../../src/rules/match";
import { startMatch } from "../../../src/rules/rally";
import {
    readOtherSide,
    Side,
    SideTrait,
    TeamColorTrait,
} from "../../../src/rules/sides";
import { Court } from "../../../src/scenes/Court";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { CarBody } from "../../../src/views/car/carBodies";
import {
    readDrawnBody,
    setBoostDev,
    setCarBodyDev,
} from "../../../src/views/car/carBodyDev";
import type {
    CarModelParts,
    CarModelProps,
} from "../../../src/views/car/CarModel";
import { CarView } from "../../../src/views/car/CarView";
import { tellRigPlaced } from "../../../src/views/camera/rigPlaced";
import { tailLampGlow } from "../../../src/views/car/carFinish";
import { runningLampShare } from "../../../src/views/car/carParts";
import { readShownEndBeat } from "../../../src/views/effects/endLineUp";
import { isPageBallHidden } from "../../../src/views/effects/pointBall";
import { homeStage } from "../../../src/views/lobby/lobbyStage";
import { timeout } from "../../ball/hitRoom";
import { holdControls } from "../../car/driving";
import { startPracticeRoom } from "../../practice/practiceRoom";

/** Each mounted model's parts, newest last. */
const mountedParts = vi.hoisted(() => [] as CarModelParts[]);

//  The model's file stands aside: a group named for the body, and the parts
//  the view turns and lights, so the plumes and their emitters mount on them.
vi.mock("../../../src/views/car/CarModel", () => ({
    CarModel: Object.assign(
        ({
            body,
            bodyColor,
            paintColor,
            markColor,
            number,
            ref,
        }: Pick<
            CarModelProps,
            "body" | "bodyColor" | "paintColor" | "markColor" | "number" | "ref"
        >) => {
            const parts = useMemo<CarModelParts>(
                () => ({
                    wheels: {
                        frontLeft: new Object3D(),
                        frontRight: new Object3D(),
                        rearLeft: new Object3D(),
                        rearRight: new Object3D(),
                    },
                    booster: new Object3D(),
                    thruster: new Object3D(),
                    wheelRadii: { front: 0.2, rear: 0.2 },
                    throats: { booster: [], thruster: [] },
                    tailLamps: [
                        new MeshStandardMaterial({ name: "lampRed" }),
                        new MeshStandardMaterial({ name: "lampBrake" }),
                    ],
                    tailLampGlow,
                }),
                [],
            );
            useMemo(() => mountedParts.push(parts), [parts]);
            useImperativeHandle(ref, () => parts, [parts]);
            return (
                <group
                    name={body}
                    userData={{ bodyColor, paintColor, markColor, number }}
                >
                    <mesh name={`paint ${body}`} castShadow>
                        <meshStandardMaterial name="paint" />
                    </mesh>
                </group>
            );
        },
        { preload: vi.fn() },
    ),
}));

//  Node paints no canvas, so the plumes' sprites are blank.
vi.mock("../../../src/views/effects/effectSprites", async (importOriginal) => {
    const sprites =
        await importOriginal<
            typeof import("../../../src/views/effects/effectSprites")
        >();
    const blank = new Texture();
    return Object.fromEntries(
        Object.keys(sprites).map((name) => [name, () => blank]),
    );
});
vi.mock("../../../src/views/carEffects/carFireSprite", () => {
    const blank = new Texture();
    return { readFireLick: () => blank, readGreyFireLick: () => blank };
});
vi.mock("../../../src/views/venue/beachSand", async (load) => {
    const maps = { shade: new Texture(), normal: new Texture() };
    return {
        ...(await load<typeof import("../../../src/views/venue/beachSand")>()),
        useBeachSandMaps: () => maps,
    };
});

let room: TestRoom | undefined;
let renderer: Awaited<ReturnType<typeof create>> | undefined;
let joined: Awaited<ReturnType<typeof joinTwo>>;
//  In a hook, which has a time limit of its own: building the court on the
//  room and on both pages takes longer than the whole test after it.
beforeEach(async () => {
    joined = await joinTwo();
});
afterEach(async () => {
    //  The view before the room, also where an assertion failed.
    await renderer?.unmount();
    renderer = undefined;
    await room?.close();
    vi.unstubAllGlobals();
    mountedParts.length = 0;
});

/** A room where Ada and Ben each hold a car, and Ada's page with both. */
async function joinTwo() {
    room = await startPracticeRoom({
        game,
        scene: Court,
        seed: 1,
        products,
    });
    const [ada, ben] = await room.joinPages([
        { name: "Ada", seed: 1 },
        { name: "Ben", seed: 2 },
    ]);
    if (!ada || !ben) throw new Error("A page did not join.");
    const own = readLocalCar(ada.world);
    const other = ada.world.query(CarTrait).find((car) => car !== own);
    if (!own || !other) throw new Error("Ada's page lacks a car.");
    return { room, ada, ben, own, other };
}

/** Only the hidden paint samples, excluding the cars the player sees. */
function readWarmPaints(scene: Object3D) {
    const paints: Mesh[] = [];
    scene.traverse((part) => {
        if (!(part instanceof Mesh) || !part.name.startsWith("paint ")) return;
        part.traverseAncestors((parent) => {
            if (parent.name === "warm copies" && !parent.visible)
                paints.push(part);
        });
    });
    return paints;
}

async function showLobbyView(room: TestRoom, view: LobbyView) {
    await room.runAuthoritativeSystem((step) => {
        const lobby = findLobby(step.world);
        if (!lobby) throw new Error("The lobby did not open.");
        setTrait(step, lobby, LobbyTrait, { view });
    });
    await room.play(0.2);
}

it("keeps the Home sample and warms no second paint for the passing car", async () => {
    const { room, ada, own, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    await act(() => showLobbyView(room, LobbyView.Menu));
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <CarView entity={own} />
            <CarView entity={other} />
        </WorldProvider>,
    );
    renderer = mounted;
    const scene = mounted.scene.instance;
    const paints = readWarmPaints(scene);
    expect(paints).toHaveLength(1);
    expect(paints[0].material).toHaveProperty("maskNode");
    expect(paints[0].castShadow).toBe(true);
    const driver = scene.getObjectByName(CarBody.RallyBuggy);
    const solid = driver?.getObjectByName(`paint ${CarBody.RallyBuggy}`);
    expect(solid).toBeInstanceOf(Mesh);
    expect((solid as Mesh).material).not.toHaveProperty("maskNode");
    await act(() => showLobbyView(room, LobbyView.Practice));
    await act(() => mounted.advanceFrames(1, 1 / 60));
    const playing = readWarmPaints(scene);
    //  The passing car's paint keys the sample's programs, as
    //  CarModel.test.tsx proves on the shipped car, so it adds no warm copy.
    expect(playing).toEqual(paints);
});

it("keeps the bots’ stock finish warm when the driver equips Predator", async () => {
    const { room, ada, own } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    setOwnedProductsForTest(
        room.world as Parameters<typeof setOwnedProductsForTest>[0],
        ada.player,
        { predator: ProductOwnership.Bought },
    );
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <CarView entity={own} />
        </WorldProvider>,
    );
    renderer = mounted;
    const scene = mounted.scene.instance;
    const [stock] = readWarmPaints(scene);
    const dispose = vi.spyOn(stock.material as MeshStandardMaterial, "dispose");
    await act(async () => {
        expect(
            await room.runAuthoritativeSystem((step) =>
                equipProduct(step, ada.player, "predator"),
            ),
        ).toBeNull();
        await room.play(0.5);
    });
    await act(() => mounted.advanceFrames(1, 1 / 60));
    expect(scene.getObjectByName(CarBody.ApexGt)).toBeDefined();
    expect(dispose).toHaveBeenCalledOnce();
    const samples = readWarmPaints(scene);
    expect(
        samples
            .filter((part) => "maskNode" in part.material)
            .map((part) => part.name),
    ).toEqual([`paint ${CarBody.RallyBuggy}`]);
});

it("drives the stock car while a worn skin's file is missing, and the skin once it lands", async () => {
    const { room, ada, ben, own, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    setOwnedProductsForTest(
        room.world as Parameters<typeof setOwnedProductsForTest>[0],
        ben.player,
        { nightTide: ProductOwnership.Subscription },
    );
    expect(
        await room.runAuthoritativeSystem((step) =>
            equipProduct(step, ben.player, "nightTide"),
        ),
    ).toBeNull();
    await room.play(0.5);
    const setFile = (file: BodyFile) =>
        useBodyFiles.setState({
            files: {
                [CarBody.NightTide]: { file, isFetched: false, read: 2 },
            },
        });
    const { mountedScene, covered } = useLoading.getState();
    // Still covered, so no page file starts its own read.
    useLoading.setState({ mountedScene: "court", covered: true });
    setFile(BodyFile.Failed);
    try {
        const mounted = await create(
            <WorldProvider world={ada.world}>
                <CarView entity={own} />
                <CarView entity={other} />
            </WorldProvider>,
        );
        renderer = mounted;
        const scene = mounted.scene.instance;
        await act(() => mounted.advanceFrames(2, 1 / 60));
        expect(scene.getObjectByName(CarBody.NightTide)).toBeUndefined();
        expect(readDrawnBody(ada.world, other)).toBe(CarBody.RallyBuggy);
        expect(readCarBodyKey(ada.world, other)).toBe("nightTide");

        act(() => setFile(BodyFile.Ready));
        await act(() => mounted.advanceFrames(1, 1 / 60));
        expect(scene.getObjectByName(CarBody.NightTide)).toBeDefined();
        expect(readDrawnBody(ada.world, other)).toBe(CarBody.NightTide);
    } finally {
        useLoading.setState({ mountedScene, covered });
        useBodyFiles.setState(useBodyFiles.getInitialState(), true);
    }
});

/** Ticks each drive below runs, 0.4 s: both cars are under way by then, and a
 *  view that renders on its car's record has rendered several times. */
const driveTicks = 24;
it("restores a passing car on the next frame even when the camera gets no new pose", async () => {
    const { ada, own, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <CarView entity={own} />
            <CarView entity={other} />
        </WorldProvider>,
    );
    renderer = mounted;
    await act(() => mounted.advanceFrames(1, 1 / 60));
    const [driver, passing] = mounted.scene.findAllByProps({
        name: CarBody.RallyBuggy,
    });
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1);
    const isDrawn = (body: Object3D) => {
        let shown = true;
        body.traverseAncestors((parent) => {
            if (!parent.visible) shown = false;
        });
        return shown;
    };
    // Sweep the sight line across the body, well clear of the lens.
    const place = (offset: number) => {
        const body = passing.instance;
        body.localToWorld(camera.position.set(offset, 0, 2.11));
        const centre = body.localToWorld(new Vector3(offset, 0, -4.41));
        camera.lookAt(centre);
        tellRigPlaced(camera, [centre], {
            car: centre,
            ball: new Vector3(0, 4, -1),
            ballRadius: 1,
            heading: new Vector3(0, 0, -1),
        });
    };
    const edge = models[CarBody.RallyBuggy].bounds.max[0];
    place(0);
    expect(isDrawn(driver.instance)).toBe(true);
    expect(isDrawn(passing.instance)).toBe(false);
    await act(() => mounted.advanceFrames(1, 1 / 60));
    place(edge + 0.03);
    expect(isDrawn(passing.instance)).toBe(false);
    await act(() => mounted.advanceFrames(1, 1 / 60));
    place(edge + 0.06);
    expect(isDrawn(passing.instance)).toBe(true);
    await act(() => mounted.advanceFrames(1, 1 / 60));
    place(0);
    expect(isDrawn(passing.instance)).toBe(false);
    await act(() => mounted.advanceFrames(1, 1 / 60));
    expect(isDrawn(passing.instance)).toBe(true);
});

it(
    "renders neither the player's own car nor another player's as they drive, each drawn as the rally buggy, and brightens a car's tail lamp only while its driver brakes",
    {
        //  A drive and a brake: about 3 s on a loaded machine.
        timeout: 15_000,
    },
    async () => {
        const { room, ada, ben, own, other } = joined;

        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        //  Every commit of a car's view or of anything under it.
        const renders = { own: 0, other: 0 };
        const countRender = (id: string) => {
            if (id === "own" || id === "other") renders[id]++;
        };
        const mounted = await create(
            <WorldProvider world={ada.world}>
                <Profiler id="own" onRender={countRender}>
                    <CarView entity={own} />
                </Profiler>
                <Profiler id="other" onRender={countRender}>
                    <CarView entity={other} />
                </Profiler>
            </WorldProvider>,
        );
        renderer = mounted;
        const countBodies = () => ({
            rally: mounted.scene.findAllByProps({ name: CarBody.RallyHatch })
                .length,
            buggy: mounted.scene.findAllByProps({ name: CarBody.RallyBuggy })
                .length,
        });
        const readPlaces = () =>
            [own, other].map(
                (car) =>
                    readTrait(car, TransformTrait)?.position.clone() ??
                    new Vector3(),
            );

        /** Drives both cars, which must render neither: a tick and a drawn frame
         *  at a time, as the page runs them, so each tick's renders commit
         *  apart. */
        const driveWithNoRender = async () => {
            renders.own = 0;
            renders.other = 0;
            const from = readPlaces();
            for (const page of [ada, ben])
                holdControls(page, { throttle: 1, steer: 1 });
            for (let tick = 0; tick < driveTicks; tick++) {
                await act(() => room.play(1 / 60));
                await act(() => mounted.advanceFrames(1, 1 / 60));
            }
            for (const [index, place] of readPlaces().entries())
                expect(place.distanceTo(from[index] ?? place)).toBeGreaterThan(
                    0.1,
                );
            expect(renders).toEqual({ own: 0, other: 0 });
            for (const page of [ada, ben]) holdControls(page, {});
        };
        await driveWithNoRender();
        expect(countBodies()).toEqual({ rally: 0, buggy: 2 });

        //  A car's tail lamp glows at its running share under the throttle,
        //  and brightens as its driver brakes from speed.
        const readLamps = () =>
            mountedParts
                .slice(-2)
                .map(
                    (parts) =>
                        parts.tailLamps.find((lamp) => lamp.name === "lampRed")
                            ?.emissiveIntensity,
                );
        const hold = async (throttles: [number, number], ticks: number) => {
            holdControls(ada, { throttle: throttles[0] });
            holdControls(ben, { throttle: throttles[1] });
            for (let tick = 0; tick < ticks; tick++) {
                await act(() => room.play(1 / 60));
                await act(() => mounted.advanceFrames(1, 1 / 60));
            }
        };
        await hold([1, 1], 30);
        const running = tailLampGlow * runningLampShare;
        expect(readLamps()).toEqual([running, running]);
        //  Ada brakes while Ben drives on: her lamp brightens and his stays
        //  at its running glow. The two views mount in the tree's order,
        //  her own car's first, so the newest two parts are hers, then his.
        await hold([-1, 1], 3);
        const [hers, his] = readLamps();
        expect(hers).toBeGreaterThan(running);
        expect(his).toBe(running);
    },
);

it("draws a car in its team's colour in practice, and in its seat's where it holds one", async () => {
    const { room, ada, own, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <CarView entity={own} />
            <CarView entity={other} />
        </WorldProvider>,
    );
    renderer = mounted;
    //  The side each paint's hue tells. The views mount in the tree's order,
    //  her own car's first.
    const readPaints = () =>
        mounted.scene
            .findAllByProps({ name: CarBody.RallyBuggy })
            .map(({ instance }) => {
                const { r, b } = new Color(String(instance.userData.bodyColor));
                return r > b ? Side.Orange : Side.Blue;
            });
    /** Puts a record on each driver's car on the room, as the bots and the
     *  match do, and plays until the page has it. */
    const put = async (
        trait: typeof SideTrait | typeof TeamColorTrait,
        sides: Readonly<Record<string, Side>>,
    ) => {
        await act(async () => {
            await room.runAuthoritativeSystem((step) => {
                for (const car of step.world.query(CarTrait)) {
                    const driver = findController(step.world, car);
                    const name = driver && readTrait(driver, PlayerTrait)?.name;
                    const side = name && sides[name];
                    if (!side) continue;
                    if (trait === SideTrait)
                        addOrSetTrait(step, car, SideTrait, {
                            side,
                            seat: 0,
                            isFiller: false,
                        });
                    else addOrSetTrait(step, car, TeamColorTrait, { side });
                }
            });
            await room.play(0.5);
        });
        await act(() => mounted.advanceFrames(1, 1 / 60));
    };
    expect(readPaints()).toEqual([Side.Orange, Side.Orange]);
    await put(TeamColorTrait, { Ben: Side.Blue });
    expect(readPaints()).toEqual([Side.Orange, Side.Blue]);
    //  A seat across from the team's own colour.
    await put(SideTrait, { Ada: Side.Blue, Ben: Side.Orange });
    expect(readPaints()).toEqual([Side.Blue, Side.Orange]);
});

it("draws the skin each driver wears, and the proof's skin on every car while it is set", async () => {
    const { room, ada, ben, own, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <CarView entity={own} />
            <CarView entity={other} />
        </WorldProvider>,
    );
    renderer = mounted;
    //  Each view's model, in the order the views mount: Ada's car, then
    //  Ben's.
    const readBodies = () =>
        mounted.scene
            .findAll(({ props }) =>
                Object.values(CarBody).includes(props.name as CarBody),
            )
            .map(({ props }) => props.name);
    expect(readBodies()).toEqual([CarBody.RallyBuggy, CarBody.RallyBuggy]);
    //  Ben subscribes and wears the subscribers' skin, on the room.
    setOwnedProductsForTest(
        room.world as Parameters<typeof setOwnedProductsForTest>[0],
        ben.player,
        { nightTide: ProductOwnership.Subscription },
    );
    await act(async () => {
        expect(
            await room.runAuthoritativeSystem((step) =>
                equipProduct(step, ben.player, "nightTide"),
            ),
        ).toBeNull();
        await room.play(0.5);
    });
    await act(() => mounted.advanceFrames(1, 1 / 60));
    expect(readBodies()).toEqual([CarBody.RallyBuggy, CarBody.NightTide]);
    expect(
        readWarmPaints(mounted.scene.instance).map((part) => part.name),
    ).toEqual([`paint ${CarBody.RallyBuggy}`, `paint ${CarBody.NightTide}`]);
    //  The camera frames the body the view draws.
    const readFramed = () =>
        [own, other].map((car) => readDrawnBody(ada.world, car));
    expect(readFramed()).toEqual(readBodies());
    try {
        act(() => setCarBodyDev("predator"));
        expect(readBodies()).toEqual([CarBody.ApexGt, CarBody.ApexGt]);
        expect(readFramed()).toEqual(readBodies());
        //  Off the dev server, as on a creator's built page, each driver's
        //  own holds.
        vi.stubEnv("DEV", false);
        act(() => setCarBodyDev("predator"));
        expect(readBodies()).toEqual([CarBody.RallyBuggy, CarBody.NightTide]);
        expect(readFramed()).toEqual(readBodies());
    } finally {
        vi.unstubAllEnvs();
        act(() => setCarBodyDev(null));
    }
    expect(readBodies()).toEqual([CarBody.RallyBuggy, CarBody.NightTide]);
});

it("builds both cars' spray once even when the camera draws twice", async () => {
    const { ada, own, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    setCarBodyDev("nightTide");
    setBoostDev(true);
    try {
        const mounted = await create(
            <WorldProvider world={ada.world}>
                <CarView entity={own} />
                <CarView entity={other} />
            </WorldProvider>,
        );
        renderer = mounted;
        const water = mounted.scene.instance.getObjectByName("skin water");
        if (!(water instanceof Mesh)) throw new Error("Missing skin water");
        for (const version of [1, 2]) {
            await act(() => mounted.advanceFrames(1, 1 / 60));
            expect(water.visible).toBe(true);
            // The test renderer steps frame callbacks without a draw pass.
            for (let pass = 0; pass < 2; pass++)
                Reflect.apply(water.onBeforeRender, water, []);
            expect(water.geometry.index.version).toBe(version);
            expect(water.geometry.drawRange.count).toBeGreaterThan(0);
        }
    } finally {
        setBoostDev(false);
        act(() => setCarBodyDev(null));
    }
});

it("draws each driver's saved paint on the marks and the trim, and the number, on either side", async () => {
    const { room, ada, own, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <CarView entity={own} />
            <CarView entity={other} />
        </WorldProvider>,
    );
    renderer = mounted;
    const readLooks = () =>
        mounted.scene
            .findAllByProps({ name: CarBody.RallyBuggy })
            .map(({ instance }) => {
                const { paintColor, markColor, number } = instance.userData;
                return { paintColor, markColor, number };
            });
    /** Saves a look on each named player, on the room, and plays until the
     *  page has it. */
    const putLooks = async (
        looks: Readonly<Record<string, { paint: string; number: number }>>,
    ) => {
        await act(async () => {
            await room.runAuthoritativeSystem((step) => {
                for (const player of readPlayers(step.world)) {
                    const look =
                        looks[readTrait(player, PlayerTrait)?.name ?? ""];
                    if (look) setTrait(step, player, CarLookTrait, look);
                }
            });
            await room.play(0.5);
        });
        await act(() => mounted.advanceFrames(1, 1 / 60));
    };
    await putLooks({
        Ada: { paint: PaintKey.Teal, number: 7 },
        //  An id this build lacks, and a number past 99, draw the defaults.
        Ben: { paint: "neon", number: 250 },
    });
    const teal = paintColors[PaintKey.Teal];
    const cream = paintColors[PaintKey.Cream];
    expect(readLooks()).toEqual([
        { paintColor: teal, markColor: teal, number: 7 },
        { paintColor: cream, markColor: cream, number: defaultCarNumber },
    ]);
    //  On a match's sides the paint stays on the marks.
    await act(async () => {
        await room.runAuthoritativeSystem((step) => {
            for (const car of step.world.query(CarTrait))
                addOrSetTrait(step, car, TeamColorTrait, { side: Side.Blue });
        });
        await room.play(0.5);
    });
    await act(() => mounted.advanceFrames(1, 1 / 60));
    expect(readLooks()[0]).toEqual({
        paintColor: teal,
        markColor: teal,
        number: 7,
    });
});

it("follows the car's driver as its control changes hands, and draws the defaults with no driver", async () => {
    const { room, ada, other } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <CarView entity={other} />
        </WorldProvider>,
    );
    renderer = mounted;
    const readLook = () => {
        const { paintColor, number } = mounted.scene.findByProps({
            name: CarBody.RallyBuggy,
        }).instance.userData;
        return { paintColor, number };
    };
    /** Runs `change` on the room and plays until the page has it. */
    const onRoom = async (change: (step: AuthoritativeStep) => void) => {
        await act(async () => {
            await room.runAuthoritativeSystem(change);
            await room.play(0.5);
        });
        await act(() => mounted.advanceFrames(1, 1 / 60));
    };
    const readNamed = (step: AuthoritativeStep, name: string) => {
        const player = readPlayers(step.world).find(
            (each) => readTrait(each, PlayerTrait)?.name === name,
        );
        if (!player) throw new Error(`No player named ${name}.`);
        return player;
    };
    await onRoom((step) => {
        setTrait(step, readNamed(step, "Ada"), CarLookTrait, {
            paint: PaintKey.Teal,
            number: 7,
        });
        setTrait(step, readNamed(step, "Ben"), CarLookTrait, {
            paint: PaintKey.Lilac,
            number: 99,
        });
    });
    expect(readLook()).toEqual({
        paintColor: paintColors[PaintKey.Lilac],
        number: 99,
    });
    //  Neither change below touches what Ada's page controls, so only the
    //  control link itself tells the view: Ben lets go of his car, and Cy
    //  takes it, with every look as it was.
    let car: Entity | null = null;
    await onRoom((step) => {
        const ben = readNamed(step, "Ben");
        car =
            step.world
                .query(CarTrait)
                .find((each) => findController(step.world, each) === ben) ??
            null;
        if (!car) throw new Error("Ben drives no car.");
        releaseControl(step, car);
    });
    expect(readLook()).toEqual({
        paintColor: paintColors[defaultPaint],
        number: defaultCarNumber,
    });
    const [cy] = await room.joinPages([{ name: "Cy", seed: 3 }]);
    if (!cy) throw new Error("Cy did not join.");
    await onRoom((step) => {
        const taker = readNamed(step, "Cy");
        setTrait(step, taker, CarLookTrait, {
            paint: PaintKey.Maroon,
            number: 42,
        });
        if (car) control(step, taker, car, { simulation: Simulation.Server });
    });
    expect(readLook()).toEqual({
        paintColor: paintColors[PaintKey.Maroon],
        number: 42,
    });
});

it("turns the car as the engine eases its body, and never back onto the tick's rotation", async () => {
    const { ada, own } = joined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const mounted = await create(
        <WorldProvider world={ada.world}>
            <group name="eased">
                <CarView entity={own} />
            </group>
        </WorldProvider>,
    );
    renderer = mounted;
    await act(() => mounted.advanceFrames(1, 1 / 120));
    const body = mounted.scene.findByProps({ name: "eased" }).instance;
    const model = mounted.scene.findByProps({
        name: CarBody.RallyBuggy,
    }).instance;
    //  The group the view turns the car in: the body's child that holds the
    //  model.
    let attitude: Object3D | null = model;
    while (attitude && attitude.parent !== body) attitude = attitude.parent;
    if (!attitude) throw new Error("No attitude group under the body.");
    //  A landing that rolls the car a quarter turn in one tick, on its
    //  record, while the engine's eased body carries a correction easing
    //  out beside it: the body drawn part way through that tick, then
    //  through the still tick after it.
    const roll = new Vector3(0, 0, 1);
    const level = new Quaternion();
    const rolled = new Quaternion().setFromAxisAngle(roll, Math.PI / 2);
    //  The page's own record, written in place, as the car's step writes it.
    const record = editTraitForTest(own, CarTrait);
    if (!record) throw new Error("No car record.");
    record.previousRotation.copy(level);
    record.rotation.copy(rolled);
    const frames = [
        { share: 0.35, correction: -0.35 },
        { share: 0.85, correction: -0.31 },
        { share: 1, correction: -0.28 },
    ];
    for (const { share, correction } of frames) {
        const eased = level
            .clone()
            .slerp(rolled, share)
            .multiply(new Quaternion().setFromAxisAngle(roll, correction));
        body.quaternion.copy(eased);
        body.position.x += 0.25;
        await act(() => mounted.advanceFrames(1, 1 / 120));
        // The effects read the car's world pose before the renderer
        // walks the scene. A stale parent leaves the glow off the pipes.
        expect(attitude.getWorldPosition(new Vector3()).x).toBeCloseTo(
            body.position.x,
        );
        expect(attitude.quaternion.angleTo(new Quaternion())).toBeLessThan(
            1e-6,
        );
    }
    record.previousRotation.copy(rolled);
    body.quaternion.setFromAxisAngle(roll, Math.PI / 2 - 0.25);
    await act(() => mounted.advanceFrames(1, 1 / 120));
    expect(attitude.quaternion.angleTo(new Quaternion())).toBeLessThan(1e-6);
});

/** An entity's object, which the engine's draw places. */
function Body({ entity, children }: { entity: Entity; children?: ReactNode }) {
    const ref = useEntityRef(entity);
    return (
        <group ref={ref} name={`body ${entity.id()}`}>
            {children}
        </group>
    );
}

/** Draws `world`'s bodies at the frame loop's own place in the frame, then
 *  calls `onCamera` at the camera's. */
function PageFrame({
    world,
    onCamera,
}: {
    world: WritableWorld;
    onCamera?: () => void;
}) {
    useFrame(() => drawPosesForTest(world), -0.25);
    useFrame(() => onCamera?.());
    return null;
}

it("keeps parked cars on their decks on the first draw after a friend joins", async () => {
    const { room, ada, own, other } = joined;
    await showLobbyView(room, LobbyView.Menu);
    // Ada still sees two cars when the room parks three.
    ada.stallLink(0.4);
    await room.joinPage({ name: "Cy", seed: 3 });
    expect(ada.world.query(CarTrait)).toHaveLength(2);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const cars = [own, other];
    const mounted = await create(
        <WorldProvider world={ada.world}>
            {cars.map((car) => (
                <Body key={car.id()} entity={car}>
                    <CarView entity={car} />
                </Body>
            ))}
            <PageFrame world={ada.world} />
        </WorldProvider>,
    );
    renderer = mounted;
    // Leave the two cars at their last drawn court positions until the
    // engine draws the new lineup in the same frame as the stage.
    drawPosesForTest(ada.world);
    await act(() => room.play(0.6));
    expect(ada.world.query(CarTrait)).toHaveLength(3);
    await act(() => mounted.advanceFrames(1, 1 / 60));
    for (const [index, car] of cars.entries()) {
        const body = mounted.scene.findByProps({
            name: `body ${car.id()}`,
        }).instance;
        const model = body.getObjectByName(CarBody.RallyBuggy);
        const position = model?.getWorldPosition(new Vector3());
        const slot = homeStage.lineups[2][index];
        expect(position?.x).toBeCloseTo(slot.x);
        expect(position?.z).toBeCloseTo(slot.z);
    }
});

it.each([
    { what: "the winner's", isWinner: true },
    { what: "the loser's", isWinner: false },
])(
    "keeps $what own car where it was drawn and the serve ball hidden across the cut to the winners",
    async ({ isWinner }) => {
        const { room, ada, own } = joined;
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        await act(() =>
            room.runAuthoritativeSystem((step) => {
                for (const sign of [-1, 1] as const)
                    addBot(step, { role: BotRole.Front, sign });
                startMatch(step, { first: Side.Blue });
            }),
        );
        //  Off the serve's spot, where the loser's car stands at the end too.
        await act(() => room.play(5));
        holdControls(ada, { throttle: 1 });
        await act(() => room.play(1));
        holdControls(ada, {});
        const side = readTrait(own, SideTrait)?.side;
        if (!side) throw new Error("Ada holds no seat.");
        await act(() =>
            room.runAuthoritativeSystem((step) => {
                const match = findMatchEntity(step.world);
                if (!match) throw new Error("No match.");
                setTrait(step, match, MatchTrait, {
                    phase: MatchPhase.Point,
                    winner: isWinner ? side : readOtherSide(side),
                    phaseAtSeconds: readGameSeconds(step),
                });
            }),
        );
        //  To just before the cut.
        await act(() =>
            room.play(readPointSeconds(side, tuningDefaults) - 0.1),
        );
        const ball = findBall(ada.world);
        if (!ball) throw new Error("No ball.");
        //  The beat as the camera reads it in each frame, and whether the
        //  ball is hidden then.
        const camera = { beat: EndBeat.None as EndBeat, isBallHidden: false };
        const mounted = await create(
            <WorldProvider world={ada.world}>
                {[...ada.world.query(CarTrait)].map((car) => (
                    <Body key={car.id()} entity={car}>
                        {car === own ? <CarView entity={car} /> : null}
                    </Body>
                ))}
                <PageFrame
                    world={ada.world}
                    onCamera={() => {
                        camera.beat = readShownEndBeat(ada.world).beat;
                        camera.isBallHidden = isPageBallHidden(ada.world, ball);
                    }}
                />
            </WorldProvider>,
        );
        renderer = mounted;
        const readInstance = (name: string) =>
            mounted.scene.findByProps({ name }).instance;
        /** One frame of the page: where the model shows, and where the
         *  engine stands the car. */
        const frame = async () => {
            await act(() => room.play(1 / 60));
            await act(() => mounted.advanceFrames(1, 1 / 60));
            const body = readInstance(`body ${own.id()}`);
            body.updateMatrixWorld();
            return {
                shows: new Vector3().setFromMatrixPosition(
                    readInstance(CarBody.RallyBuggy).matrixWorld,
                ),
                stands: body.position.clone(),
            };
        };
        let last = await frame();
        expect(camera.beat).toBe(EndBeat.None);
        //  The frames the car stands on its new spot before the cut.
        let awaited = 0;
        for (;;) {
            const next = await frame();
            if (camera.beat === EndBeat.Celebration) {
                last = next;
                break;
            }
            expect(next.shows.distanceTo(last.shows)).toBeLessThan(0.5);
            if (next.stands.distanceTo(next.shows) > 2) {
                expect(camera.isBallHidden).toBe(true);
                awaited++;
            }
            last = next;
        }
        expect(awaited).toBeGreaterThan(0);
        expect(camera.isBallHidden).toBe(true);
        expect(last.shows.distanceTo(last.stands)).toBeLessThan(1);
    },
    timeout,
);
