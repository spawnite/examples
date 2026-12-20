import type { PlaytestAction } from "@spawnite/devtools";
import { create } from "zustand";
import type { DevtoolsSeam } from "../../../devtools/seam";
import { ProofScreen, proofStates, type ProofState } from "./proofStates";

//  The proof route: one playtest action for each named state, which opens
//  that state's page over the game from fixtures, so `spawnite play action`
//  and a screenshot script reach every state the shop and the garage draw
//  without a registered product. An action answers once the page reached
//  its state, or fails with why it did not.

/** The state the proof shows, or null where it is closed. */
export interface CarShopProofState {
    shown: ProofState | null;
    /** Counts each opening, so a second run of one action opens its page
     *  again from the start. */
    opening: number;
    /** The open page's report: null once it reached its state, or why it
     *  did not. */
    report: ((error: Error | null) => void) | null;
}

export const useCarShopProof = create<CarShopProofState>(() => ({
    shown: null,
    opening: 0,
    report: null,
}));

/** Milliseconds a proof's page has to reach its state. */
const proofOpenMs = 15_000;

/** Opens `proof`'s page from the start, and settles once the page reached
 *  its state, or with why it did not. */
export function openProof(proof: ProofState): Promise<void> {
    useCarShopProof
        .getState()
        .report?.(new Error("Another shop proof opened in its place."));
    const opening = useCarShopProof.getState().opening + 1;
    return new Promise<void>((resolve, reject) => {
        //  A timed-out opening closes its own page, so its steps stop, and
        //  leaves a later opening as it stands.
        const timer = setTimeout(() => {
            if (useCarShopProof.getState().opening === opening)
                useCarShopProof.setState({ shown: null, report: null });
            reject(
                new Error(
                    "The shop proof's page did not open: the devtools mount it, so open them first.",
                ),
            );
        }, proofOpenMs);
        useCarShopProof.setState({
            shown: proof,
            opening,
            report: (error) => {
                clearTimeout(timer);
                useCarShopProof.setState({ report: null });
                if (error) reject(error);
                else resolve();
            },
        });
    });
}

/** Closes the proof's page, failing an opening that has not reached its
 *  state. */
export function closeProof() {
    useCarShopProof
        .getState()
        .report?.(
            new Error(
                "The shop proof closed before its page reached its state.",
            ),
        );
    useCarShopProof.setState({ shown: null });
}

/** The group a screen's states take in the Play tools and the cli. */
export function readProofGroup(screen: ProofScreen): string {
    return screen === ProofScreen.Shop ? "Shop proof" : "Garage proof";
}

/** The action that closes the proof's page. */
export const closeProofAction = "Close shop proof";

const proofActions: PlaytestAction[] = [
    ...proofStates.map((proof): PlaytestAction => ({
        name: proof.name,
        group: readProofGroup(proof.screen),
        run: async () => {
            await openProof(proof);
            return `${readProofGroup(proof.screen)}: ${proof.name} is open.`;
        },
    })),
    {
        name: closeProofAction,
        run: () => {
            closeProof();
            return "The shop proof is closed.";
        },
    },
];

/** The devtools the shop's proof route adds. */
export const carShopProofDevtools: DevtoolsSeam = {
    panels: [],
    playtestActions: proofActions,
};
