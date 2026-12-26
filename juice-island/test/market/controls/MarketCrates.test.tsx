// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readFile } from "node:fs/promises";
import {
    ControlledTrait,
    createTransform,
    TransformTrait,
    useSettings,
    WorldProvider,
    type Entity,
} from "@spawnite/engine";
import {
    addPlayer,
    hearStreamedEvent,
    it,
    runAfterPoseForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import {
    AnimationMixer,
    Bone,
    Color,
    InstancedMesh,
    Matrix4,
    Mesh,
    Object3D,
    Quaternion,
    Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { expect, vi } from "vitest";
import {
    MarketProduct,
    MarketAction,
    MarketSite,
    MarketMovedEvent,
    MarketLoadTrait,
    MarketPersonTrait,
    MarketRole,
    MarketStage,
    MarketTrait,
} from "../../../src/market/market";
import { MarketCrates } from "../../../src/market/controls/MarketCrates";
import {
    landSeconds,
    readHeldSlot,
    readHeldTurn,
} from "../../../src/market/controls/crate";
import { giftSeconds } from "../../../src/market/grove/growth";
import { folk } from "../../../src/market/stand/folk";
import type { Point } from "../../../src/views/woodwork";

//  The player's own name is painted on a canvas element, which Node has none
//  of.
vi.mock("../../../src/market/controls/MarketPlate", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/market/controls/MarketPlate")
    >()),
    LocalPlate: () => null,
}));

/** Poses a body as a frame does. The engine first puts back every bone the
 * last frame wrote, so a scale never builds on itself. */
function poseBody(
    entity: Entity,
    root: Object3D,
    options?: Parameters<typeof runAfterPoseForTest>[2],
) {
    root.traverse((node) => node.scale.setScalar(1));
    runAfterPoseForTest(entity, root, options);
}

/** A body with the arms, chest and head of the player's file. */
function islander(x: number) {
    const root = new Object3D();
    root.position.x = x;
    const addBone = (parent: Object3D, name: string, at: Point) => {
        const bone = new Bone();
        bone.name = name;
        bone.position.set(...at);
        parent.add(bone);
        return bone;
    };
    const waist = addBone(root, "Abdomen", [0, 0.8, 0]);
    for (const [side, across] of [
        ["L", 0.2],
        ["R", -0.2],
    ] as const) {
        const arm = addBone(waist, `UpperArm.${side}`, [across, 0.4, 0]);
        const elbow = addBone(arm, `LowerArm.${side}`, [0, -0.18, 0]);
        addBone(elbow, `Middle2.${side}`, [0, -0.39, 0]);
    }
    addBone(waist, "Head", [0, 0.75, 0]);
    return root;
}

function positions(scene: Object3D, name: string) {
    const mesh = scene.getObjectByName(name);
    if (!(mesh instanceof InstancedMesh)) return [];
    const matrix = new Matrix4();
    return Array.from({ length: mesh.count }, (_, index) => {
        mesh.getMatrixAt(index, matrix);
        return new Vector3().setFromMatrixPosition(matrix);
    });
}

it("keeps mixed loads with their own hands across a turn, upgrade and drop", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const market = world.spawn(MarketTrait);
    const ada = world.spawn(MarketLoadTrait({ goods: "LJL" }));
    const ben = world.spawn(MarketLoadTrait({ goods: "J" }));
    addPlayer(world, { name: "Ada", controlled: ada });
    addPlayer(world, { name: "Ben", controlled: ben });
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    try {
        const first = islander(2);
        const second = islander(-2);
        const draw = async () => {
            await act(() => page.advanceFrames(1, 1 / 60));
            // Long enough to finish the turn.
            poseBody(ada, first, { seconds: 1 });
            poseBody(ben, second, { seconds: 1 });
            await act(() => page.advanceFrames(1, 1 / 60));
        };
        const scene = page.scene.instance;
        await draw();
        expect(positions(scene, "crates")).toHaveLength(2);
        expect(positions(scene, "hat-trims")).toHaveLength(2);
        const trims = scene.getObjectByName("hat-trims");
        if (!(trims instanceof InstancedMesh))
            throw new Error("Missing brim colours");
        const firstColour = new Color();
        const secondColour = new Color();
        trims.getColorAt(0, firstColour);
        trims.getColorAt(1, secondColour);
        expect(firstColour.equals(secondColour)).toBe(false);
        expect(positions(scene, "limes")).toHaveLength(2);
        const out = new Vector3();
        expect(
            readHeldSlot(ada, { index: 1, product: MarketProduct.Bottle, out }),
        ).toBe(true);
        expect(out.distanceTo(positions(scene, "bottles")[0])).toBeLessThan(
            0.001,
        );
        expect(
            positions(scene, "bottles")
                .map((point) => Math.round(point.x))
                .sort((west, east) => west - east),
        ).toEqual([-2, 2]);
        expect(
            positions(scene, "limes").every(
                (point) => point.x > 1 && point.z > 0,
            ),
        ).toBe(true);
        first.rotation.y = Math.PI;
        first.position.x = -3;
        second.position.x = 3;
        market.set(MarketTrait, { slots: 5 });
        ada.set(MarketLoadTrait, { goods: "LJLJJ" });
        ben.set(MarketLoadTrait, { goods: "" });
        await draw();
        expect(positions(scene, "crates")).toHaveLength(2);
        const goods = [
            ...positions(scene, "limes"),
            ...positions(scene, "bottles"),
        ];
        expect(goods).toHaveLength(5);
        expect(
            goods.every(
                (point) =>
                    point.x < -1.6 &&
                    point.z < 0 &&
                    // Between the waist and the shoulders.
                    point.y > 0.8 * folk.body &&
                    point.y < 1.6 * folk.body,
            ),
        ).toBe(true);
        expect(new Set(goods.map((point) => point.toArray().join())).size).toBe(
            5,
        );
    } finally {
        await page.unmount();
    }
});

it("draws one outlined band on the local islander's moving feet", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const self = world.spawn(ControlledTrait, MarketLoadTrait);
    const other = world.spawn(MarketLoadTrait);
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    try {
        const root = islander(3);
        poseBody(self, root);
        poseBody(other, islander(-3));
        await act(() => page.advanceFrames(1, 1 / 60));
        const rings = page.scene.instance.getObjectsByProperty(
            "name",
            "local-player-ring",
        );
        expect(rings).toHaveLength(1);
        const [ring] = rings;
        expect(ring.visible).toBe(true);
        expect(ring.position.x).toBe(3);
        if (!(ring instanceof Mesh)) throw new Error("Missing ring");
        const colours = ring.geometry.getAttribute("color");
        const light = new Set<number>();
        for (let index = 0; index < colours.count; index++) {
            const { r, g, b } = new Color().fromBufferAttribute(colours, index);
            light.add(0.2126 * r + 0.7152 * g + 0.0722 * b);
        }
        expect(Math.max(...light)).toBeGreaterThan(0.85);
        expect(Math.min(...light)).toBeLessThan(0.08);
        root.position.x = -5;
        poseBody(self, root);
        await act(() => page.advanceFrames(1, 1 / 60));
        expect(ring.position.x).toBe(-5);
    } finally {
        await page.unmount();
    }
});

it("carries to the side of the hat when running north without turning the feet", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const carrier = world.spawn(MarketLoadTrait({ goods: "LL" }));
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    try {
        const root = islander(0);
        root.rotation.y = Math.PI;
        poseBody(carrier, root, { seconds: 0.35 });
        await act(() => page.advanceFrames(1, 1 / 60));
        const fruit = positions(page.scene.instance, "limes");
        expect(fruit).toHaveLength(2);
        expect(
            Math.min(...fruit.map((lime) => Math.abs(lime.x))),
        ).toBeGreaterThan(0.37);
        expect(root.getWorldDirection(new Vector3()).z).toBeCloseTo(-1);
    } finally {
        await page.unmount();
    }
});

for (const [site, product, letter, batch] of [
    [MarketSite.Tree, MarketProduct.Lime, "L", "limes"],
    [MarketSite.SecondTree, MarketProduct.Lime, "L", "limes"],
    [MarketSite.OrangeTree, MarketProduct.Orange, "O", "oranges"],
    [MarketSite.ThirdOrangeTree, MarketProduct.Orange, "O", "oranges"],
] as const) {
    it(`waits for both players' fruit to land when planting ${site}`, async ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const buyer = world.spawn(MarketLoadTrait({ goods: letter + letter }));
        const friend = world.spawn(MarketLoadTrait({ goods: letter + letter }));
        const page = await create(
            <WorldProvider world={world}>
                <MarketCrates />
            </WorldProvider>,
        );
        const now = vi.spyOn(performance, "now").mockReturnValue(1000);
        try {
            poseBody(buyer, islander(1));
            poseBody(friend, islander(-1));
            const planted = {
                site,
                character: buyer,
                action: MarketAction.Build,
                count: 0,
                coins: 8,
                product,
                loadIndex: 0,
                stockIndex: 0,
            };
            hearStreamedEvent(world, MarketMovedEvent, planted);
            for (const character of [buyer, friend]) {
                hearStreamedEvent(world, MarketMovedEvent, {
                    ...planted,
                    action: MarketAction.Pick,
                    character,
                    count: 2,
                    coins: 0,
                });
            }
            now.mockReturnValue(1300);
            await act(() => page.advanceFrames(1, 0.3));
            expect(positions(page.scene.instance, batch)).toHaveLength(0);
            now.mockReturnValue(
                1000 + (giftSeconds + landSeconds + 0.01) * 1000,
            );
            await act(() => page.advanceFrames(1, giftSeconds - 0.05));
            expect(positions(page.scene.instance, batch)).toHaveLength(4);
        } finally {
            now.mockRestore();
            await page.unmount();
        }
    });
}

it("unfolds the upgrade once and wears the tray on the back between trips", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const market = world.spawn(MarketTrait);
    const carrier = world.spawn(MarketLoadTrait);
    const helper = world.spawn(MarketLoadTrait({ goods: "J" }));
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    try {
        const root = islander(0);
        const boxes = page.scene.instance.getObjectByName("crates");
        if (!(boxes instanceof InstancedMesh))
            throw new Error("Missing basket batch");
        const draw = async (seconds: number) => {
            poseBody(carrier, root, { seconds });
            poseBody(helper, islander(-4), { seconds });
            await act(() => page.advanceFrames(1, seconds));
        };
        const pose = () => {
            const matrix = new Matrix4();
            boxes.getMatrixAt(0, matrix);
            return matrix;
        };
        await draw(0.1);
        expect(boxes.count).toBe(2);
        market.set(MarketTrait, { slots: 5 });
        hearStreamedEvent(world, MarketMovedEvent, {
            site: MarketSite.Basket,
            character: carrier,
            action: MarketAction.Build,
            coins: 72,
            count: 1,
            product: MarketProduct.Lime,
            loadIndex: 0,
            stockIndex: 0,
        });
        await draw(0.15);
        expect(boxes.count).toBe(2);
        const out = new Vector3();
        expect(
            readHeldSlot(helper, {
                index: 0,
                product: MarketProduct.Bottle,
                out,
            }),
        ).toBe(true);
        expect(
            out.distanceTo(positions(page.scene.instance, "bottles")[0]),
        ).toBeLessThan(0.001);
        const reveal = pose();
        await draw(0.7);
        const resting = pose();
        // Its wells face out behind the shoulders.
        expect(new Vector3(0, 1, 0).transformDirection(resting).z).toBeLessThan(
            -0.9,
        );
        expect(
            new Vector3(0, 1.29, -0.71).applyMatrix4(resting).z,
        ).toBeLessThan(-0.2);
        expect(reveal.getMaxScaleOnAxis()).toBeGreaterThan(
            resting.getMaxScaleOnAxis(),
        );
        hearStreamedEvent(world, MarketMovedEvent, {
            site: MarketSite.Basket,
            character: carrier,
            action: MarketAction.Build,
            coins: 150,
            count: 1,
            product: MarketProduct.Lime,
            loadIndex: 0,
            stockIndex: 0,
        });
        await draw(0.15);
        expect(pose().equals(resting)).toBe(true);
        root.position.x += 2;
        await draw(0.15);
        expect(pose().elements[12] - resting.elements[12]).toBeCloseTo(2, 1);
        const belt = pose();
        carrier.set(MarketLoadTrait, { goods: "LL" });
        await draw(0.08);
        const halfway = pose();
        await draw(0.5);
        expect(positions(page.scene.instance, "limes")).toHaveLength(2);
        const grip = pose();
        expect(halfway.equals(belt)).toBe(false);
        expect(halfway.equals(grip)).toBe(false);
        const lastLime = positions(page.scene.instance, "limes")[1];
        carrier.set(MarketLoadTrait, { goods: "" });
        await draw(0.7);
        expect(boxes.count).toBe(2);
        expect(pose().equals(grip)).toBe(false);
        expect(
            readHeldSlot(carrier, {
                index: 1,
                product: MarketProduct.Lime,
                out,
            }),
        ).toBe(true);
        expect(out.distanceTo(lastLime)).toBeLessThan(0.001);
        expect(pose().getMaxScaleOnAxis()).toBeCloseTo(
            resting.getMaxScaleOnAxis(),
        );
    } finally {
        await page.unmount();
    }
});

it("turns only the stopped packer to pack the bag until the cashier takes over", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    setUnixSeconds(world, 100.5);
    const market = world.spawn(MarketTrait({ sales: 1 }));
    const { reducedMotion } = useSettings.getState();
    const atTill = () =>
        world.spawn(
            MarketLoadTrait,
            TransformTrait(createTransform({ position: [-10, 0.8, -3.6] })),
        );
    const friend = atTill();
    const packer = atTill();
    addPlayer(world, { name: "Ada", controlled: packer });
    addPlayer(world, { name: "Bo", controlled: friend });
    world.spawn(
        MarketPersonTrait({
            stage: MarketStage.Queue,
            isFirst: true,
            x: -10,
            z: -5.55,
        }),
    );
    const cashier = world.spawn(
        MarketPersonTrait({ kind: MarketRole.Cashier }),
    );
    const file = await readFile(
        `${import.meta.dirname}/../../../public/assets/player.glb`,
    );
    const rig = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(Uint8Array.from(file).buffer, "");
    const mixer = new AnimationMixer(rig.scene);
    mixer
        .clipAction(rig.animations.find((clip) => clip.name === "idle")!)
        .play();
    mixer.update(0.1);
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    try {
        const draw = (character: typeof packer, x = -10, seconds = 0.4) => {
            const root = rig.scene.clone();
            root.rotation.y = Math.PI / 2;
            root.position.set(x, 0.8, -3.6);
            poseBody(character, root, { seconds });
            return root;
        };
        const face = (body: Object3D) => body.getWorldDirection(new Vector3());
        expect(face(draw(packer, -10.5)).x).toBeCloseTo(1);
        market.set(MarketTrait, { packingAtSeconds: 101.5 });
        expect(face(draw(packer, -10, 0.1)).x).toBeCloseTo(1);
        const turning = face(draw(packer, -10, 0.04));
        expect(turning.z).toBeLessThan(-0.1);
        expect(turning.x).toBeGreaterThan(0.1);
        const serving = draw(packer);
        expect(face(serving).z).toBeLessThan(-0.98);
        setUnixSeconds(world, 101.28);
        const folded = draw(packer);
        for (const hand of ["Middle2L", "Middle2R"]) {
            const point = serving
                .getObjectByName(hand)!
                .getWorldPosition(new Vector3());
            const closed = folded
                .getObjectByName(hand)!
                .getWorldPosition(new Vector3());
            expect(point.z).toBeLessThan(-4.05);
            expect(point.y).toBeGreaterThan(1.88);
            expect(closed.y).toBeLessThan(point.y - 0.08);
        }
        expect(face(draw(friend)).x).toBeCloseTo(1);
        cashier.set(MarketPersonTrait, { stage: MarketStage.Idle });
        expect(face(draw(packer)).x).toBeCloseTo(1);
        cashier.set(MarketPersonTrait, { stage: MarketStage.Arrive });
        await act(async () => useSettings.setState({ reducedMotion: true }));
        expect(face(draw(packer, -9.7, 0.05)).x).toBeCloseTo(1);
        expect(face(draw(packer, -9.7, 0.05)).z).toBeLessThan(-0.95);
    } finally {
        await page.unmount();
        useSettings.setState({ reducedMotion });
    }
});

it("lifts the sunhat clear of the eyes when the islander approaches", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const carrier = world.spawn(MarketLoadTrait({ goods: "LL" }));
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    try {
        const root = islander(0);
        const head = root.getObjectByName("Head")!;
        poseBody(carrier, root);
        expect(head.getWorldDirection(new Vector3()).y).toBeGreaterThan(0.25);
        expect(root.getWorldDirection(new Vector3()).y).toBe(0);
        const away = islander(0);
        away.rotation.y = Math.PI;
        poseBody(carrier, away, { seconds: 1 });
        expect(
            away.getObjectByName("Head")!.getWorldDirection(new Vector3()).y,
        ).toBeCloseTo(0);
    } finally {
        await page.unmount();
    }
});

for (const reducedMotion of [false, true]) {
    it(`carries pops among limes and juice with ${reducedMotion ? "reduced" : "full"} motion`, async ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const previous = useSettings.getState().reducedMotion;
        useSettings.setState({ reducedMotion });
        world.spawn(MarketTrait({ slots: 5 }));
        const carrier = world.spawn(MarketLoadTrait({ goods: "LPJP" }));
        const now = vi.spyOn(performance, "now").mockReturnValue(1000);
        const page = await create(
            <WorldProvider world={world}>
                <MarketCrates />
            </WorldProvider>,
        );
        const scene = page.scene.instance;
        const draw = async (milliseconds: number) => {
            now.mockReturnValue(milliseconds);
            await act(() => page.advanceFrames(1, 1 / 60));
        };
        const heights = () => {
            const pops = scene.getObjectByName("pops");
            if (!(pops instanceof InstancedMesh)) throw new Error("No pops");
            return Array.from({ length: pops.count }, (_, index) => {
                const matrix = new Matrix4();
                pops.getMatrixAt(index, matrix);
                return new Vector3().setFromMatrixColumn(matrix, 1).length();
            });
        };
        try {
            const root = islander(2);
            root.rotation.y = 2;
            poseBody(carrier, root);
            await draw(1000);
            expect(positions(scene, "limes")).toHaveLength(1);
            expect(positions(scene, "bottles")).toHaveLength(1);
            const pops = positions(scene, "pops");
            expect(pops).toHaveLength(2);
            const out = new Vector3();
            for (const [batch, index] of [1, 3].entries()) {
                expect(
                    readHeldSlot(carrier, {
                        index,
                        product: MarketProduct.Pop,
                        out,
                    }),
                ).toBe(true);
                expect(out.distanceTo(pops[batch])).toBeLessThan(0.001);
            }
            const [resting] = heights();
            hearStreamedEvent(world, MarketMovedEvent, {
                site: MarketSite.Freezer,
                character: carrier,
                action: MarketAction.Collect,
                product: MarketProduct.Pop,
                count: 1,
                coins: 0,
                loadIndex: 4,
                stockIndex: 0,
            });
            carrier.set(MarketLoadTrait, { goods: "LPJPP" });
            await draw(1200);
            expect(positions(scene, "pops")).toHaveLength(
                reducedMotion ? 3 : 2,
            );
            await draw(1330);
            const landed = heights();
            expect(landed).toHaveLength(3);
            expect(landed[0]).toBeCloseTo(resting);
            if (reducedMotion) expect(landed[2]).toBeCloseTo(resting);
            else expect(landed[2]).toBeLessThan(resting * 0.95);
            await draw(1660);
            expect(heights()[2]).toBeCloseTo(resting);
        } finally {
            now.mockRestore();
            await page.unmount();
            useSettings.setState({ reducedMotion: previous });
        }
    });
}

for (const reducedMotion of [false, true]) {
    it(`${reducedMotion ? "rests" : "squashes"} only newly landed fruit onto the crate's floor with ${reducedMotion ? "reduced" : "full"} motion`, async ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const previous = useSettings.getState().reducedMotion;
        useSettings.setState({ reducedMotion });
        const carrier = world.spawn(MarketLoadTrait({ goods: "LJ" }));
        const now = vi.spyOn(performance, "now").mockReturnValue(1000);
        const page = await create(
            <WorldProvider world={world}>
                <MarketCrates />
            </WorldProvider>,
        );
        const scene = page.scene.instance;
        // How far the bottom of each item sits from the grip.
        const read = (name: string, radius: number) => {
            const mesh = scene.getObjectByName(name);
            if (!(mesh instanceof InstancedMesh)) throw new Error(name);
            return Array.from({ length: mesh.count }, (_, index) => {
                const matrix = new Matrix4();
                mesh.getMatrixAt(index, matrix);
                const height = new Vector3()
                    .setFromMatrixColumn(matrix, 1)
                    .length();
                const width = new Vector3()
                    .setFromMatrixColumn(matrix, 0)
                    .length();
                return {
                    height,
                    width,
                    floor: matrix.elements[13] - height * radius,
                };
            });
        };
        const draw = async (milliseconds: number) => {
            now.mockReturnValue(milliseconds);
            await act(() => page.advanceFrames(1, 1 / 60));
        };
        try {
            poseBody(carrier, islander(0));
            await draw(1000);
            const [resting] = read("limes", 0.23);
            const [glass] = read("bottles", 0.29);
            const pick = {
                site: MarketSite.Tree,
                character: carrier,
                action: MarketAction.Pick,
                product: MarketProduct.Lime,
                count: 1,
                coins: 0,
                loadIndex: 2,
                stockIndex: 0,
            };
            hearStreamedEvent(world, MarketMovedEvent, pick);
            carrier.set(MarketLoadTrait, { goods: "LJL" });
            await draw(1310);
            const [older, landed] = read("limes", 0.23);
            expect(older).toEqual(resting);
            if (reducedMotion)
                expect(landed.height).toBeCloseTo(resting.height);
            else {
                expect(landed.height).toBeLessThan(resting.height * 0.9);
                expect(landed.width).toBeGreaterThan(resting.width);
            }
            expect(landed.floor).toBeCloseTo(resting.floor);
            await draw(1660);
            expect(read("limes", 0.23)[1].height).toBeCloseTo(resting.height);
            // Glass keeps its shape.
            hearStreamedEvent(world, MarketMovedEvent, {
                ...pick,
                site: MarketSite.Press,
                action: MarketAction.Collect,
                product: MarketProduct.Bottle,
                loadIndex: 1,
            });
            await draw(1970);
            expect(read("bottles", 0.29)[0].height).toBeCloseTo(glass.height);
        } finally {
            now.mockRestore();
            await page.unmount();
            useSettings.setState({ reducedMotion: previous });
        }
    });
}

it("shows the face of a flat pop to the camera whichever way its carrier turns", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const carrier = world.spawn(MarketLoadTrait({ goods: "P" }));
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    try {
        const root = islander(0);
        const matrix = new Matrix4();
        const turn = new Quaternion();
        let previous: number | undefined;
        for (let step = 0; step <= 360; step++) {
            root.rotation.set(0, (step * Math.PI) / 180, 0);
            poseBody(carrier, root, { seconds: 1 / 60 });
            await act(() => page.advanceFrames(1, 1 / 60));
            const pops = page.scene.instance.getObjectByName("pops");
            if (!(pops instanceof InstancedMesh)) throw new Error("No pops");
            pops.getMatrixAt(0, matrix);
            const face = new Vector3().setFromMatrixColumn(matrix, 2);
            const yaw = Math.atan2(face.x, face.z);
            expect(Math.abs(yaw)).toBeLessThan(0.6);
            // No step of the turn flips it.
            if (previous !== undefined)
                expect(Math.abs(yaw - previous)).toBeLessThan(0.2);
            previous = yaw;
            expect(readHeldTurn(carrier, turn)).toBe(true);
            const held = new Vector3(0, 0, 1).applyQuaternion(turn);
            expect(Math.atan2(held.x, held.z)).toBeCloseTo(yaw);
        }
    } finally {
        await page.unmount();
    }
});

it("keeps oranges in pickup order beside every other good as an older lime leaves", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    world.spawn(MarketTrait({ slots: 5 }));
    const carrier = world.spawn(MarketLoadTrait({ goods: "LOJPO" }));
    const page = await create(
        <WorldProvider world={world}>
            <MarketCrates />
        </WorldProvider>,
    );
    const scene = page.scene.instance;
    const held = (index: number) => {
        const out = new Vector3();
        const product = MarketProduct.Orange;
        expect(readHeldSlot(carrier, { index, product, out })).toBe(true);
        return out;
    };
    const expectOranges = (...slots: number[]) => {
        const oranges = positions(scene, "oranges");
        expect(oranges).toHaveLength(slots.length);
        slots.forEach((slot, index) =>
            expect(oranges[index].distanceTo(held(slot))).toBeLessThan(0.001),
        );
    };
    try {
        poseBody(carrier, islander(1));
        await act(() => page.advanceFrames(1, 1 / 60));
        for (const name of ["limes", "bottles", "pops"])
            expect(positions(scene, name)).toHaveLength(1);
        expectOranges(1, 4);
        carrier.set(MarketLoadTrait, { goods: "OJPO" });
        await act(() => page.advanceFrames(1, 1 / 60));
        expect(positions(scene, "limes")).toHaveLength(0);
        expectOranges(0, 3);
    } finally {
        await page.unmount();
    }
});
