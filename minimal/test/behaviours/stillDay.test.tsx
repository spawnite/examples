// @vitest-environment node
import { act, useState } from "react";
import { expect } from "vitest";
import { Landscape } from "@spawnite/engine";
import {
    findTimeOfDay,
    stepSeconds,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { setWorldRole, test, WorldRole } from "@spawnite/engine/testing";
import { StillDay } from "../../src/behaviours/StillDay";
import { game } from "../../src/game";
import { Play } from "../../src/scenes/Play";

const it = test.extend("plugins", () => game.plugins);

/** Whether Play's day stands still, as its `StillDay` keeps it. Set it to
 *  false where you take `StillDay` out, and the cases below check that the
 *  hour moves instead, alone and in a room. Delete the file only with the
 *  StillDay component. */
const dayStandsStill = true;

//  600 steps: the engine's own day would move the hour by 0.2.
const awaySeconds = 10;
//  Past vitest's 5 s, which a loaded machine's steps run over.
const timeoutMs = 30_000;

/** Steps `mounted` through the time away, and checks that its day stood
 *  still or ran, as `dayStandsStill` says. */
function expectDay(mounted: HeadlessGame) {
    const openingHour = findTimeOfDay(mounted.world);
    if (openingHour === undefined) throw new Error("no time of day");
    stepSeconds(mounted, awaySeconds);
    const hour = findTimeOfDay(mounted.world);
    if (hour === undefined) throw new Error("the time of day is gone");
    if (dayStandsStill)
        expect(
            hour,
            "Play's day ran. Where you took StillDay out of the scene, set dayStandsStill to false in test/behaviours/stillDay.test.tsx",
        ).toBe(openingHour);
    else
        expect(
            hour,
            "Play's day stood still. Where the scene mounts StillDay, set dayStandsStill to true in test/behaviours/stillDay.test.tsx",
        ).not.toBe(openingHour);
}

it(
    "keeps the scene's day as the game sets it when played alone",
    async ({ scene }) => {
        expectDay(await scene(Play));
    },
    timeoutMs,
);

it(
    "keeps the scene's day as the game sets it in a room",
    async ({ createTestWorld, scene }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        setWorldRole(world, WorldRole.Room);
        expectDay(await scene(Play, world));
    },
    timeoutMs,
);

//  Set by the scene below as it renders.
let hideStillDay: (() => void) | undefined;

/** An hour the scene below opens on, neither midnight nor a look's own. */
const openingHour = 15;

/** A Landscape whose StillDay the case takes out, as an edit would. */
function Toggled() {
    const [isShown, setShown] = useState(true);
    hideStillDay = () => setShown(false);
    return (
        <Landscape startHour={openingHour}>{isShown && <StillDay />}</Landscape>
    );
}

it(
    "lets the day run once StillDay is taken out",
    async ({ scene }) => {
        const mounted = await scene(Toggled);
        //  StillDay stops the day at the hour it finds, and sets none.
        expect(findTimeOfDay(mounted.world)).toBe(openingHour);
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
