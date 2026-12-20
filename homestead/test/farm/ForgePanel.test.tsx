// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type PanelProps } from "@spawnite/engine";
import {
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { BuildStageTrait } from "../../src/kits/diorama-village";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import { ForgePanel } from "../../src/farm/ForgePanel";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { it, openSavedHarbour, standAt } from "./farmyard";

//  The forge's tools at the foot of the screen, while the player stands
//  at its anvil. The panel stands in the HUD; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

it("draws a tool the player cannot afford, and takes no press", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    const { world } = yard.farm;
    const street = findCraftStreet(world) ?? expect.unreachable("no street");
    setTrait(requireAuthority(world), street, BuildStageTrait, {
        stage: craftStreetRules.buildStages,
    });
    setTimeOfDay(requireAuthority(world), 10);
    const [x, , z] = harbourPlaces.forgeAnvil;
    await standAt(yard, [x - 0.5, 1.5, z]);
    stepSeconds(yard.farm, 0.1);

    const view = render(
        <WorldProvider world={world}>
            <ForgePanel />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    await act(async () => undefined);

    const card = screen.getByRole("button", { name: "Forge pickaxe" });
    expect(card).toBeDisabled();
}, 60_000);
