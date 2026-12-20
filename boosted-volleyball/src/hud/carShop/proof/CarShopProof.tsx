import { Text } from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import { GaragePage } from "../../garage/GaragePage";
import { MenuFrame } from "../../kit/menu";
import { ShopPage } from "../../shop/ShopPage";
import { CarShopSourceContext } from "../source";
import { closeProof, useCarShopProof } from "./proofDevtools";
import { createProofSource, ProofScreen, type ProofState } from "./proofStates";

//  The proof route's page: the state a playtest action opened, drawn over
//  the game from its fixture. The devtools module mounts it, so a player
//  never downloads it.

/** The proof page's root, which every step reads inside. */
const proofRoot = "ss-carshop-proof";

/** Waits for the next frame, so a press lands after the page drew the
 *  last one. */
function waitFrame() {
    return new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
    );
}

/** The proof page's root, or a throw where it closed. */
function requireRoot(): Element {
    const root = document.querySelector(`.${proofRoot}`);
    if (!root)
        throw new Error("The shop proof's page closed before its steps ran.");
    return root;
}

/** The page's button labelled `label`, or a throw that names it. */
function requireButton(label: string): HTMLElement {
    const button = Array.from(
        requireRoot().querySelectorAll<HTMLElement>("button"),
    ).find((each) => each.getAttribute("aria-label") === label);
    if (!button)
        throw new Error(
            `The shop proof found no button labelled ${JSON.stringify(label)}: correct the state's labels in proofStates.ts.`,
        );
    return button;
}

/** Presses what the state names once its page shows: its buttons, then its
 *  card's focus, then the detail's action, checking that each landed.
 *  Stops where `isLive` says the page was replaced or closed. */
async function runProofSteps(proof: ProofState, isLive: () => boolean) {
    await waitFrame();
    await waitFrame();
    if (!isLive()) return;
    for (const label of proof.clickLabels ?? []) {
        requireButton(label).click();
        await waitFrame();
        if (!isLive()) return;
    }
    //  The page opens over the game, whose own control may still hold the
    //  focus, so the proof hands it to the named card or the chosen one.
    const card =
        proof.focusLabel === undefined
            ? requireRoot().querySelector<HTMLElement>(".ss-card.is-chosen")
            : requireButton(proof.focusLabel);
    card?.focus({ preventScroll: true });
    if (proof.focusLabel !== undefined) {
        const chosen = await waitForRead(
            () =>
                requireRoot()
                    .querySelector(".ss-card.is-chosen")
                    ?.getAttribute("aria-label") ?? null,
            proof.focusLabel,
            isLive,
        );
        if (chosen === stopped) return;
        if (chosen !== proof.focusLabel)
            throw new Error(
                `The shop proof focused ${JSON.stringify(proof.focusLabel)}, but the page chose ${JSON.stringify(chosen)}.`,
            );
    } else {
        await waitFrame();
        if (!isLive()) return;
    }
    if (proof.act === undefined) return;
    const action =
        requireRoot().querySelector<HTMLButtonElement>(".ss-detail-button");
    if (!action || action.disabled)
        throw new Error(
            "The shop proof found the detail's action closed, so its press would not land.",
        );
    action.click();
    //  The state is reached once the answer's line shows.
    const shown = await waitForRead(
        () =>
            requireRoot().querySelector(".ss-detail-line")?.textContent ?? null,
        proof.act.line,
        isLive,
    );
    if (shown === stopped || shown === proof.act.line) return;
    throw new Error(
        `The shop proof pressed the action for ${JSON.stringify(proof.act.line)}, but the page shows ${JSON.stringify(shown)}.`,
    );
}

/** Frames the page has to show what a step asked for: a loaded machine
 *  can take several to commit a focus or an answer. */
const settleFrames = 30;

/** What `waitForRead` answers where the page closed while it waited. */
const stopped = Symbol("stopped");

/** Reads `read` each frame until it gives `expected`, for at most
 *  `settleFrames`, and answers the last reading, or `stopped`. */
async function waitForRead(
    read: () => string | null,
    expected: string,
    isLive: () => boolean,
): Promise<string | null | typeof stopped> {
    let reading: string | null = null;
    for (let frame = 0; frame < settleFrames; frame++) {
        await waitFrame();
        if (!isLive()) return stopped;
        reading = read();
        if (reading === expected) return reading;
    }
    return reading;
}

/** The state a proof page draws. */
interface ProofPageProps {
    proof: ProofState;
}

function ProofPage({ proof }: ProofPageProps) {
    const source = useMemo(() => createProofSource(proof), [proof]);
    useEffect(() => {
        let isLive = true;
        const report = useCarShopProof.getState().report;
        runProofSteps(proof, () => isLive).then(
            () => {
                if (isLive) report?.(null);
            },
            (error: unknown) => {
                if (isLive)
                    report?.(
                        error instanceof Error
                            ? error
                            : new Error(String(error)),
                    );
            },
        );
        return () => {
            isLive = false;
        };
    }, [proof]);
    return (
        <CarShopSourceContext value={source}>
            <Text as="div" className={proofRoot}>
                {proof.screen === ProofScreen.Shop ? (
                    <MenuFrame>
                        <ShopPage
                            initialKey={proof.initialKey ?? "nightTide"}
                            onBack={closeProof}
                        />
                    </MenuFrame>
                ) : (
                    <MenuFrame>
                        <GaragePage onBack={closeProof} />
                    </MenuFrame>
                )}
            </Text>
        </CarShopSourceContext>
    );
}

/** The proof's page, while a proof action holds one open. */
export function CarShopProof() {
    const shown = useCarShopProof((state) => state.shown);
    const opening = useCarShopProof((state) => state.opening);
    return shown ? <ProofPage key={opening} proof={shown} /> : null;
}
