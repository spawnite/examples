import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    AudioBusName,
    Button,
    CommandStatus,
    playSound,
    sendCommand,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { fruitPlop, tap } from "@spawnite/assets/sounds";
import { TapKind } from "../../src/controls/tap";
import { useHud } from "../../src/hud/hudStore";
import { workers } from "../../src/workers/workers";
import { TapSounds } from "../../src/views/TapSounds";
import { mountIsland, unmountIslands } from "../hud/islandWorld";
import { holdActFlagOff } from "../island";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    playSound: vi.fn(),
    preloadSound: vi.fn(),
}));

beforeEach(holdActFlagOff);

afterEach(async () => {
    cleanup();
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    vi.clearAllMocks();
});

it("answers each object tap once, ignoring hover, clearing and taps after unmount", async () => {
    const { world } = await mountIsland();
    const view = render(
        <WorldProvider world={world}>
            <TapSounds />
        </WorldProvider>,
    );
    const target = { kind: TapKind.Socket, index: 0 };
    const { answerTap, clearTarget, setHovered } = useHud.getState();
    setHovered(target);
    answerTap(target);
    answerTap(target);
    clearTarget(TapKind.Socket);
    view.unmount();
    answerTap(target);
    expect(vi.mocked(playSound).mock.calls.map(([url]) => url)).toEqual([
        fruitPlop,
        fruitPlop,
    ]);
});

it("routes shop presses to the interface volume and ignores other buttons", async () => {
    const { world } = await mountIsland();
    render(
        <WorldProvider world={world}>
            <TapSounds />
            <div className="island-hud">
                <Button onPress={() => useHud.getState().openShop()}>
                    <span>Shop</span>
                </Button>
            </div>
            <button type="button">Outside</button>
        </WorldProvider>,
    );
    fireEvent.click(screen.getByText("Shop"));
    fireEvent.click(screen.getByText("Outside"));
    expect(playSound).toHaveBeenCalledExactlyOnceWith(
        tap,
        expect.objectContaining({ bus: AudioBusName.Interface }),
    );
});

it("gives a disabled island purchase a soft refusal instead of a click", async () => {
    const { world } = await mountIsland();
    render(
        <WorldProvider world={world}>
            <TapSounds />
            <Button disabled className="island-button" onPress={vi.fn()}>
                Buy
            </Button>
        </WorldProvider>,
    );
    const buy = screen.getByText("Buy");
    fireEvent.pointerUp(buy, { button: 0 });
    expect(playSound).not.toHaveBeenCalled();
    fireEvent.pointerDown(buy, { button: 0 });
    fireEvent.pointerUp(buy, { button: 0 });
    expect(playSound).toHaveBeenCalledExactlyOnceWith(
        fruitPlop,
        expect.objectContaining({ bus: AudioBusName.Interface }),
    );
});

it("answers a refused hire once without replaying it on remount", async () => {
    const { world } = await mountIsland();
    const view = (
        <WorldProvider world={world}>
            <TapSounds />
        </WorldProvider>
    );
    const first = render(view);
    await act(async () => {
        const sent = sendCommand(world, workers.commands.hireWorker, {
            price: 0,
        });
        stepWorld(world);
        stepWorld(world);
        expect((await sent).status).toBe(CommandStatus.Refused);
    });
    first.unmount();
    render(view);
    expect(playSound).toHaveBeenCalledExactlyOnceWith(
        fruitPlop,
        expect.objectContaining({
            bus: AudioBusName.Interface,
            pitch: expect.any(Number),
        }),
    );
});
