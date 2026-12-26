import { Activity } from "react";
import { act, render } from "@testing-library/react";
import {
    CameraTrait,
    emitEvent,
    requireAuthority,
    stepSeconds,
    Views,
    WorldProvider,
    type CameraFraming,
    type CameraProps,
    type ViewWriter,
} from "@spawnite/engine";
import { MatchResetEvent } from "@spawnite/engine/matches";
import { holdKey } from "@spawnite/engine/testing/page";
import { drainEvents, it } from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { LobbyCamera, RunCamera } from "../../src/views/RunCamera";
import { game } from "../../src/game";
import { Lobby } from "../../src/scenes/Lobby";

//  jsdom has no orbit. Record where the view puts it on a reset.
const orbit = vi.hoisted(() => ({
    azimuthRadians: Math.PI,
    polarRadians: 0.5,
    distance: 1,
}));
//  How many times the view was put somewhere.
const framings = vi.hoisted(() => ({ count: 0 }));
interface MeadowTapOptions {
    onTap: () => void;
}

let tapMeadow: () => void;
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCoarsePointer: () => isTouch,
    useCanvasTap: ({ onTap }: MeadowTapOptions) => {
        tapMeadow = onTap;
    },
    readCameraFraming: () => ({
        azimuthRadians: orbit.azimuthRadians,
        polarRadians: orbit.polarRadians,
        distance: orbit.distance,
    }),
    Camera: (props: CameraProps) => {
        //  A fresh orbit starts behind the robot, even if it just turned.
        Object.assign(orbit, { azimuthRadians: 0, polarRadians: 0.5 }, props);
        return null;
    },
    frameCamera: (_writer: ViewWriter, framing: CameraFraming) => {
        framings.count += 1;
        Object.assign(orbit, framing);
    },
}));

let isTouch = false;

it("leaves the orbit's pinch gesture available on both touch screens", ({
    world,
    onTestFinished,
}) => {
    isTouch = true;
    onTestFinished(() => {
        isTouch = false;
    });
    const page = render(
        <WorldProvider world={world}>
            <Views>
                <LobbyCamera />
            </Views>
        </WorldProvider>,
    );
    onTestFinished(page.unmount);
    expect(orbit).toMatchObject({ startLocked: false });
    page.rerender(
        <WorldProvider world={world}>
            <Views>
                <RunCamera facing={0} />
            </Views>
        </WorldProvider>,
    );
    expect(orbit).toMatchObject({ startLocked: false });
});

it("takes the first jump even after two steps in one frame", async ({
    createGame,
    onTestFinished,
}) => {
    const lobby = await createGame({ plugins: game.plugins, scene: Lobby });
    const { world } = lobby;
    world.spawn(CameraTrait());
    const page = render(
        <WorldProvider world={world}>
            <Views>
                <LobbyCamera />
            </Views>
        </WorldProvider>,
    );
    onTestFinished(page.unmount);
    act(() => {
        holdKey(lobby, "Space");
        stepSeconds(lobby, 2 / 60);
    });
    expect(orbit).toMatchObject({ startLocked: true });
});

it("leaves Play clickable until a press in the meadow, even on an activated page", ({
    world,
    onTestFinished,
}) => {
    vi.stubGlobal("navigator", { userActivation: { isActive: true } });
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    world.spawn(CameraTrait());
    const page = render(
        <WorldProvider world={world}>
            <Views>
                <LobbyCamera />
            </Views>
        </WorldProvider>,
    );
    onTestFinished(page.unmount);
    expect(orbit).toMatchObject({
        startLocked: false,
        lockFacing: "movement",
        pitch: 12,
        distance: 5.5,
    });
    Object.assign(orbit, { azimuthRadians: 1, polarRadians: 2, distance: 4 });
    act(() => tapMeadow());
    expect(orbit).toMatchObject({
        startLocked: true,
        azimuthRadians: 1,
        polarRadians: 2,
        distance: 4,
    });
});

it("leaves the view where the player turned it as its effects run again, as after an edit", ({
    world,
    onTestFinished,
}) => {
    world.spawn(CameraTrait());
    const draw = (mode: "visible" | "hidden") => (
        <WorldProvider world={world}>
            <Views>
                <Activity mode={mode}>
                    <LobbyCamera />
                </Activity>
            </Views>
        </WorldProvider>
    );
    const page = render(draw("visible"));
    onTestFinished(page.unmount);
    Object.assign(orbit, { azimuthRadians: 1 });
    act(() => tapMeadow());
    expect(orbit).toMatchObject({ startLocked: true, azimuthRadians: 1 });
    //  Activity cleans up each effect and runs it again, its state kept.
    page.rerender(draw("hidden"));
    framings.count = 0;
    page.rerender(draw("visible"));
    expect(framings.count).toBe(0);
});

it("faces the course at the starting distance after the player turns away and plays again", ({
    world,
}) => {
    const camera = world.spawn(CameraTrait({ locked: true }));
    const page = render(
        <WorldProvider world={world}>
            <Views>
                <RunCamera facing={0} />
            </Views>
        </WorldProvider>,
    );
    expect(orbit).toMatchObject({
        startLocked: true,
        lockFacing: "movement",
        crosshair: false,
        pitch: 12,
        distance: 5.5,
    });
    Object.assign(orbit, {
        azimuthRadians: Math.PI,
        polarRadians: 2,
        distance: 1,
    });
    emitEvent(
        requireAuthority(world),
        MatchResetEvent,
        { matchNumber: 2 },
        { entity: world.spawn() },
    );
    drainEvents(world);
    expect(orbit.azimuthRadians).toBe(0);
    expect(orbit.polarRadians).toBeCloseTo((78 * Math.PI) / 180);
    expect(orbit.distance).toBeCloseTo(5.5);
    expect(camera.get(CameraTrait)?.locked).toBe(true);
    page.unmount();
});
