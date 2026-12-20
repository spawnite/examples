// @vitest-environment jsdom
import { act, render, renderHook } from "@testing-library/react";
import { expect, onTestFinished } from "vitest";
import {
    trackMovementKeys,
    useInputHeld,
    WorldProvider,
} from "@spawnite/engine";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import type { PropsWithChildren } from "react";
import { SleepPhase, SleepTrait } from "../../src/kits/diorama-village/sleep";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { walkKey } from "../../src/farm/farmer";
import { walking } from "../../src/farm/walk.plugin";
import { WalkLatch } from "../../src/farm/WalkLatch";
import { it, openFarm } from "./farmyard";

//  The farm's toggled walk ends as the farmer falls asleep and as the
//  farmer travels to another map, so he wakes and arrives running.

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

function tapWalk() {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: walkKey }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code: walkKey }));
    });
}

it(
    "lets the walk go as the farmer falls asleep and travels, and starts none while the farmer sleeps",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openFarm(scene);
        const { world } = farm;
        const stopKeys = trackMovementKeys(window, world, () => undefined);
        onTestFinished(() => {
            stopKeys();
            window.dispatchEvent(new Event("blur"));
        });
        const wrapper = ({ children }: PropsWithChildren) => (
            <WorldProvider world={world}>{children}</WorldProvider>
        );
        const view = render(<WalkLatch />, { wrapper });
        onTestFinished(view.unmount);
        const held = renderHook(() => useInputHeld(walking.inputs.walk), {
            wrapper,
        });

        tapWalk();
        const walked = held.result.current;
        act(() =>
            setTrait(requireAuthority(world), world, SleepTrait, {
                phase: SleepPhase.FallingAsleep,
            }),
        );
        const asleep = held.result.current;
        tapWalk();
        const pressedAsleep = held.result.current;
        act(() =>
            setTrait(requireAuthority(world), world, SleepTrait, {
                phase: SleepPhase.Awake,
            }),
        );
        tapWalk();
        const walkedAgain = held.result.current;
        act(() =>
            setTrait(requireAuthority(world), world, FarmMapTrait, {
                map: FarmMap.Village,
            }),
        );

        expect(walked).toBe(true);
        expect(asleep).toBe(false);
        expect(pressedAsleep).toBe(false);
        expect(walkedAgain).toBe(true);
        expect(held.result.current).toBe(false);
    },
);
