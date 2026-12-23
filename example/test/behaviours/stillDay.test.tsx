// @vitest-environment node
import { act, useState } from "react";
import { describe, expect } from "vitest";
import { Landscape } from "@spawnite/engine";
import { findTimeOfDay, stepSeconds } from "@spawnite/engine/core";
import { setWorldRole, test, WorldRole } from "@spawnite/engine/testing";
import { StillDay } from "../../src/behaviours/StillDay";
import { game } from "../../src/game";
import { Lobby } from "../../src/scenes/Lobby";
import { Platforms } from "../../src/scenes/Platforms";
import { Run } from "../../src/scenes/Run";

const it = test.extend("plugins", () => game.plugins);

//  Where the game's day should run, change the expectations below to
//  check that the hour moves, alone and in a room. Delete the file only
//  with the StillDay component.

//  600 steps: the engine's own day would move the hour by 0.2.
const awaySeconds = 10;
//  Past vitest's 5 s, which a loaded machine's steps run over.
const timeoutMs = 30_000;

describe.for([
    { name: "the lobby", Scene: Lobby },
    { name: "the run", Scene: Run },
    { name: "the platforms", Scene: Platforms },
])("$name", ({ Scene }) => {
    it(
        "stands at the hour it opens on in a game played alone",
        async ({ scene }) => {
            const mounted = await scene(Scene);
            const openingHour = findTimeOfDay(mounted.world);
            stepSeconds(mounted, awaySeconds);
            expect(openingHour).toBeDefined();
            expect(findTimeOfDay(mounted.world)).toBe(openingHour);
        },
        timeoutMs,
    );

    it(
        "stands at the hour it opens on in a room",
        async ({ createTestWorld, scene }) => {
            const { world } = createTestWorld({ plugins: game.plugins });
            setWorldRole(world, WorldRole.Room);
            const mounted = await scene(Scene, world);
            const openingHour = findTimeOfDay(mounted.world);
            stepSeconds(mounted, awaySeconds);
            expect(openingHour).toBeDefined();
            expect(findTimeOfDay(mounted.world)).toBe(openingHour);
        },
        timeoutMs,
    );
});

//  Set by the scene below as it renders.
let hideStillDay: (() => void) | undefined;

/** A Landscape whose StillDay the case takes out, as an edit would. */
function Toggled() {
    const [isShown, setIsShown] = useState(true);
    hideStillDay = () => setIsShown(false);
    return <Landscape>{isShown && <StillDay />}</Landscape>;
}

it(
    "lets the day run once StillDay is taken out",
    async ({ scene }) => {
        const mounted = await scene(Toggled);
        const openingHour = findTimeOfDay(mounted.world);
        if (openingHour === undefined) throw new Error("no time of day");
        stepSeconds(mounted, awaySeconds);
        expect(findTimeOfDay(mounted.world)).toBe(openingHour);

        //  React's act asks for its flag, which the mount keeps off between
        //  steps; set for this call alone, as React Testing Library sets it.
        const actFlag = Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT");
        Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
        try {
            await act(async () => hideStillDay?.());
        } finally {
            Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", actFlag);
        }
        stepSeconds(mounted, awaySeconds);

        expect(findTimeOfDay(mounted.world)).toBeGreaterThan(openingHour);
        //  The scene's exit takes the Landscape's clock with StillDay.
        await mounted.unmount();
    },
    timeoutMs,
);
