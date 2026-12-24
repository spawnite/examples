import { create, act } from "@react-three/test-renderer";
import {
    useSettings,
    createTransform,
    TransformTrait,
    createGameWorld,
    defineGame,
    requireAuthority,
    spawn,
    setTrait,
    WelcomesTrait,
    WorldProvider,
    type Entity,
    type PlaySoundOptions,
} from "@spawnite/engine";
import { hearStreamedEvent, setUnixSeconds } from "@spawnite/engine/testing";
import { InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    MarketProduct,
    MarketAction,
    MarketMovedEvent,
    MarketSite,
    MarketTrait,
    type MarketMove,
} from "../../../src/market/market";
import {
    heldGoods,
    landSeconds,
    readHeldSlot,
    readHeldTurn,
    trackGrip,
} from "../../../src/market/controls/crate";
import {
    compostAnchor,
    freezerInAnchor,
    freezerOutAnchor,
    fruitAnchor,
    trayAnchor,
} from "../../../src/market/grove/anchors";
import {
    giftSeconds,
    jumps,
    lastCoinSeconds,
} from "../../../src/market/grove/growth";
import { MarketCues } from "../../../src/market/cues/MarketCues";
import { aboveNames } from "../../../src/market/controls/MarketPlate";
import { displaySlot } from "../../../src/market/stand/anchors";
import { hand } from "../../../src/market/stand/folk";
import { readStockSeconds, stockSeconds } from "../../../src/market/products";
import { saleSeconds } from "../../../src/market/stand/transfers";

let player: Entity;
const sound = vi.fn<(url: string, options: PlaySoundOptions) => void>();
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    preloadSound: vi.fn(),
    useCharacter: () => player,
    playSoundIfReady: (url: string, options: PlaySoundOptions) =>
        sound(url, options),
    Music: () => null,
}));

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
    vi.unstubAllGlobals();
    sound.mockClear();
});

function readSounds() {
    return sound.mock.calls.map(([url]) => url);
}

async function openMarket(started = true) {
    const world = createGameWorld(
        defineGame({ name: "market", start: "market" }),
    );
    const writer = requireAuthority(world);
    const market = spawn(writer, { traits: [MarketTrait({ started })] });
    const first = spawn(writer, { position: [-11, 0.8, -3.6] });
    player = first;
    const second = spawn(writer, { position: [-9, 0.8, -3.6] });
    const view = await create(
        <WorldProvider world={world}>
            <MarketCues />
        </WorldProvider>,
    );
    const move = (action: MarketAction, values: Partial<MarketMove> = {}) =>
        hearStreamedEvent(world, MarketMovedEvent, {
            action,
            character: first,
            site: MarketSite.Till,
            count: 1,
            coins: 0,
            product: MarketProduct.Lime,
            loadIndex: 0,
            stockIndex: 0,
            ...values,
        });
    const matrices = (name: string) => {
        const mesh = view.scene.instance.getObjectByName(name);
        if (!(mesh instanceof InstancedMesh)) return [];
        return Array.from({ length: mesh.count }, (_, index) => {
            const matrix = new Matrix4();
            mesh.getMatrixAt(index, matrix);
            return matrix;
        });
    };
    const positions = (name: string) =>
        matrices(name).map((matrix) =>
            new Vector3().setFromMatrixPosition(matrix),
        );
    const advance = async (seconds: number) => {
        await act(async () => {
            await view.advanceFrames(1, seconds);
        });
    };
    const close = async () => {
        await view.unmount();
        world.destroy();
    };
    return {
        view,
        move,
        matrices,
        positions,
        advance,
        close,
        second,
        first,
        world,
        market,
        writer,
    };
}

it("shows the starter pile only until the market takes it", async () => {
    const { advance, close, positions, writer, market } =
        await openMarket(false);
    try {
        await advance(0.01);
        const pile = positions("market-coins");
        expect(pile.length).toBeGreaterThan(2);
        expect(
            pile.every((place) => Math.hypot(place.x + 12, place.z + 1) < 1),
        ).toBe(true);
        await act(async () => {
            setTrait(writer, market, MarketTrait, { started: true });
        });
        await advance(0.01);
        expect(positions("market-coins")).toEqual([]);
        expect(sound).not.toHaveBeenCalled();
    } finally {
        await close();
    }
});

it("lets the last paid coins land after walking away without celebrating a hire", async () => {
    const { advance, move, positions, close } = await openMarket();
    try {
        move(MarketAction.Pay, { coins: 2, site: MarketSite.Cashier });
        await advance(0.075);
        expect(positions("market-coins")).toHaveLength(2);
        await advance(0.12);
        expect(positions("market-coins")).toEqual([]);
        expect(readSounds()).toEqual(["assets/sounds/pay.mp3"]);
        move(MarketAction.Pay, { coins: 1, site: MarketSite.Cashier });
        move(MarketAction.Build, { coins: 18, site: MarketSite.Cashier });
        await advance(0.1);
        expect(positions("market-coins")).toHaveLength(1);
        expect(readSounds()).toEqual(["assets/sounds/pay.mp3"]);
        await advance(0.06);
        expect(positions("market-stars").length).toBeGreaterThan(1);
        expect(readSounds()).toEqual([
            "assets/sounds/pay.mp3",
            "assets/sounds/pay.mp3",
            "assets/sounds/hire.mp3",
        ]);
    } finally {
        await close();
    }
});

it("fans starter coins around both sides of the hat as the carrier crosses the pile", async () => {
    const { advance, move, close, positions, writer, first } =
        await openMarket();
    try {
        setTrait(
            writer,
            first,
            TransformTrait,
            createTransform({ position: [-12, 0.8, -1] }),
        );
        move(MarketAction.Start, { coins: 30 });
        await advance(0.19);
        expect(sound).not.toHaveBeenCalled();
        const coins = positions("market-coins");
        expect(coins.some(({ x }) => x < -12.7)).toBe(true);
        expect(coins.some(({ x }) => x > -11.3)).toBe(true);
        await advance(0.12);
        expect(readSounds()).toEqual(["assets/sounds/sweep.mp3"]);
    } finally {
        await close();
    }
});

it("waits for the sale to reach the ledge then follows each actual collector once", async () => {
    const { advance, move, positions, close, second } = await openMarket();
    try {
        move(MarketAction.Sell, { coins: 6 });
        move(MarketAction.Sweep, { coins: 6 });
        move(MarketAction.Sell, { coins: 6, character: second });
        move(MarketAction.Sweep, { coins: 6, character: second });
        await advance(saleSeconds - 0.03);
        expect(positions("market-coins")).toEqual([]);
        expect(readSounds()).toEqual([]);
        await advance(0.2);
        const coins = positions("market-coins");
        expect(coins.some((point) => point.x < -10.8)).toBe(true);
        expect(coins.some((point) => point.x > -10)).toBe(true);
        await advance(0.15);
        expect(positions("market-coins")).toEqual([]);
        expect(readSounds()).toEqual([
            "assets/sounds/sale.mp3",
            "assets/sounds/sale.mp3",
            "assets/sounds/sweep.mp3",
            "assets/sounds/sweep.mp3",
        ]);
    } finally {
        await close();
    }
});

it("clears pending sounds and movement on a new welcome", async () => {
    const { advance, move, positions, close, world } = await openMarket();
    try {
        move(MarketAction.Sell, { coins: 6 });
        move(MarketAction.Sweep, { coins: 6 });
        await advance(0.08);
        await act(async () => {
            world.add(WelcomesTrait({ count: 1 }));
        });
        await advance(0.22);
        expect(positions("market-coins")).toEqual([]);
        expect(readSounds()).toEqual([]);
        move(MarketAction.Sell, { coins: 6 });
        await advance(saleSeconds + 0.02);
        expect(readSounds()).toEqual(["assets/sounds/sale.mp3"]);
    } finally {
        await close();
    }
});

it("springs the first pair from separate branches into the moving player's basket", async () => {
    const { advance, move, positions, close, writer, first } =
        await openMarket();
    try {
        const site = MarketSite.Tree;
        move(MarketAction.Build, { coins: 8, site });
        move(MarketAction.Pick, { site, stockIndex: 1 });
        move(MarketAction.Pick, { site, loadIndex: 1 });
        await advance(giftSeconds - 0.01);
        expect(readSounds()).toEqual(["assets/sounds/build.mp3"]);
        expect(positions("market-limes")).toEqual([]);
        await advance(0.08);
        const fruit = positions("market-limes");
        expect(fruit).toHaveLength(2);
        expect(fruit[0].distanceTo(fruit[1])).toBeGreaterThan(0.3);
        // Off the crown as tall as it stands, not off the grown tree.
        for (const { y } of fruit)
            expect(y).toBeLessThan(fruitAnchor(site, 0)[1]);
        setTrait(
            writer,
            first,
            TransformTrait,
            createTransform({
                position: [-18, 0.8, 4.5],
                rotation: [0, Math.PI / 2, 0],
            }),
        );
        await advance(landSeconds - 0.0701);
        const arrivals = positions("market-limes");
        expect(arrivals).toHaveLength(2);
        expect(arrivals[0].x).toBeCloseTo(-18.57, 2);
        expect(arrivals[0].z).toBeCloseTo(4.67, 2);
        expect(arrivals[1].z).toBeCloseTo(4.33, 2);
        await advance(0.02);
        expect(positions("market-limes")).toEqual([]);
        const picks = sound.mock.calls.filter(
            ([url]) => url === "assets/sounds/pick.mp3",
        );
        expect(picks).toHaveLength(2);
        expect(picks[1][1].pitch).toBeGreaterThan(Number(picks[0][1].pitch));
    } finally {
        await close();
    }
});

it("takes only the matching goods to their actual slots and leaves runner visuals alone", async () => {
    const { advance, move, positions, close } = await openMarket();
    try {
        move(MarketAction.Stock, {
            site: MarketSite.Rack,
            stockIndex: 3,
            loadIndex: 1,
            product: MarketProduct.Bottle,
        });
        move(MarketAction.Stock, { site: MarketSite.Shelf, character: null });
        await advance(readStockSeconds(MarketProduct.Bottle) - 0.002);
        expect(positions("market-limes")).toHaveLength(0);
        const bottles = positions("market-bottles");
        expect(bottles).toHaveLength(1);
        expect(bottles[0].x).toBeCloseTo(-7.505, 1);
        expect(bottles[0].z).toBeCloseTo(-1.5, 1);
        await advance(0.02);
        expect(positions("market-bottles")).toHaveLength(0);
        expect(readSounds()).toEqual(["assets/sounds/glass.mp3"]);
    } finally {
        await close();
    }
});

it("lands a lime before the pour, caps on completion and flies the bottle back separately", async () => {
    const { advance, move, positions, close, world, writer, market, first } =
        await openMarket();
    try {
        const site = MarketSite.Press;
        // Stand by the press, where its pour can be heard.
        setTrait(
            writer,
            first,
            TransformTrait,
            createTransform({ position: [-10, 0.8, 4.5] }),
        );
        setUnixSeconds(world, 100);
        await advance(0.01);
        await act(async () => {
            setTrait(writer, market, MarketTrait, { bottleAtSeconds: 103 });
        });
        move(MarketAction.Feed, { site });
        await advance(0.1);
        expect(positions("market-limes")).toHaveLength(1);
        expect(sound).not.toHaveBeenCalled();
        await advance(stockSeconds - 0.08);
        expect(readSounds()).toEqual(["assets/sounds/drop.mp3"]);
        setUnixSeconds(world, 100.87);
        await advance(0.65);
        await advance(0.08);
        expect(readSounds()).toEqual([
            "assets/sounds/drop.mp3",
            "assets/sounds/press.mp3",
        ]);
        move(MarketAction.Bottle, {
            site,
            product: MarketProduct.Bottle,
            character: null,
        });
        await advance(0.02);
        expect(sound.mock.calls.at(-1)?.[0]).toBe("assets/sounds/cap.mp3");
        expect(positions("market-bottles")).toHaveLength(0);
        move(MarketAction.Collect, { site, product: MarketProduct.Bottle });
        await advance(0.12);
        expect(positions("market-bottles")).toHaveLength(1);
        await advance(landSeconds - 0.11);
        expect(positions("market-bottles")).toHaveLength(0);
    } finally {
        await close();
    }
});

it("keeps one local refusal soft and leaves delivery sounds on with motion reduced", async () => {
    const previous = useSettings.getState().reducedMotion;
    useSettings.setState({ reducedMotion: true });
    const { advance, move, positions, close, second } = await openMarket();
    try {
        move(MarketAction.Wrong, {
            site: MarketSite.Rack,
            product: MarketProduct.Bottle,
        });
        move(MarketAction.Empty, { site: MarketSite.Press, character: second });
        move(MarketAction.Stock, { site: MarketSite.Shelf });
        await advance(0.1);
        expect(positions("market-limes")).toHaveLength(0);
        await advance(stockSeconds - 0.08);
        expect(readSounds()).toEqual([
            "assets/sounds/miss.mp3",
            "assets/sounds/drop.mp3",
        ]);
        expect(positions("market-stars")).toHaveLength(0);
    } finally {
        await close();
        useSettings.setState({ reducedMotion: previous });
    }
});

it("releases a mixed load from the crate in front of the moving islander", async () => {
    const { advance, move, positions, close } = await openMarket();
    try {
        move(MarketAction.Stock, {
            site: MarketSite.Rack,
            stockIndex: 2,
            loadIndex: 1,
            product: MarketProduct.Bottle,
        });
        await advance(0.0001);
        const [bottle] = positions("market-bottles");
        expect(bottle.x).toBeCloseTo(-10.83, 2);
        expect(bottle.z).toBeCloseTo(-4.17, 2);
        expect(bottle.y).toBeCloseTo(2.355, 2);
    } finally {
        await close();
    }
});

it("does not delay a friend's harvest on an older tree while a new tree sprouts", async () => {
    const { advance, move, positions, close, second } = await openMarket();
    try {
        move(MarketAction.Build, { site: MarketSite.SecondTree, coins: 16 });
        move(MarketAction.Pick, { site: MarketSite.Tree, character: second });
        await advance(0.08);
        expect(positions("market-limes")).toHaveLength(1);
    } finally {
        await close();
    }
});

it("flies one last coin to the plot, then kicks up dust at each jump", async () => {
    const { advance, move, positions, matrices, close, first, writer } =
        await openMarket();
    try {
        setTrait(
            writer,
            first,
            TransformTrait,
            createTransform({ position: [-17, 0.8, 4.5] }),
        );
        move(MarketAction.Build, { site: MarketSite.SecondTree, coins: 18 });
        await advance(0.16);
        expect(positions("market-coins")).toHaveLength(1);
        const size = matrices("market-coins")[0].getMaxScaleOnAxis();
        expect(size).toBeGreaterThan(1.3);
        expect(size).toBeLessThan(1.6);
        expect(positions("market-dust")).toEqual([]);
        expect(readSounds()).toEqual([]);
        await advance(lastCoinSeconds - 0.16 + 0.1);
        expect(readSounds()).toEqual(["assets/sounds/build.mp3"]);
        expect(positions("market-dust").length).toBeGreaterThan(5);
        for (const [index, { atSeconds }] of jumps.slice(1).entries()) {
            await advance(atSeconds - jumps[index].atSeconds);
            expect(
                positions("market-dust").length,
                `${atSeconds}`,
            ).toBeGreaterThan(5);
        }
        await advance(0.45);
        expect(positions("market-dust")).toEqual([]);
    } finally {
        await close();
    }
});

it("takes a player's bottle round the hat to the rack, large and slow enough to follow", async () => {
    const { advance, move, positions, matrices, view, close } =
        await openMarket();
    try {
        const bottle = {
            site: MarketSite.Rack,
            product: MarketProduct.Bottle,
        };
        move(MarketAction.Stock, { ...bottle, loadIndex: 0 });
        move(MarketAction.Stock, { ...bottle, loadIndex: 1, stockIndex: 1 });
        move(MarketAction.Stock, { site: MarketSite.Shelf });
        await advance(0.23);
        expect(positions("market-limes")).toHaveLength(1);
        // Names draw over the world, and a bottle in flight over a name.
        const flying = view.scene.instance.getObjectByName("market-bottles");
        expect(flying?.parent?.renderOrder).toBe(aboveNames);
        expect(flying).toHaveProperty("material.transparent", true);
        const [west, east] = positions("market-bottles");
        expect(east.x - west.x).toBeGreaterThan(1.8);
        for (const matrix of matrices("market-bottles"))
            expect(matrix.getMaxScaleOnAxis()).toBeGreaterThan(1.7);
        expect(positions("market-stars").length).toBeGreaterThan(2);
        await advance(readStockSeconds(MarketProduct.Bottle) - 0.22);
        expect(positions("market-bottles")).toEqual([]);
        expect(readSounds()).toContain("assets/sounds/glass.mp3");
    } finally {
        await close();
    }
});

it("sends each bottle round the basket's side of the hat", async () => {
    const { advance, move, positions, writer, first, close } =
        await openMarket();
    try {
        const west = Math.PI / 2;
        for (const [yaw, side] of [
            [west, -1],
            [-west, 1],
        ]) {
            setTrait(
                writer,
                first,
                TransformTrait,
                createTransform({
                    position: [-8.3, 0.8, -0.5],
                    rotation: [0, yaw, 0],
                }),
            );
            for (const loadIndex of [0, 1])
                move(MarketAction.Stock, {
                    site: MarketSite.Rack,
                    product: MarketProduct.Bottle,
                    loadIndex,
                    stockIndex: loadIndex,
                });
            await advance(0.2);
            const bottles = positions("market-bottles");
            expect(bottles).toHaveLength(2);
            for (const { x } of bottles)
                expect((x + 8.3) * side).toBeGreaterThan(0.7);
            await advance(1);
        }
    } finally {
        await close();
    }
});

it("sounds the opening pair in quick succession before they arrive together", async () => {
    const { advance, move, close } = await openMarket();
    try {
        const site = MarketSite.Tree;
        move(MarketAction.Build, { coins: 8, site });
        move(MarketAction.Pick, { site, stockIndex: 1 });
        move(MarketAction.Pick, { site, loadIndex: 1 });
        await advance(giftSeconds + 0.02);
        expect(readSounds()).toEqual([
            "assets/sounds/build.mp3",
            "assets/sounds/pick.mp3",
        ]);
        await advance(0.07);
        expect(readSounds()).toEqual([
            "assets/sounds/build.mp3",
            "assets/sounds/pick.mp3",
            "assets/sounds/pick.mp3",
        ]);
    } finally {
        await close();
    }
});

it("keeps both opening limes visible at the crest of their arcs", async () => {
    const { advance, move, close, positions, writer, first } =
        await openMarket();
    try {
        setTrait(
            writer,
            first,
            TransformTrait,
            createTransform({ position: [-21, 0.8, 4.5] }),
        );
        const site = MarketSite.Tree;
        move(MarketAction.Build, { site, coins: 8 });
        move(MarketAction.Pick, { site, stockIndex: 1 });
        move(MarketAction.Pick, { site, loadIndex: 1 });
        await advance(giftSeconds + 0.135);
        const [right, left] = positions("market-limes");
        expect(right.x - left.x).toBeGreaterThan(0.5);
    } finally {
        await close();
    }
});

it("drops a discard through the compost rim beside the mat", async () => {
    const { advance, move, close, positions, writer, first } =
        await openMarket();
    try {
        setTrait(
            writer,
            first,
            TransformTrait,
            createTransform({ position: [-21.4, 0.8, 1.5] }),
        );
        move(MarketAction.Discard, { site: MarketSite.Basket });
        await advance(stockSeconds - 0.0001);
        const [fruit] = positions("market-limes");
        expect(fruit.x).toBeCloseTo(-22.66, 2);
        expect(fruit.y).toBeCloseTo(1.68, 2);
        expect(fruit.z).toBeCloseTo(1.5, 2);
    } finally {
        await close();
    }
});

it("follows the moving grip until contact and releases the last bottle from that grip", async () => {
    const { advance, move, close, positions, first } = await openMarket();
    try {
        const hands = new Matrix4().makeTranslation(-8, 0.8, 4.5);
        trackGrip(first, hands);
        move(MarketAction.Collect, {
            site: MarketSite.Press,
            product: MarketProduct.Bottle,
        });
        await advance(0.12);
        hands.makeTranslation(-7.1, 0.9, 4.4);
        await advance(landSeconds - 0.1201);
        const [arrival] = positions("market-bottles");
        expect(arrival.x).toBeCloseTo(-7.27, 2);
        expect(arrival.y).toBeCloseTo(2.455, 2);
        expect(arrival.z).toBeCloseTo(3.83, 2);
        await advance(0.01);
        hands.makeTranslation(-8, 0.85, -0.5);
        move(MarketAction.Stock, {
            site: MarketSite.Rack,
            product: MarketProduct.Bottle,
        });
        trackGrip(first, null);
        await advance(0.0001);
        const [departure] = positions("market-bottles");
        expect(departure.x).toBeCloseTo(-8.17, 2);
        expect(departure.y).toBeCloseTo(2.405, 2);
        expect(departure.z).toBeCloseTo(-1.07, 2);
    } finally {
        trackGrip(first, null);
        await close();
    }
});

it("plays one response per transfer and keeps consecutive goods distinct", async () => {
    const { move, advance, close } = await openMarket();
    try {
        move(MarketAction.Pick, { site: MarketSite.Tree });
        await advance(landSeconds + 0.01);
        move(MarketAction.Collect, {
            site: MarketSite.Press,
            product: MarketProduct.Bottle,
            loadIndex: 1,
        });
        await advance(landSeconds + 0.01);
        move(MarketAction.Stock, {
            site: MarketSite.Rack,
            product: MarketProduct.Bottle,
        });
        await advance(readStockSeconds(MarketProduct.Bottle) + 0.01);
        move(MarketAction.Stock, { site: MarketSite.Shelf });
        await advance(stockSeconds + 0.01);
        const cues = sound.mock.calls;
        expect(readSounds()).toEqual([
            "assets/sounds/pick.mp3",
            "assets/sounds/lift.mp3",
            "assets/sounds/glass.mp3",
            "assets/sounds/drop.mp3",
        ]);
        for (const [, { concurrency }] of cues) {
            expect(concurrency?.cooldownSeconds).toBeGreaterThan(0);
            expect(concurrency?.cooldownSeconds).toBeLessThan(0.055);
        }
    } finally {
        await close();
    }
});

it("rings a higher bell and scatters more gold for a larger cashier sale", async () => {
    const { move, advance, positions, close } = await openMarket();
    try {
        const customer = { character: null, count: 2 };
        move(MarketAction.Sell, { ...customer, coins: 6 });
        await advance(saleSeconds + 0.13);
        const small = positions("market-stars").length;
        expect(small).toBeGreaterThan(0);
        await advance(2);
        move(MarketAction.Sell, {
            ...customer,
            coins: 12,
            product: MarketProduct.Bottle,
        });
        await advance(saleSeconds + 0.13);
        expect(readSounds()).toEqual([
            "assets/sounds/sale.mp3",
            "assets/sounds/sale.mp3",
        ]);
        const [first, second] = sound.mock.calls;
        expect(Number(second[1].pitch)).toBeGreaterThan(Number(first[1].pitch));
        expect(positions("market-stars").length).toBeGreaterThan(small);
        expect(positions("market-coins")).toHaveLength(0);
    } finally {
        await close();
    }
});

it("peels a full sale off the pile in waves that reach the collector in a rising cascade", async () => {
    const { move, advance, positions, close } = await openMarket();
    try {
        move(MarketAction.Sweep, { coins: 12 });
        await advance(0.001);
        const start = positions("market-coins");
        expect(start).toHaveLength(12);
        expect(
            new Set(start.map(({ x }) => x.toFixed(1))).size,
        ).toBeGreaterThan(1);
        expect(
            Math.max(...start.map(({ y }) => y)) -
                Math.min(...start.map(({ y }) => y)),
        ).toBeGreaterThan(0.1);
        await advance(0.28);
        const arriving = positions("market-coins");
        expect(arriving.length).toBeGreaterThan(0);
        expect(arriving.length).toBeLessThan(12);
        expect(readSounds()).toEqual(["assets/sounds/sweep.mp3"]);
        await advance(0.24);
        expect(positions("market-coins")).toEqual([]);
        expect(readSounds()).toEqual([
            "assets/sounds/sweep.mp3",
            "assets/sounds/sweep.mp3",
        ]);
        expect(Number(sound.mock.calls[1][1].pitch)).toBeGreaterThan(
            Number(sound.mock.calls[0][1].pitch),
        );
    } finally {
        await close();
    }
});

it("sounds the freezer latch when the pop comes out", async () => {
    const { move, close } = await openMarket();
    try {
        move(MarketAction.Freeze, {
            site: MarketSite.Freezer,
            product: MarketProduct.Pop,
            character: null,
        });
        expect(readSounds()).toEqual(["assets/sounds/cap.mp3"]);
    } finally {
        await close();
    }
});

it("drops a lime into the freezer's own tray with a puff of frost", async () => {
    const { move, advance, positions, close } = await openMarket();
    try {
        move(MarketAction.Feed, { site: MarketSite.Freezer, stockIndex: 2 });
        await advance(stockSeconds - 0.0001);
        const [lime] = positions("market-limes");
        expect(
            lime.distanceTo(new Vector3(...freezerInAnchor(2))),
        ).toBeLessThan(0.02);
        expect(positions("market-frost")).toHaveLength(0);
        await advance(0.1);
        expect(positions("market-limes")).toHaveLength(0);
        expect(positions("market-frost").length).toBeGreaterThan(2);
        expect(positions("market-stars")).toHaveLength(0);
    } finally {
        await close();
    }
});

it("twirls a pop out of the freezer and squares it to a turning basket", async () => {
    const { move, advance, positions, matrices, close, first } =
        await openMarket();
    try {
        const hands = new Matrix4()
            .makeRotationY(1)
            .setPosition(-23.4, 0.8, 0.4);
        trackGrip(first, hands);
        move(MarketAction.Collect, {
            site: MarketSite.Freezer,
            product: MarketProduct.Pop,
            stockIndex: 1,
        });
        await advance(0.0001);
        const [departure] = positions("market-pops");
        expect(
            departure.distanceTo(new Vector3(...freezerOutAnchor(1))),
        ).toBeLessThan(0.02);
        await advance(0.06);
        const frost = positions("market-frost");
        expect(frost.length).toBeGreaterThan(2);
        expect(
            frost.every(
                (flake) =>
                    flake.distanceTo(new Vector3(...freezerOutAnchor(1))) < 1,
            ),
        ).toBe(true);
        hands.makeRotationY(2.4).setPosition(-22, 0.8, 0.2);
        await advance(landSeconds - 0.0602);
        const [arrival] = matrices("market-pops");
        const turn = new Quaternion();
        const scale = new Vector3();
        const held = new Quaternion();
        arrival.decompose(new Vector3(), turn, scale);
        expect(readHeldTurn(first, held) && turn.angleTo(held)).toBeLessThan(
            0.05,
        );
        // It stays the size the basket draws from the next frame.
        expect(scale.y).toBeCloseTo(0.87 * hand, 2);
        expect(positions("market-bottles")).toHaveLength(0);
        expect(positions("market-limes")).toHaveLength(0);
    } finally {
        trackGrip(first, null);
        await close();
    }
});

it("carries mixed goods away at once and shrinks the pop into the compost", async () => {
    const { move, advance, positions, matrices, close, first } =
        await openMarket();
    try {
        const hands = new Matrix4()
            .makeRotationY(1.2)
            .setPosition(-21, 0.8, -1.4);
        trackGrip(first, hands);
        move(MarketAction.Stock, {
            site: MarketSite.PopCase,
            product: MarketProduct.Pop,
            loadIndex: 1,
        });
        move(MarketAction.Stock, { site: MarketSite.Shelf });
        move(MarketAction.Stock, {
            site: MarketSite.Rack,
            product: MarketProduct.Bottle,
            loadIndex: 2,
        });
        await advance(0.0001);
        for (const name of ["pops", "limes", "bottles"])
            expect(positions(`market-${name}`)).toHaveLength(1);
        const [leaving] = matrices("market-pops");
        const held = new Quaternion();
        expect(readHeldTurn(first, held)).toBe(true);
        expect(held.angleTo(new Quaternion())).toBeGreaterThan(0.1);
        const turn = new Quaternion();
        leaving.decompose(new Vector3(), turn, new Vector3());
        expect(turn.angleTo(held)).toBeLessThan(0.05);
        await advance(1);
        move(MarketAction.Discard, {
            site: MarketSite.Basket,
            product: MarketProduct.Pop,
        });
        await advance(stockSeconds - 0.0001);
        const [pop] = matrices("market-pops");
        expect(
            new Vector3()
                .setFromMatrixPosition(pop)
                .distanceTo(new Vector3(...compostAnchor)),
        ).toBeLessThan(0.02);
        expect(pop.getMaxScaleOnAxis()).toBeLessThan(0.6);
    } finally {
        trackGrip(first, null);
        await close();
    }
});

it("keeps pops still with motion reduced", async () => {
    const previous = useSettings.getState().reducedMotion;
    useSettings.setState({ reducedMotion: true });
    const { move, advance, positions, close } = await openMarket();
    try {
        move(MarketAction.Collect, {
            site: MarketSite.Freezer,
            product: MarketProduct.Pop,
        });
        move(MarketAction.Feed, { site: MarketSite.Freezer });
        for (const seconds of [0.1, landSeconds]) {
            await advance(seconds);
            for (const name of ["pops", "limes", "frost"])
                expect(positions(`market-${name}`)).toHaveLength(0);
        }
        expect(readSounds()).toHaveLength(2);
    } finally {
        await close();
        useSettings.setState({ reducedMotion: previous });
    }
});

it("lands the first ice pop in the cold case beside the lime display", async () => {
    const { move, advance, positions, close } = await openMarket();
    try {
        move(MarketAction.Stock, {
            site: MarketSite.PopCase,
            product: MarketProduct.Pop,
        });
        await advance(stockSeconds - 0.0001);
        const [pop] = positions("market-pops");
        expect(pop.x).toBeCloseTo(-21.795, 1);
        expect(pop.y).toBeCloseTo(1.71, 1);
        expect(pop.z).toBeCloseTo(-2.4, 1);
    } finally {
        await close();
    }
});

it.each([MarketSite.Picker, MarketSite.SecondRunner])(
    "celebrates hiring the %s as a helper",
    async (site) => {
        const { advance, move, close } = await openMarket();
        try {
            move(MarketAction.Build, {
                coins: site === MarketSite.Picker ? 210 : 480,
                site,
            });
            await advance(0.16);
            expect(readSounds()).toEqual(["assets/sounds/hire.mp3"]);
        } finally {
            await close();
        }
    },
);

for (const [name, batch, values, from, to] of [
    [
        "a lime off its branch",
        "market-limes",
        { action: MarketAction.Pick, site: MarketSite.Tree },
        1.32,
        heldGoods[MarketProduct.Lime].scale * hand,
    ],
    [
        "a bottle off the spout",
        "market-bottles",
        {
            action: MarketAction.Collect,
            site: MarketSite.Press,
            product: MarketProduct.Bottle,
        },
        1.14,
        heldGoods[MarketProduct.Bottle].scale * hand,
    ],
    [
        "a lime into the hopper",
        "market-limes",
        { action: MarketAction.Feed, site: MarketSite.Press },
        heldGoods[MarketProduct.Lime].scale * hand,
        0.9,
    ],
    [
        "a lime onto its display",
        "market-limes",
        { action: MarketAction.Stock, site: MarketSite.Shelf },
        heldGoods[MarketProduct.Lime].scale * hand,
        1,
    ],
    [
        "a lime into the compost",
        "market-limes",
        { action: MarketAction.Discard, site: MarketSite.Basket },
        heldGoods[MarketProduct.Lime].scale * hand,
        0.45,
    ],
] as const) {
    it(`matches the size of ${name} at both ends`, async () => {
        const { move, advance, matrices, close } = await openMarket();
        try {
            const { action, ...rest } = values;
            const lands =
                action === MarketAction.Pick || action === MarketAction.Collect
                    ? landSeconds
                    : stockSeconds;
            move(action, rest);
            await advance(0.0001);
            expect(matrices(batch)[0].getMaxScaleOnAxis()).toBeCloseTo(from, 1);
            await advance(lands - 0.0002);
            expect(matrices(batch)[0].getMaxScaleOnAxis()).toBeCloseTo(to, 1);
        } finally {
            await close();
        }
    });
}

const goods = [
    "market-limes",
    "market-oranges",
    "market-bottles",
    "market-pops",
] as const;

for (const [name, batch, values, from] of [
    [
        "an orange off the first crown",
        "market-oranges",
        {
            site: MarketSite.OrangeTree,
            product: MarketProduct.Orange,
            stockIndex: 3,
        },
        fruitAnchor(MarketSite.OrangeTree, 3),
    ],
    [
        "an orange off the last crown",
        "market-oranges",
        {
            site: MarketSite.ThirdOrangeTree,
            product: MarketProduct.Orange,
            stockIndex: 0,
        },
        fruitAnchor(MarketSite.ThirdOrangeTree, 0),
    ],
    [
        "an orange out of its trunk's tray",
        "market-oranges",
        {
            site: MarketSite.SecondOrangeTree,
            product: MarketProduct.Orange,
            stockIndex: 6,
            tray: true,
        },
        trayAnchor(MarketSite.SecondOrangeTree, 6),
    ],
    [
        "a lime out of its trunk's tray",
        "market-limes",
        { site: MarketSite.SecondTree, stockIndex: 1, tray: true },
        trayAnchor(MarketSite.SecondTree, 1),
    ],
] as const) {
    it(`flies ${name} into its own place in the crate`, async () => {
        const { move, advance, positions, matrices, close, first } =
            await openMarket();
        try {
            const [x, , z] = from;
            trackGrip(first, new Matrix4().makeTranslation(x, 0.8, z - 2));
            move(MarketAction.Pick, { ...values, loadIndex: 1 });
            await advance(0.0001);
            for (const other of goods)
                expect(positions(other)).toHaveLength(other === batch ? 1 : 0);
            expect(
                positions(batch)[0].distanceTo(new Vector3(...from)),
            ).toBeLessThan(0.02);
            await advance(landSeconds - 0.0002);
            const held = new Vector3();
            const product =
                "product" in values ? values.product : MarketProduct.Lime;
            expect(readHeldSlot(first, { index: 1, product, out: held })).toBe(
                true,
            );
            const [landed] = matrices(batch);
            expect(
                new Vector3().setFromMatrixPosition(landed).distanceTo(held),
            ).toBeLessThan(0.02);
            expect(landed.getMaxScaleOnAxis()).toBeCloseTo(
                heldGoods[product].scale * hand,
                2,
            );
        } finally {
            trackGrip(first, null);
            await close();
        }
    });
}

it("sends an orange from the crate to its own bin place and shrinks one into the compost", async () => {
    const { move, advance, positions, matrices, close } = await openMarket();
    try {
        const orange = { product: MarketProduct.Orange, loadIndex: 2 };
        move(MarketAction.Stock, {
            ...orange,
            site: MarketSite.OrangeBin,
            stockIndex: 3,
        });
        await advance(stockSeconds - 0.0001);
        const [stocked] = positions("market-oranges");
        const slot = displaySlot({
            product: MarketProduct.Orange,
            index: 3,
            capacity: 4,
        });
        expect(stocked.distanceTo(new Vector3(...slot))).toBeLessThan(0.02);
        expect(positions("market-limes")).toHaveLength(0);
        await advance(1);
        move(MarketAction.Discard, { ...orange, site: MarketSite.Basket });
        await advance(stockSeconds - 0.0001);
        const [discarded] = matrices("market-oranges");
        expect(
            new Vector3()
                .setFromMatrixPosition(discarded)
                .distanceTo(new Vector3(...compostAnchor)),
        ).toBeLessThan(0.02);
        expect(discarded.getMaxScaleOnAxis()).toBeLessThan(0.5);
    } finally {
        await close();
    }
});

it("leaves the picker's and the runners' oranges to their own views", async () => {
    const { move, advance, positions, close } = await openMarket();
    try {
        const orange = {
            product: MarketProduct.Orange,
            site: MarketSite.OrangeTree,
            character: null,
        };
        move(MarketAction.Pick, { ...orange, helper: 3 });
        move(MarketAction.Pick, { ...orange, helper: 2, tray: true });
        move(MarketAction.Stock, {
            ...orange,
            helper: 1,
            site: MarketSite.OrangeBin,
        });
        await advance(0.1);
        expect(positions("market-oranges")).toHaveLength(0);
        expect(readSounds()).toEqual([]);
    } finally {
        await close();
    }
});

it("keeps oranges still with motion reduced", async () => {
    const previous = useSettings.getState().reducedMotion;
    useSettings.setState({ reducedMotion: true });
    const { move, advance, positions, close } = await openMarket();
    try {
        const orange = { product: MarketProduct.Orange };
        const site = MarketSite.OrangeTree;
        move(MarketAction.Pick, { ...orange, site });
        move(MarketAction.Pick, { ...orange, site, tray: true, loadIndex: 1 });
        move(MarketAction.Stock, { ...orange, site: MarketSite.OrangeBin });
        await advance(0.1);
        expect(positions("market-oranges")).toHaveLength(0);
    } finally {
        await close();
        useSettings.setState({ reducedMotion: previous });
    }
});

it("plays a friend's fruit under the player's own", async () => {
    const { advance, move, close, second } = await openMarket();
    try {
        const pick = { site: MarketSite.Tree };
        move(MarketAction.Pick, pick);
        await advance(0.02);
        move(MarketAction.Pick, { ...pick, character: second });
        await advance(0.02);
        const [own, friend] = sound.mock.calls.map(([, options]) => options);
        expect(Number(friend.volume)).toBeLessThan(Number(own.volume) / 2);
        expect(friend.concurrency).not.toBe(own.concurrency);
    } finally {
        await close();
    }
});

it.each([
    { place: "beside the press", x: -8.7, pours: 1 },
    { place: "at the first tree", x: -21, pours: 0 },
])("pours $pours time heard $place", async ({ x, pours }) => {
    const { advance, close, world, writer, market, first } = await openMarket();
    try {
        setTrait(
            writer,
            first,
            TransformTrait,
            createTransform({ position: [x, 0.8, 4.5] }),
        );
        setUnixSeconds(world, 100);
        await advance(0.01);
        await act(async () => {
            setTrait(writer, market, MarketTrait, { bottleAtSeconds: 103 });
        });
        await advance(0.01);
        setUnixSeconds(world, 100.9);
        await advance(0.01);
        expect(
            readSounds().filter((url) => url.endsWith("press.mp3")),
        ).toHaveLength(pours);
    } finally {
        await close();
    }
});
