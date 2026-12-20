// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    addOrSetTrait,
    addTrait,
    CommandStatus,
    DownedTrait,
    HealthTrait,
    readLocalCharacter,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { setUnixSeconds } from "@spawnite/engine/testing";
import {
    RoomStatus,
    sendCommand,
    useRoom,
    WorldProvider,
} from "@spawnite/engine";
import { deep } from "../../src/deep/deep.plugin";
import {
    freeRespawnCooldownSeconds,
    FreeRespawnTrait,
    RespawnMode,
    RespawnRefusal,
} from "../../src/deep/respawn";
import {
    openRespawnConfirm,
    RespawnConfirm,
    useRespawnConfirm,
} from "../../src/hud/RespawnConfirm";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        sendCommand: vi.fn(),
        MenuItem: () => null,
        InCanvas: () => null,
        Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
        Modal: ({
            open,
            title,
            dialogClassName,
            children,
        }: {
            open: boolean;
            title?: string;
            dialogClassName?: string;
            children?: ReactNode;
        }) =>
            open ? (
                <dialog open className={dialogClassName} aria-label={title}>
                    {children}
                </dialog>
            ) : null,
    };
});

const mockedSend = vi.mocked(sendCommand);
const timeout = 60_000;
const start = 1_800_000_000;

async function mountCard() {
    const night = await openNight({ second: 300 });
    const { world } = night;
    setUnixSeconds(world, start);
    const { player } = joinKeeper(world, {
        name: "ada",
        position: new Vector3(20, 0, 5),
    });
    const character = readLocalCharacter(world);
    if (!character) throw new Error("Local character did not spawn.");
    act(() => {
        night.step(1 / 60);
    });
    const rendered = render(
        <WorldProvider world={world}>
            <RespawnConfirm />
        </WorldProvider>,
    );
    return { night, world, player, character, ...rendered };
}

beforeEach(() => {
    mockedSend.mockReset();
    mockedSend.mockResolvedValue({
        requestId: 1,
        tick: 1,
        status: CommandStatus.Accepted,
    } as never);
    useRespawnConfirm.setState({ isOpen: false, mode: null });
    useRoom.setState({ status: RoomStatus.Closed });
});

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    useRespawnConfirm.setState({ isOpen: false, mode: null });
    useRoom.setState({ status: RoomStatus.Closed });
});

describe("RespawnConfirm", () => {
    it(
        "syncs the standing mode to the menu store and requires a full 3 s mouse hold before sending respawn",
        async () => {
            const { world } = await mountCard();
            expect(useRespawnConfirm.getState().mode).toBe(RespawnMode.Free);

            vi.useFakeTimers();
            act(() => openRespawnConfirm());
            const holdButton = screen.getByRole("button", {
                name: /hold to respawn/i,
            });
            expect(screen.getByRole("progressbar")).toBeTruthy();
            expect(
                screen.getByRole("button", { name: "Hold to respawn" }),
            ).toBe(holdButton);

            //  Releasing before 3 seconds cancels and sends nothing.
            fireEvent.pointerDown(holdButton, { button: 0 });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            fireEvent.pointerUp(holdButton);
            act(() => {
                vi.advanceTimersByTime(2_000);
            });
            expect(mockedSend).not.toHaveBeenCalled();
            expect(useRespawnConfirm.getState().isOpen).toBe(true);

            //  Holding the full 3 seconds sends deep.commands.respawn once with the confirmed mode and closes.
            fireEvent.pointerDown(holdButton, { button: 0 });
            act(() => {
                vi.advanceTimersByTime(2_999);
            });
            expect(mockedSend).not.toHaveBeenCalled();
            await act(async () => {
                vi.advanceTimersByTime(2);
                await Promise.resolve();
            });
            expect(mockedSend).toHaveBeenCalledTimes(1);
            expect(mockedSend).toHaveBeenCalledWith(
                world,
                deep.commands.respawn,
                { mode: RespawnMode.Free },
            );
            expect(useRespawnConfirm.getState().isOpen).toBe(false);
        },
        timeout,
    );

    it(
        "does not cancel an active hold when the character takes non-lethal damage, and supports Space hold",
        async () => {
            const { night, world, character } = await mountCard();
            vi.useFakeTimers();
            act(() => openRespawnConfirm());

            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });

            //  Take non-lethal damage mid-hold: must NOT cancel the hold.
            act(() => {
                setTrait(requireAuthority(world), character, HealthTrait, {
                    current: 45,
                });
                night.step(1 / 60);
            });
            expect(useRespawnConfirm.getState().isOpen).toBe(true);

            act(() => {
                vi.advanceTimersByTime(1_505);
            });
            expect(mockedSend).toHaveBeenCalledTimes(1);
            expect(mockedSend).toHaveBeenCalledWith(
                world,
                deep.commands.respawn,
                { mode: RespawnMode.Free },
            );
        },
        timeout,
    );

    it(
        "does not start a hold when Space is pressed on a focused Cancel button, and cancels on blur, Esc, going down or unmount mid-hold",
        async () => {
            const { night, world, character, unmount } = await mountCard();
            vi.useFakeTimers();
            act(() => openRespawnConfirm());

            //  Space on Tab-focused Cancel button inside the dialog must NOT start the hold.
            const cancelButton = screen.getByRole("button", {
                name: /cancel/i,
            });
            expect(cancelButton.closest(".ll-respawn-dialog")).not.toBeNull();
            cancelButton.focus();
            fireEvent.keyDown(cancelButton, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(3_500);
            });
            expect(mockedSend).not.toHaveBeenCalled();
            cancelButton.blur();

            //  Moving focus to Cancel mid-hold cancels the active hold.
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            fireEvent.focusIn(cancelButton);
            act(() => {
                vi.advanceTimersByTime(2_500);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  Window blur mid-hold cancels cleanly.
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            fireEvent.blur(window);
            act(() => {
                vi.advanceTimersByTime(2_500);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  The engine's cancel closes the card and cancels an active hold.
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            act(() => {
                pressCancelKey();
            });
            expect(useRespawnConfirm.getState().isOpen).toBe(false);
            act(() => {
                vi.advanceTimersByTime(2_500);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  Unmounting mid-hold cancels cleanly and sends nothing.
            act(() => openRespawnConfirm());
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            act(() => {
                unmount();
            });
            act(() => {
                vi.advanceTimersByTime(2_500);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  Going down mid-hold closes the card, hides the row, and sends nothing.
            render(
                <WorldProvider world={world}>
                    <RespawnConfirm />
                </WorldProvider>,
            );
            act(() => openRespawnConfirm());
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_200);
            });
            act(() => {
                addTrait(requireAuthority(world), character, DownedTrait);
                night.step(1 / 60);
            });
            expect(useRespawnConfirm.getState().mode).toBe(null);
            expect(useRespawnConfirm.getState().isOpen).toBe(false);
            act(() => {
                vi.advanceTimersByTime(3_000);
            });
            expect(mockedSend).not.toHaveBeenCalled();
        },
        timeout,
    );

    it(
        "cancels an active hold when consequences worsen mid-hold, shows craft cancellation copy, and keeps the card open on a room Changed refusal",
        async () => {
            const { night, world, player } = await mountCard();
            vi.useFakeTimers();
            act(() => openRespawnConfirm());

            //  Start holding under Free, then switch to ValleyDrop mid-hold -> cancels hold.
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            act(() => {
                addOrSetTrait(
                    requireAuthority(world),
                    player,
                    FreeRespawnTrait,
                    { nextFreeAtSeconds: start + freeRespawnCooldownSeconds },
                );
                night.step(1 / 60);
            });
            expect(useRespawnConfirm.getState().mode).toBe(
                RespawnMode.ValleyDrop,
            );
            expect(screen.getByText(/only you can open/i)).toBeTruthy();
            expect(screen.getByText(/running crafts cancel/i)).toBeTruthy();
            expect(screen.getByText(/rules changed/i)).toBeTruthy();
            act(() => {
                vi.advanceTimersByTime(2_500);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  If the room refuses with Changed, keep the card open and show notice.
            mockedSend.mockResolvedValueOnce({
                requestId: 1,
                tick: 1,
                status: CommandStatus.Refused,
                reason: RespawnRefusal.Changed,
            } as never);
            const holdButton = screen.getByRole("button", {
                name: /hold to respawn/i,
            });
            fireEvent.pointerDown(holdButton, { button: 0 });
            await act(async () => {
                vi.advanceTimersByTime(3_010);
                await Promise.resolve();
            });
            expect(mockedSend).toHaveBeenCalledWith(
                world,
                deep.commands.respawn,
                { mode: RespawnMode.ValleyDrop },
            );
            expect(useRespawnConfirm.getState().isOpen).toBe(true);
            expect(screen.getByText(/rules changed/i)).toBeTruthy();
        },
        timeout,
    );

    it(
        "cancels an active hold when the room socket drops and requires a fresh hold even after same-seat reconnect",
        async () => {
            useRoom.setState({ status: RoomStatus.Joined });
            const { world } = await mountCard();
            vi.useFakeTimers();
            act(() => openRespawnConfirm());

            //  Begin a 3 s hold while Joined, then drop while the card stays mounted.
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            act(() => {
                useRoom.setState({ status: RoomStatus.Reconnecting });
            });
            expect(screen.getByText(/connection lost/i)).toBeTruthy();

            //  Starting a hold while disconnected does not send.
            fireEvent.keyUp(window, { code: "Space" });
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(3_100);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  Even if the socket returns to Joined before 3 s elapses,
            //  nothing sends until the player completes a fresh 3 s hold.
            fireEvent.keyUp(window, { code: "Space" });
            act(() => {
                useRoom.setState({ status: RoomStatus.Joined });
            });
            act(() => {
                vi.advanceTimersByTime(2_000);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  A sub-frame drop + same-seat reconnect mid-hold also cancels.
            fireEvent.keyDown(window, { code: "Space" });
            act(() => {
                vi.advanceTimersByTime(1_500);
            });
            act(() => {
                useRoom.setState({ status: RoomStatus.Reconnecting });
                useRoom.setState({ status: RoomStatus.Joined });
            });
            act(() => {
                vi.advanceTimersByTime(2_000);
            });
            expect(mockedSend).not.toHaveBeenCalled();

            //  A brand-new uninterrupted 3 s hold after reconnecting sends.
            fireEvent.keyUp(window, { code: "Space" });
            fireEvent.keyDown(window, { code: "Space" });
            await act(async () => {
                vi.advanceTimersByTime(3_010);
                await Promise.resolve();
            });
            expect(mockedSend).toHaveBeenCalledTimes(1);
            expect(mockedSend).toHaveBeenCalledWith(
                world,
                deep.commands.respawn,
                { mode: RespawnMode.Free },
            );
        },
        timeout,
    );
});

/** The engine's `cancel` on its key, Backspace. */
function pressCancelKey() {
    fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
}
