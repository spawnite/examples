// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import {
    createGameWorld,
    WorldProvider,
    type MenuItemProps,
} from "@spawnite/engine";
import { setWorldRole, WorldRole } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { TownMenu } from "../../src/town/TownMenu";
import { town } from "../../src/town/town.plugin";

const sendCommand = vi.hoisted(() => vi.fn(() => Promise.resolve()));

//  The engine's menu draws a MenuItem as a row in the Game; here it draws
//  in place, and the command it sends is recorded.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    sendCommand,
    MenuItem: ({ label, onPress }: MenuItemProps) => (
        <button type="button" onClick={onPress}>
            {label}
        </button>
    ),
}));

/** The town's menu on `world`, and its Go home row where it stands. */
function openMenu(world: ReturnType<typeof createGameWorld>) {
    onTestFinished(() => world.destroy());
    const view = render(
        <WorldProvider world={world}>
            <TownMenu />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view.queryByRole("button", { name: "Go home" });
}

it("sends Go home, the road home's return, on a page the town's room seats", () => {
    const world = createGameWorld(game);
    setWorldRole(world, WorldRole.Page);
    const row = openMenu(world);
    if (!row) throw new Error("no Go home row on the town's page");

    act(() => void fireEvent.click(row));

    expect(sendCommand).toHaveBeenCalledExactlyOnceWith(
        world,
        town.commands.goHome,
        {},
    );
});

it("leaves Go home out of a page no room seats and nothing takes the player from", () => {
    expect(openMenu(createGameWorld(game, { alone: true }))).toBeNull();
});
