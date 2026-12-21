import { act, render } from "@testing-library/react";
import { WorldProvider } from "@spawnite/engine";
import {
    addPlayer,
    addTraitForTest,
    dropPlayer,
    it,
    joinPage,
    noteWorldChanged,
    rejoinPlayer,
    removeTraitForTest,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { game } from "../../src/game";
import { RunSceneTrait } from "../../src/behaviours/runs.plugin";
import { RoomScene } from "../../src/app/RoomScene";

const scenes = vi.hoisted(() => ({ active: "lobby", go: vi.fn() }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useScenes: () => scenes,
}));

it("keeps Run for the same seat but opens the lobby for a new seat on the same page", ({
    createTestWorld,
}) => {
    const { plugins } = game;
    const room = createTestWorld({ plugins });
    const { world } = createTestWorld({ plugins });
    setWorldRole(room.world, WorldRole.Room);
    setWorldRole(world, WorldRole.Page);
    const ada = addPlayer(room.world, { name: "Ada" });
    room.step();
    const first = joinPage(room.world, world, { player: ada });
    const view = () => (
        <WorldProvider world={world}>
            <RoomScene />
        </WorldProvider>
    );
    scenes.go.mockClear();
    scenes.active = "lobby";
    const screen = render(view());
    scenes.active = "run";
    screen.rerender(view());
    first.send();
    room.step();

    act(() => {
        dropPlayer(room.world, ada);
        rejoinPlayer(room.world, ada);
        joinPage(room.world, world, { player: ada });
        noteWorldChanged(world);
    });
    expect(scenes.go).not.toHaveBeenCalled();
    act(() => {
        dropPlayer(room.world, ada);
        const bo = addPlayer(room.world, { name: "Bo" });
        joinPage(room.world, world, { player: bo });
        noteWorldChanged(world);
    });
    expect(scenes.go).toHaveBeenCalledWith("lobby");
    screen.unmount();
});

it("resumes only the seat that chose Run until that player goes back", ({
    createTestWorld,
}) => {
    const { plugins } = game;
    const room = createTestWorld({ plugins });
    setWorldRole(room.world, WorldRole.Room);
    const ada = addPlayer(room.world, { name: "Ada" });
    room.step();

    function open(player: typeof ada) {
        const { world } = createTestWorld({ plugins });
        setWorldRole(world, WorldRole.Page);
        const page = joinPage(room.world, world, { player });
        //  joinPage delivers private traits with the welcome. A live room
        //  can send them after the lobby has mounted.
        const choice = page.player?.get(RunSceneTrait)?.isPlaying;
        if (choice !== undefined)
            removeTraitForTest(page.player, RunSceneTrait);
        const view = () => (
            <WorldProvider world={world}>
                <RoomScene />
            </WorldProvider>
        );
        scenes.active = "lobby";
        scenes.go.mockClear();
        const screen = render(view());
        if (choice !== undefined)
            act(() => {
                addTraitForTest(page.player, RunSceneTrait, {
                    isPlaying: choice,
                });
                noteWorldChanged(world);
            });
        function changeScene(name: string) {
            scenes.active = name;
            screen.rerender(view());
            page.send();
            room.step();
            act(() => page.receive());
        }
        return { changeScene, unmount: screen.unmount };
    }

    const first = open(ada);
    expect(scenes.go).not.toHaveBeenCalled();
    first.changeScene("run");
    first.unmount();
    dropPlayer(room.world, ada);

    const second = open(addPlayer(room.world, { name: "Bo" }));
    expect(scenes.go).not.toHaveBeenCalled();
    second.unmount();

    rejoinPlayer(room.world, ada);
    const resumed = open(ada);
    expect(scenes.go).toHaveBeenCalledWith("run");
    resumed.changeScene("run");
    resumed.changeScene("lobby");
    expect(scenes.go).toHaveBeenCalledOnce();
    resumed.unmount();
    dropPlayer(room.world, ada);
    rejoinPlayer(room.world, ada);
    open(ada).unmount();
    expect(scenes.go).not.toHaveBeenCalled();
});
