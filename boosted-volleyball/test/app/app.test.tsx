// @vitest-environment jsdom
import type { Game } from "@spawnite/engine";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { app } from "../../src/app/app";
import { connectionText } from "../../src/lobby/homeContent";

// Only the 3D court needs a GPU.
vi.mock("../../src/scenes/Court", () => ({ Court: () => null }));

it("opens and changes rooms behind the engine's standard loading screen", () => {
    const game: ComponentProps<typeof Game> = app.props;
    expect(game.loadingScreen).toBeUndefined();
    expect(game.sceneChangeScreen).toBeUndefined();
});

it("names no room address, so a dev page joins its own dev server's room and a framed page the app's seat", () => {
    const game: ComponentProps<typeof Game> = app.props;
    const room = game.room === false ? undefined : game.room;
    expect(room?.url).toBeUndefined();
    expect(room).toMatchObject({ playerName: "Player", connectionText });
});
