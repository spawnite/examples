// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import { sendCommand, WorldProvider } from "@spawnite/engine";
import {
    createQuery,
    HealthTrait,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    drainEvents,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { LanternTrait } from "../../src/lantern/lantern";
import { enrolRefusalLines } from "../../src/lantern/lines";
import { night as nightPlugin } from "../../src/night/night.plugin";
import {
    NightRefusalLine,
    refusalLineSeconds,
} from "../../src/night/NightRefusalLine";
import { openNight, type NightScene } from "./scene";
import { setTestGroup } from "../group/fixtures";

//  The HUD's line for a refused night order: a key and a touch button each
//  send an order the room may refuse, and the player reads why for a few
//  seconds. The HUD layer lives in the canvas; here it
//  draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

//  The meadow mounted in jsdom takes seconds on a cold worker.

const timeout = 30_000;

const nightStart = cycleSeconds - nightSeconds;

/** A player whose character stands at `x`, as a room joins one: the first
 *  is the page's own. */
function joinPlayer(night: NightScene, name: string, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
    return { player, character };
}

/** Steps `night` and hands its events to the page's views. */
function step(night: NightScene, seconds: number) {
    act(() => {
        night.step(seconds);
        drainEvents(night.world);
    });
}

/** The line mounted on `night`'s page. */
function mountLine(night: NightScene) {
    const view = render(
        <WorldProvider world={night.world}>
            <NightRefusalLine />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

describe("a refused night order's line", () => {
    it(
        "shows a stranger's refused ask to join a closed night, and the line goes after its seconds",
        { timeout },
        async () => {
            const night = await openNight({ second: nightStart + 1 });
            const lantern = night.world.queryFirst(createQuery(LanternTrait));
            const record = lantern?.get(LanternTrait);
            if (!lantern || !record) throw new Error("No lantern.");
            setTrait(requireAuthority(night.world), lantern, LanternTrait, {
                planter: "ada",
            });
            setTestGroup(night.world, lantern, {
                leader: "ada",
                members: ["ada"],
            });
            //  The page is Cal's, a stranger in Ada's circle, whose night
            //  Ada never opened.
            joinPlayer(night, "cal", 1);
            joinPlayer(night, "ada", 2);
            const view = mountLine(night);
            act(() => {
                void sendCommand(night.world, nightPlugin.commands.enrol, {});
            });
            step(night, 0.2);
            expect(view.queryByText(enrolRefusalLines.closed)).not.toBeNull();
            step(night, refusalLineSeconds);
            expect(view.queryByText(enrolRefusalLines.closed)).toBeNull();
        },
    );
});
