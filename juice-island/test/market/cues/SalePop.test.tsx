// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import {
    createGameWorld,
    defineGame,
    useMenu,
    useSettings,
    WorldProvider,
} from "@spawnite/engine";
import { hearStreamedEvent } from "@spawnite/engine/testing";
import { OrthographicCamera } from "three";
import { afterEach, expect, it, vi } from "vitest";
import {
    MarketProduct,
    MarketAction,
    MarketMovedEvent,
    MarketSite,
    type MarketMove,
} from "../../../src/market/market";
import { drawOrange } from "../../../src/market/stand/pictures";
import { SalePop } from "../../../src/market/cues/SalePop";
import { saleSeconds } from "../../../src/market/stand/transfers";

vi.mock("../../../src/market/stand/pictures", async (original) => ({
    ...(await original<typeof import("../../../src/market/stand/pictures")>()),
    drawOrange: vi.fn(),
    drawLime: vi.fn(),
}));

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

const size = { width: 390, height: 844, left: 0, top: 0 };
const camera = new OrthographicCamera(-5.4, 5.4, 11.7, -11.7, 0.1, 100);
const view = { camera, size };
let frame: (state: typeof view, delta: number) => void;
vi.mock("@react-three/fiber", async (original) => ({
    ...(await original<typeof import("@react-three/fiber")>()),
    useFrame: (callback: typeof frame) => {
        frame = callback;
    },
}));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useSettings.setState({ reducedMotion: false });
    useMenu.setState({ open: false });
});

function lookFrom(x: number) {
    camera.position.set(x, 15, 16);
    camera.lookAt(x, 0.8, 0);
    camera.updateMatrixWorld();
}

function checkout() {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const world = createGameWorld(
        defineGame({ name: "market", start: "market" }),
    );
    render(
        <WorldProvider world={world}>
            <SalePop />
        </WorldProvider>,
    );
    const send = (sale: Partial<MarketMove>) =>
        act(() =>
            hearStreamedEvent(world, MarketMovedEvent, {
                action: MarketAction.Sell,
                character: null,
                site: MarketSite.Till,
                count: 2,
                coins: 6,
                product: MarketProduct.Lime,
                loadIndex: 0,
                stockIndex: 0,
                ...sale,
            }),
        );
    const advance = (delta: number) => act(() => frame(view, delta));
    return { send, advance, world };
}

it("leaves the visible register and the customer's handover unobstructed", () => {
    lookFrom(-12);
    const { send, advance, world } = checkout();
    try {
        send({ coins: 6 });
        advance(saleSeconds + 0.06);
        expect(screen.queryByRole("status")).toBeNull();
        lookFrom(-18);
        advance(0.3);
        expect(screen.queryByRole("status")).toBeNull();
    } finally {
        world.destroy();
    }
});

it("shows the actual offscreen product and proceeds only on sale impact", () => {
    lookFrom(-18);
    const { send, advance, world } = checkout();
    try {
        send({ coins: 11, product: MarketProduct.Bottle });
        send({ action: MarketAction.Sweep, coins: 26 });
        advance(saleSeconds - 0.04);
        expect(screen.queryByRole("status")).toBeNull();
        advance(0.06);
        const pop = screen.getByRole("status", {
            name: "Sold 2 bottles for 11 coins",
        });
        expect(pop.textContent).toContain("+11");
        advance(1.05);
        expect(screen.getByRole("status")).toBe(pop);
        advance(0.5);
        expect(screen.queryByRole("status")).toBeNull();
    } finally {
        world.destroy();
    }
});

it("stacks more gold on larger payouts without covering the till tab", () => {
    lookFrom(-18);
    const { send, advance, world } = checkout();
    try {
        const wallet = document.createElement("button");
        wallet.className = "market-wallet";
        document.body.append(wallet);
        vi.spyOn(wallet, "getBoundingClientRect").mockReturnValue(
            new DOMRect(194, 60, 174, 74),
        );
        send({ coins: 6 });
        advance(saleSeconds + 0.01);
        const small = screen.getByRole("status");
        const first = small.querySelectorAll("svg").length;
        expect(first).toBeGreaterThan(0);
        expect(parseFloat(small.style.top)).toBeGreaterThan(184);
        expect(parseFloat(small.style.left)).toBe(281);
        advance(2);
        send({ coins: 12, product: MarketProduct.Bottle });
        advance(saleSeconds + 0.01);
        const second = screen
            .getByRole("status")
            .querySelectorAll("svg").length;
        expect(second).toBeGreaterThan(first);
        advance(2);
        send({ coins: 24, count: 4, product: MarketProduct.Bottle });
        advance(saleSeconds + 0.01);
        expect(
            screen.getByRole("status").querySelectorAll("svg").length,
        ).toBeGreaterThan(second);
    } finally {
        document.querySelector(".market-wallet")?.remove();
        world.destroy();
    }
});

it("gives consecutive offscreen checkouts separate reveals", () => {
    lookFrom(-18);
    const { send, advance, world } = checkout();
    try {
        send({ coins: 6 });
        advance(saleSeconds + 0.01);
        const first = screen.getByRole("status");
        advance(1.15);
        send({ coins: 12, product: MarketProduct.Bottle });
        advance(saleSeconds + 0.01);
        const next = screen.getByRole("status", {
            name: "Sold 2 bottles for 12 coins",
        });
        expect(next).not.toBe(first);
    } finally {
        world.destroy();
    }
});

it("holds an offscreen cashier sale beneath the wallet while the camera returns", () => {
    lookFrom(-18);
    useSettings.setState({ reducedMotion: true });
    const { send, advance, world } = checkout();
    try {
        send({ count: 1, coins: 4 });
        advance(saleSeconds + 0.03);
        const pop = screen.getByRole("status", {
            name: "Sold 1 lime for 4 coins",
        });
        expect(pop.textContent).toContain("+4");
        expect(parseFloat(pop.style.left)).toBeCloseTo(287, 0);
        const y = parseFloat(pop.style.top);
        expect(y).toBeGreaterThan(140);
        expect(y).toBeLessThan(160);
        const placed = pop.style.cssText;
        lookFrom(-11);
        advance(0.54);
        expect(pop.style.cssText).toBe(placed);
        act(() => useMenu.setState({ open: true }));
        expect(screen.queryByRole("status")).toBeNull();
        send({ coins: 18, product: MarketProduct.Bottle });
        advance(0.3);
        act(() => useMenu.setState({ open: false }));
        advance(0.4);
        expect(screen.queryByRole("status")).toBeNull();
    } finally {
        world.destroy();
    }
});

it("identifies ice pops when the register is off screen", () => {
    lookFrom(-22);
    const { send, advance, world } = checkout();
    try {
        send({ coins: 18, product: MarketProduct.Pop });
        advance(saleSeconds + 0.06);
        expect(
            screen.queryByRole("status", {
                name: "Sold 2 ice pops for 18 coins",
            }),
        ).toBeTruthy();
    } finally {
        world.destroy();
    }
});

it("draws an orange on a sale across the island", () => {
    lookFrom(5);
    const { send, advance, world } = checkout();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        new Proxy<CanvasRenderingContext2D>(Object.create(null), {
            get: () => () => undefined,
        }),
    );
    try {
        send({ coins: 12, product: MarketProduct.Orange });
        advance(saleSeconds + 0.06);
        expect(
            screen.queryByRole("status", {
                name: "Sold 2 oranges for 12 coins",
            }),
        ).toBeTruthy();
        expect(drawOrange).toHaveBeenCalledOnce();
    } finally {
        world.destroy();
    }
});
