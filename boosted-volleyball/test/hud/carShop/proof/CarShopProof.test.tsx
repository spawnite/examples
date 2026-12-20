// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CarShopProof } from "../../../../src/hud/carShop/proof/CarShopProof";
import {
    closeProof,
    openProof,
    useCarShopProof,
} from "../../../../src/hud/carShop/proof/proofDevtools";
import {
    proofStates,
    type ProofState,
} from "../../../../src/hud/carShop/proof/proofStates";
import { notInDeck, shopWords } from "../../../../src/hud/carShop/words";

//  The proof route's page as a playtest action meets it: an opening
//  answers only once its state shows, and fails where the page closed
//  first or the press's answer never showed.

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useFreeCursor: () => undefined,
    usePreferredInput: () => "keyboard-and-mouse",
    //  The live source's reads, which the fixture replaces: no world here.
    useWorld: () => ({}),
    usePlayer: () => undefined,
    useQueryFirst: () => undefined,
    useTrait: () => undefined,
    useProducts: () => ({}),
    useSubscription: () => ({}),
    takeCancel: () => () => undefined,
}));
vi.mock("../../../../src/hud/carPreview/Showroom", () => ({
    Showroom: () => <div data-testid="showroom" />,
}));

//  The proof's own frames drive the page, as they do over the game, so
//  its openings run outside React's test scope.
beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
});

afterEach(() => {
    closeProof();
    useCarShopProof.setState({ shown: null, opening: 0, report: null });
    cleanup();
    vi.unstubAllGlobals();
});

/** The proof state named `name`. */
function requireState(name: string): ProofState {
    const proof = proofStates.find((each) => each.name === name);
    if (!proof) throw new Error(`No proof state named ${name}.`);
    return proof;
}

describe("CarShopProof", () => {
    it("answers a pressed state once its answer shows", async () => {
        render(<CarShopProof />);
        await openProof(requireState("Payment refused"));
        expect(screen.getByText(shopWords.paymentRefused)).toBeTruthy();
        await openProof(requireState("Payment unconfirmed"));
        expect(screen.getByText(notInDeck.paymentUnconfirmed)).toBeTruthy();
    });

    it("fails a state whose press's answer never showed", async () => {
        render(<CarShopProof />);
        const refused = requireState("Payment refused");
        const opened = openProof({
            ...refused,
            act: { line: shopWords.paymentPending },
        });
        await expect(opened).rejects.toThrow(/Waiting for the payment/);
    });

    it("stops an opening's steps once it timed out", async () => {
        //  Frames suspended, as in a hidden tab: the opening times out,
        //  and no press lands when they resume.
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal(
            "requestAnimationFrame",
            (callback: FrameRequestCallback) => frames.push(callback),
        );
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const buy = vi.fn(() => new Promise<never>(() => undefined));
        const pending = requireState("Payment pending");
        render(<CarShopProof />);
        const opened = openProof({ ...pending, presses: { buy } });
        const flush = () => new Promise((resolve) => setImmediate(resolve));
        await flush();
        vi.advanceTimersByTime(20_000);
        await expect(opened).rejects.toThrow(/did not open/);
        vi.useRealTimers();
        for (let round = 0; round < 6; round++) {
            for (const frame of frames.splice(0)) frame(0);
            await flush();
        }
        expect(buy).not.toHaveBeenCalled();
    });

    it("fails an opening the proof closed before it reached its state", async () => {
        render(<CarShopProof />);
        const opened = openProof(requireState("Payment pending"));
        closeProof();
        await expect(opened).rejects.toThrow(/closed/);
    });
});
