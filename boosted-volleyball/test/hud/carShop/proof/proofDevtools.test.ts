// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsActionContext } from "@spawnite/engine";
import {
    carShopProofDevtools,
    closeProofAction,
    readProofGroup,
    useCarShopProof,
} from "../../../../src/hud/carShop/proof/proofDevtools";
import {
    ProofScreen,
    proofStates,
} from "../../../../src/hud/carShop/proof/proofStates";

//  The proof route's playtest actions: one for each named state, which
//  opens that state's page over the game, and one that closes it.

//  The proof's actions read nothing from the context.
const context = {} as DevtoolsActionContext;

afterEach(() => {
    vi.useRealTimers();
    useCarShopProof.setState({ shown: null, opening: 0, report: null });
});

/** The page's report once it reached its state, or why it did not. */
function report(error: Error | null) {
    useCarShopProof.getState().report?.(error);
}

describe("the proof route's actions", () => {
    const actions = carShopProofDevtools.playtestActions;

    it("names one action for each state under its screen's group, and a close", () => {
        expect(actions).toHaveLength(proofStates.length + 1);
        const fullNames = actions.map((action) =>
            action.group === undefined
                ? action.name
                : `${action.group}: ${action.name}`,
        );
        expect(new Set(fullNames.map((name) => name.toLowerCase())).size).toBe(
            fullNames.length,
        );
        expect(fullNames).toContain("Shop proof: Car to buy");
        expect(fullNames).toContain("Garage proof: During a search");
        expect(fullNames).toContain(closeProofAction);
    });

    it("opens the state's page, again from the start on a second run", async () => {
        const proof = proofStates.find(
            (each) => each.screen === ProofScreen.Garage,
        );
        const action = actions.find(
            (each) =>
                each.name === proof?.name &&
                each.group === readProofGroup(ProofScreen.Garage),
        );
        const opened = action?.run(context);
        expect(useCarShopProof.getState().shown).toBe(proof);
        report(null);
        expect(await opened).toBe(`Garage proof: ${proof?.name} is open.`);
        const first = useCarShopProof.getState().opening;
        const again = action?.run(context);
        report(null);
        await again;
        expect(useCarShopProof.getState().opening).toBe(first + 1);
    });

    it("fails where the page did not reach its state, or never opened", async () => {
        const action = actions[0];
        const failed = action?.run(context);
        report(new Error("no card labelled Teal"));
        await expect(failed).rejects.toThrow("no card labelled Teal");
        vi.useFakeTimers();
        const silent = action?.run(context);
        vi.advanceTimersByTime(20_000);
        await expect(silent).rejects.toThrow(/did not open/);
    });

    it("closes the page", async () => {
        useCarShopProof.setState({ shown: proofStates[0] ?? null });
        const close = actions.find((each) => each.name === closeProofAction);
        await close?.run(context);
        expect(useCarShopProof.getState().shown).toBeNull();
    });
});
