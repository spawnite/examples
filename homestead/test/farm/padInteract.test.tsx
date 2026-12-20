// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, onTestFinished } from "vitest";
import {
    engineActions,
    takeInput,
    trackMovementKeys,
    useAction,
    WorldProvider,
} from "@spawnite/engine";
import type { Scene } from "@spawnite/engine/testing";
import { it, openFarm } from "./farmyard";
import { connectPad, padButton, pressPad } from "./pad";

//  The farm's press on a pad, through the page's own reader.

/** Counts the page's presses of the engine's interact, as every press
 *  point's page half hears them, beside the farm's world. */
async function openFarmWithPad(scene: Scene) {
    const yard = await openFarm(scene);
    onTestFinished(trackMovementKeys(window, yard.farm.world));
    const presses = { count: 0 };
    function Presses() {
        useAction(engineActions.interact, {
            onPress: () => {
                presses.count += 1;
            },
        });
        return null;
    }
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <Presses />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    const pad = await connectPad();
    return { pad, presses };
}

//  The farm's press, as Stardew Valley's console action button, sits on
//  the pad's A, since X is the sword's swing. A plot, a door, a person and
//  the glade's thought hear the same action.
it(
    "presses on the pad's A, and not on X, the swing's",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { pad, presses } = await openFarmWithPad(scene);

        await pressPad(pad, padButton.X);
        const onX = presses.count;
        await pressPad(pad, padButton.A);

        expect({ onX, onA: presses.count - onX }).toEqual({ onX: 0, onA: 1 });
    },
);

//  A panel that takes the input, as the book and the welcome card do,
//  takes the pad's A for its own focus, so no press point behind it hears
//  the press.
it(
    "presses nothing on A while a panel takes the input",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { pad, presses } = await openFarmWithPad(scene);
        const release = takeInput();
        onTestFinished(release);

        await pressPad(pad, padButton.A);

        expect(presses.count).toBe(0);
    },
);
