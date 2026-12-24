// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { createGameWorld, defineGame, WorldProvider } from "@spawnite/engine";
import { hearStreamedEvent, setUnixSeconds } from "@spawnite/engine/testing";
import { Box3, Mesh, Vector3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Workshops } from "../../../src/market/grove/Workshops";
import { marketSpots } from "../../../src/market/layout";
import {
    createFraming,
    readFrameHeight,
} from "../../../src/market/controls/framing";
import { plateau } from "../../../src/land/layout";
import {
    MarketAction,
    MarketMovedEvent,
    MarketProduct,
    MarketSite,
} from "../../../src/market/market";
import { createGroveShade } from "../../../src/market/grove/workshopModels";

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => vi.unstubAllGlobals());

it("grounds purchased models on the slope without shading an unpaid site", () => {
    const slope = { readHeightAt: ({ z }: Pick<Vector3, "z">) => 1 - 0.1 * z };
    const market = {
        built: 2,
        extraBuilt: false,
        orangeTrees: 0,
        compost: false,
    };
    expect(createGroveShade(slope, market)).toBeNull();
    const tree = createGroveShade(slope, {
        ...market,
        built: 3,
        extraBuilt: true,
    });
    expect(tree).not.toBeNull();
    tree?.computeBoundingBox();
    expect(tree?.boundingBox?.max.x).toBeLessThan(-19);
    const all = createGroveShade(slope, { ...market, built: 7 });
    expect(all).not.toBeNull();
    if (!all) return;
    const vertices = all.getAttribute("position");
    for (let index = 0; index < vertices.count; index++) {
        const point = new Vector3().fromBufferAttribute(vertices, index);
        const height = point.y - slope.readHeightAt(point);
        expect(height).toBeGreaterThan(0);
        expect(height).toBeLessThan(0.06);
    }
    all.computeBoundingBox();
    expect(all.boundingBox?.max.x).toBeGreaterThan(marketSpots.spout[0]);
    tree?.dispose();
    all.dispose();
});

const empty: Parameters<typeof Workshops>[0]["market"] = {
    built: 0,
    compost: false,
    hopper: 0,
    spout: 0,
    freezerFruit: 0,
    frozenPops: 0,
    popAtSeconds: 0,
    popSales: 0,
};

async function shapes(built: number, compost: boolean) {
    const view = await create(
        <Workshops market={{ ...empty, built, compost }} />,
    );
    const boxes: Box3[] = [];
    let nearest = Infinity;
    let hutEdge = Infinity;
    const vertex = new Vector3();
    const scene = view.scene.instance;
    scene.updateMatrixWorld(true);
    scene.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        boxes.push(new Box3().setFromObject(object));
        const vertices = object.geometry.getAttribute("position");
        for (let index = 0; index < vertices.count; index++) {
            vertex
                .fromBufferAttribute(vertices, index)
                .applyMatrix4(object.matrixWorld);
            const groundZ =
                vertex.z -
                (vertex.y - plateau) / Math.tan((40 * Math.PI) / 180);
            nearest = Math.min(nearest, groundZ);
            if (Math.abs(vertex.x - marketSpots.basket[0]) < 1.1)
                hutEdge = Math.min(hutEdge, groundZ);
        }
    });
    await view.unmount();
    return { boxes, nearest, hutEdge };
}

it("reveals the basket hut with the automatic press, behind a clear walk", async () => {
    expect((await shapes(6, false)).boxes).toHaveLength(0);
    const { boxes, nearest, hutEdge } = await shapes(7, false);
    expect(hutEdge).toBeGreaterThan(marketSpots.basket[1] + 1.05);
    for (const [x] of [
        marketSpots.basket,
        marketSpots.hopper,
        marketSpots.spout,
    ]) {
        expect(
            boxes.some(
                (box) =>
                    box.min.x < x &&
                    box.max.x > x &&
                    box.min.z >= 5.3 &&
                    box.max.y > plateau + 0.6,
            ),
        ).toBe(true);
    }
    expect(nearest).toBeGreaterThan(5.1 - 1.4 / Math.tan((40 * Math.PI) / 180));
});

it("puts compost just west of the path only on the room's first need", async () => {
    expect((await shapes(3, false)).boxes).toHaveLength(0);
    const { boxes } = await shapes(3, true);
    const aspect = 390 / 844;
    const frame = createFraming();
    const [x, z] = marketSpots.compost;
    frame.follow({ x, z, aspect, isMoving: false, deltaSeconds: 2 });
    const left = frame.focus.x - (readFrameHeight(aspect) * aspect) / 2;
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
        expect(box.min.x).toBeGreaterThan(left);
        expect(box.max.x).toBeLessThan(-22.25);
        expect(box.min.z).toBeLessThan(marketSpots.compost[1]);
        expect(box.max.z).toBeGreaterThan(marketSpots.compost[1]);
    }
});

it("raises a newly purchased machine but keeps it full size when the market loads", async () => {
    const before = await create(<Workshops market={{ ...empty, built: 6 }} />);
    const after = <Workshops market={{ ...empty, built: 7 }} />;
    await before.update(after);
    const height = () => new Box3().setFromObject(before.scene.instance).max.y;
    await before.advanceFrames(1, 0.035);
    const during = height();
    // Still going up once the buyer has had a second to run off.
    await before.advanceFrames(50, 0.02);
    const later = height();
    await before.advanceFrames(50, 0.02);
    const settled = height();
    expect(during).toBeLessThan(later);
    expect(later).toBeLessThan(settled * 0.9);
    await before.unmount();
    const loaded = await create(after);
    await loaded.advanceFrames(1, 0.035);
    expect(new Box3().setFromObject(loaded.scene.instance).max.y).toBeCloseTo(
        settled,
    );
    await loaded.unmount();
});

it("shows a product silhouette only where a tray is empty", async () => {
    const trays = (hopper: number, spout: number) => (
        <Workshops market={{ ...empty, built: 7, hopper, spout }} />
    );
    const view = await create(trays(0, 0));
    function emptyTrays() {
        const centres: number[] = [];
        const scene = view.scene.instance;
        scene.updateMatrixWorld(true);
        scene.traverseVisible((object) => {
            if (!(object instanceof Mesh)) return;
            const bounds = new Box3().setFromObject(object);
            for (const spot of [marketSpots.hopper, marketSpots.spout]) {
                if (
                    bounds.min.x < spot[0] &&
                    bounds.max.x > spot[0] &&
                    bounds.min.y > plateau
                ) {
                    centres.push(spot[0]);
                }
            }
        });
        return centres;
    }
    expect(emptyTrays()).toEqual([-10, -7.4]);
    await view.update(trays(1, 0));
    expect(emptyTrays()).toEqual([-7.4]);
    await view.update(trays(0, 1));
    expect(emptyTrays()).toEqual([-10]);
    await view.update(trays(1, 1));
    expect(emptyTrays()).toEqual([]);
    await view.unmount();
});

async function openFreezer(built: number) {
    const world = createGameWorld(
        defineGame({ name: "market", start: "market" }),
    );
    setUnixSeconds(world, 100);
    const workshops = (now: Partial<typeof empty>) => (
        <WorldProvider world={world}>
            <Workshops market={{ ...empty, built, ...now }} />
        </WorldProvider>
    );
    const view = await create(workshops({}));
    const scene = view.scene.instance;
    const [x] = marketSpots.freezerBody;
    return {
        view,
        wait: (seconds: number) => setUnixSeconds(world, seconds),
        update: (now: Partial<typeof empty>) => view.update(workshops(now)),
        measure() {
            const box = new Box3();
            scene.updateMatrixWorld(true);
            scene.traverseVisible((object) => {
                if (!(object instanceof Mesh)) return;
                const part = new Box3().setFromObject(object);
                // The flat contact shade blocks nobody's way.
                const isSolid = part.max.y > plateau + 0.1;
                if (isSolid && part.min.x < x + 1) box.union(part);
            });
            return box;
        },
        hear: (site: MarketSite, action: MarketAction) =>
            hearStreamedEvent(world, MarketMovedEvent, {
                action,
                site,
                character: null,
                count: 1,
                coins: 0,
                product: MarketProduct.Pop,
                loadIndex: 0,
                stockIndex: 0,
            }),
    };
}

it("raises the freezer only once its own site is paid", async () => {
    const { view, update, measure } = await openFreezer(11);
    expect(measure().isEmpty()).toBe(true);
    await update({ built: 12 });
    await view.advanceFrames(1, 0.035);
    const rising = measure().max.y;
    await view.advanceFrames(40, 0.02);
    const box = measure();
    expect(rising).toBeLessThan(box.max.y);
    for (const [, z] of [marketSpots.freezerIn, marketSpots.freezerOut]) {
        expect(box.min.z).toBeLessThan(z);
        expect(box.max.z).toBeGreaterThan(z);
    }
    expect(box.max.x).toBeLessThan(marketSpots.freezerIn[0]);
    await view.unmount();
});

it("throws the freezer's lid for its own pop and never for the press", async () => {
    const { view, measure, hear, wait } = await openFreezer(12);
    await view.advanceFrames(1, 0.02);
    const shut = measure().min.x;
    for (const [site, isThrown] of [
        [MarketSite.Press, false],
        [MarketSite.Freezer, true],
    ] as const) {
        wait(100);
        await act(async () => hear(site, MarketAction.Freeze));
        wait(100.12);
        await view.advanceFrames(1, 0.12);
        // The lid tips west, off the path.
        const { x } = measure().min;
        expect(x < shut - 0.2).toBe(isThrown);
    }
    await view.unmount();
});
