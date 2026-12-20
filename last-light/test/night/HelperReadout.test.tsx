// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import { WorldProvider } from "@spawnite/engine";
import {
    HealthTrait,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { HelperReadout } from "../../src/night/HelperReadout";
import { LanternTrait } from "../../src/lantern/lantern";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { setTestGroup } from "../group/fixtures";
import { openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  The HUD's line for a helper on a neighbour's night: the helper's fire is
//  held to the night's level. The HUD layer lives in the canvas; here it
//  draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

const timeout = 30_000;

/** A player named `name` standing at `x` beside the post. */
function join(night: NightScene, name: string, x: number) {
    const controlled = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, { name, account: name, controlled });
}

/** `player`'s night order `order`, stepped once. */
function ask(
    night: NightScene,
    player: Entity,
    order: "ring" | "enrol" | "open",
) {
    const authority = requireAuthority(night.world);
    const [lantern] = night.world.query(LanternTrait);
    if (order === "open")
        writeCommand(authority, player, {
            command: nightPlugin.commands.openNight,
            payload: { lantern, isOpen: true },
        });
    else if (order === "ring") writeStart(night.world, player);
    else
        writeCommand(authority, player, {
            command: nightPlugin.commands.enrol,
            payload: {},
        });
    night.step(1 / 60);
}

describe("a helper's line on the HUD", () => {
    it(
        "tells a helper on the list their fire is held to the night's level, and nothing before the bell",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 1,
                level: 4,
            });
            const [lantern] = night.world.query(LanternTrait);
            setTrait(requireAuthority(night.world), lantern, LanternTrait, {
                planter: "ada",
            });
            setTestGroup(night.world, lantern, {
                leader: "ada",
                members: ["ada"],
            });
            //  Ben joins first, so the page reads him as its own.
            const ben = join(night, "ben", 1);
            const ada = join(night, "ada", 2);
            const view = render(
                <WorldProvider world={night.world}>
                    <HelperReadout />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => ask(night, ada, "open"));
            act(() => ask(night, ben, "enrol"));
            //  On the card, not yet on a list.
            expect(view.queryByRole("status")).toBeNull();
            act(() => ask(night, ada, "ring"));
            expect(
                view.getByRole("status", {
                    name: "Helping, Your fire is held to level 4",
                }),
            ).toBeTruthy();
        },
    );
});
