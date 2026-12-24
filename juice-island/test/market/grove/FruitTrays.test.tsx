// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { createGameWorld, defineGame, WorldProvider } from "@spawnite/engine";
import { hearStreamedEvent } from "@spawnite/engine/testing";
import { InstancedMesh, Matrix4, Vector3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fruitAnchor, trayAnchor } from "../../../src/market/grove/anchors";
import { FruitTrays } from "../../../src/market/grove/FruitTrays";
import {
    MarketAction,
    MarketMovedEvent,
    MarketProduct,
    MarketSite,
    MarketTrait,
    type Market,
    type MarketMove,
} from "../../../src/market/market";

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => vi.unstubAllGlobals());

const hired: Market = {
    ...MarketTrait.schema,
    started: true,
    built: 15,
    orangeTrees: 2,
};

async function openGrove(stock: Partial<Market>) {
    const world = createGameWorld(
        defineGame({ name: "market", start: "market" }),
    );
    const show = (values: Partial<Market>) => (
        <WorldProvider world={world}>
            <FruitTrays market={{ ...hired, ...values }} />
        </WorldProvider>
    );
    const view = await create(show(stock));
    await view.advanceFrames(1, 1 / 60);
    return {
        view,
        update: (values: Partial<Market>) => view.update(show(values)),
        move: (action: MarketAction, values: Partial<MarketMove>) =>
            act(async () =>
                hearStreamedEvent(world, MarketMovedEvent, {
                    action,
                    character: null,
                    site: MarketSite.Till,
                    count: 1,
                    coins: 0,
                    product: MarketProduct.Lime,
                    loadIndex: 0,
                    stockIndex: 0,
                    helper: 0,
                    tray: false,
                    ...values,
                }),
            ),
        places(name: string) {
            const mesh = view.scene.instance.getObjectByName(name);
            if (!(mesh instanceof InstancedMesh)) throw Error(name);
            return Array.from({ length: mesh.count }, (_, index) => {
                const matrix = new Matrix4();
                mesh.getMatrixAt(index, matrix);
                return new Vector3().setFromMatrixPosition(matrix);
            });
        },
    };
}

const distance = (from: Vector3, to: readonly number[]) =>
    from.distanceTo(new Vector3().fromArray(to));

it("stands a tray at each owned trunk once the picker is hired", async () => {
    const { view, places, update } = await openGrove({
        firstTray: 2,
        firstOrangeTray: 3,
        thirdOrangeTray: 4,
    });
    // Two lime trees and two orange trees. The third plot is unpaid.
    expect(places("fruit trays")).toHaveLength(4);
    expect(places("tray limes")).toHaveLength(2);
    expect(places("tray oranges")).toHaveLength(3);
    await update({ built: 14, firstTray: 2 });
    await view.advanceFrames(1, 1 / 60);
    expect(places("fruit trays")).toHaveLength(0);
    expect(places("tray limes")).toHaveLength(0);
    await view.unmount();
});

it("carries the picker's fruit from the crown to the tray, and lets a taker have it", async () => {
    const { view, places, update, move } = await openGrove({});
    const site = MarketSite.SecondOrangeTree;
    await update({ secondOrangeTray: 1 });
    await move(MarketAction.Pick, {
        site,
        product: MarketProduct.Orange,
        helper: 3,
        stockIndex: 2,
        loadIndex: 0,
    });
    await view.advanceFrames(1, 1 / 60);
    const [start] = places("tray oranges");
    expect(distance(start, fruitAnchor(site, 2))).toBeLessThan(0.1);
    await view.advanceFrames(60, 1 / 60);
    const [landed] = places("tray oranges");
    expect(distance(landed, trayAnchor(site, 0))).toBeLessThan(0.02);

    await update({ secondOrangeTray: 0 });
    await move(MarketAction.Pick, {
        site,
        product: MarketProduct.Orange,
        tray: true,
        stockIndex: 0,
    });
    await view.advanceFrames(1, 1 / 60);
    expect(places("tray oranges")).toHaveLength(0);
    await view.unmount();
});

it("sends nothing to the tray when a runner or a player picks the crown", async () => {
    const { view, places, move } = await openGrove({});
    for (const helper of [0, 1, 2])
        await move(MarketAction.Pick, {
            site: MarketSite.Tree,
            helper,
            stockIndex: 1,
        });
    await view.advanceFrames(2, 1 / 60);
    expect(places("tray limes")).toHaveLength(0);
    expect(places("loose leaves")).toHaveLength(0);
    await view.unmount();
});

it("raises every tray one after another when the picker is hired", async () => {
    const { view, places, move, update } = await openGrove({ built: 14 });
    await update({});
    await move(MarketAction.Build, { site: MarketSite.Picker });
    await view.advanceFrames(1, 1 / 60);
    expect(places("fruit trays")).toHaveLength(0);
    await view.advanceFrames(13, 1 / 60);
    const partway = places("fruit trays").length;
    expect(partway).toBeGreaterThan(0);
    expect(partway).toBeLessThan(4);
    await view.advanceFrames(40, 1 / 60);
    expect(places("fruit trays")).toHaveLength(4);
    await view.unmount();
});
