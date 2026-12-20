import { render } from "@testing-library/react";
import { Views, WorldProvider } from "@spawnite/engine";
import {
    ControlledTrait,
    holdInput,
    requireAuthority,
    stepSeconds,
    teleport,
} from "@spawnite/engine/core";
import { drainEvents, test } from "@spawnite/engine/testing";
import { ballVolleyLight1, pointPearlBloom } from "@spawnite/assets/sounds";
import { expect, vi } from "vitest";
import { kicks } from "../../src/behaviours/kicks.plugin";
import { game } from "../../src/game";
import { Run } from "../../src/scenes/Run";
import { RunFeedback } from "../../src/views/RunFeedback";

const effects = vi.hoisted(() => ({ play: vi.fn(), show: vi.fn() }));

//  The scene takes real kicks. Record what reaches the audio and text layers.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    FloatingText: () => null,
    useFloatingText: () => ({ show: effects.show }),
    playSound: effects.play,
    preloadSound: vi.fn(),
}));

const it = test.extend("plugins", () => game.plugins);

it("plays one thud for each kick and one chime for a newly cleared ring", async ({
    scene,
}) => {
    const run = await scene(Run);
    const { world } = run;
    const player = world.queryFirst(ControlledTrait);
    if (!player) throw new Error("The run needs a player.");
    const page = render(
        <WorldProvider world={world}>
            <Views>
                <RunFeedback />
            </Views>
        </WorldProvider>,
    );
    const shoot = () => {
        holdInput(run, kicks.inputs.kick, true);
        stepSeconds(run, 0.1);
        holdInput(run, kicks.inputs.kick, false);
        stepSeconds(run, 1.5);
        drainEvents(world);
    };
    shoot();
    expect(effects.play).not.toHaveBeenCalled();
    teleport(requireAuthority(world), player, {
        position: { x: 2, y: 0, z: -4.4 },
    });
    shoot();
    expect(effects.play).toHaveBeenCalledTimes(2);
    expect(effects.play).toHaveBeenNthCalledWith(
        1,
        ballVolleyLight1,
        expect.objectContaining({
            position: expect.objectContaining({ x: 2, z: -5.5 }),
        }),
    );
    expect(effects.play).toHaveBeenNthCalledWith(
        2,
        pointPearlBloom,
        expect.objectContaining({
            position: expect.objectContaining({ x: 2, z: -8.5 }),
        }),
    );
    expect(effects.show).toHaveBeenCalledWith(
        expect.objectContaining({ text: "+1" }),
    );
    shoot();
    expect(effects.play).toHaveBeenCalledTimes(3);
    expect(effects.show).toHaveBeenCalledOnce();
    page.unmount();
}, 30_000);
