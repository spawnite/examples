// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { requireAuthority, WorldProvider } from "@spawnite/engine";
import { addPlayer } from "@spawnite/engine/testing";
import { addCargo, removeCargo } from "@spawnite/engine/carrying";
import { findPressPart, findSocket } from "../../src/juice/stations";
import { lime, limeJuice } from "../../src/juice/cargo";
import { findHopper } from "../../src/juice/hoppers";
import { handleSpot } from "../../src/land/layout";
import { HopperSide, OrderKind } from "../../src/workers/helpers";
import { WorkerLine } from "../../src/hud/WorkerLine";
import { TapKind } from "../../src/controls/tap";
import { readHomeSpot, readTreeStand } from "../../src/workers/workplaces";
import {
    openingSockets,
    openIsland,
    play,
    sendOrder,
    spawnWorker,
    standAt,
    step,
    stepRendered,
    wait,
} from "../island";

//  The bubble's worker line: the worker's mark as the island draws it, its
//  number, and its seconds while it walks, named in words for a screen
//  reader.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(() => {
    document.body.replaceChildren();
});

/** What a screen reader hears of `line`, as its live content. */
function readSpoken(line: HTMLElement) {
    return line.querySelector(".sr-only")?.textContent;
}

/** What the eye reads of `line`: its values, hidden from a reader. */
function readDrawn(line: HTMLElement) {
    return line.querySelector("[aria-hidden]")?.textContent;
}

it("shows a worker on its way, at work and taking it away as its mark and a value, in words for a screen reader", async () => {
    const { world } = await openIsland();
    const player = addPlayer(world, { name: "Ada" });
    const worker = spawnWorker(world, 1, readHomeSpot(1));
    await stepRendered(world);
    const [socket] = openingSockets;
    addCargo(requireAuthority(world), findSocket(world, socket)!, [
        { cargo: lime },
        { cargo: lime },
    ]);
    render(
        <WorldProvider world={world}>
            <WorkerLine target={{ kind: TapKind.Socket, index: socket }} />
        </WorldProvider>,
    );
    act(() => void sendOrder(world, player, OrderKind.Pick, socket));

    const walking = screen.getByRole("status", {
        name: /^Worker 2, on the way, (1 second|\d+ seconds)$/,
    });
    expect(readSpoken(walking)).toBe(walking.getAttribute("aria-label"));
    //  The seconds over the badge's picture, and nothing beside it but
    //  the worker's tag.
    const disc = walking.querySelector(".island-find");
    expect(disc?.querySelector(".island-grow-seconds")?.textContent).toMatch(
        /^\d+$/,
    );
    expect(readDrawn(walking)).toBe(`${disc?.textContent}2`);

    act(() => {
        standAt(worker, readTreeStand(socket));
        step(world);
    });
    const working = screen.getByRole("status", { name: "Worker 2, at work" });
    expect(readSpoken(working)).toBe("Worker 2, at work");
    expect(readDrawn(working)).toBe("2");
    expect(working.querySelector(".island-grow")).not.toBeNull();

    act(() => play(world, 3));
    const leaving = screen.getByRole("status", {
        name: "Worker 2, taking it away",
    });
    expect(readSpoken(leaving)).toBe("Worker 2, taking it away");
    expect(readDrawn(leaving)).toBe("2");
    expect(leaving.querySelector("svg.lucide-arrow-big-right")).not.toBeNull();
}, 30_000);

it("counts a held press's next bottle down inside its ring, from the room's end, for a page that opens mid-bottle", async () => {
    const { world } = await openIsland();
    const player = addPlayer(world, { name: "Ada" });
    const worker = spawnWorker(world, 1, readHomeSpot(1));
    await stepRendered(world);
    const west = findHopper(world, { press: 0, side: HopperSide.West })!;
    addCargo(requireAuthority(world), west, [
        ...Array(4).fill({ cargo: lime }),
    ]);
    step(world);
    play(world, 5);
    sendOrder(world, player, OrderKind.Hold, 0);
    standAt(worker, handleSpot(0));
    step(world, 2);

    //  Five seconds into a 15 s bottle, the handle runs the other ten at
    //  twice the rate.
    render(
        <WorldProvider world={world}>
            <WorkerLine target={{ kind: TapKind.Press, index: 0 }} />
        </WorldProvider>,
    );
    const line = screen.getByRole("status", {
        name: "Worker 2, at work, next bottle in 5 seconds",
    });
    expect(line.querySelector(".island-grow-seconds")?.textContent).toBe("5");
    expect(line.querySelector("img.brightness-55")).not.toBeNull();
    expect(screen.getByText("4 fruit left")).toBeTruthy();
    expect(screen.getByText("0 ready")).toBeTruthy();
    act(() => play(world, 5.2));
    expect(screen.getByText("3 fruit left")).toBeTruthy();
    expect(screen.getByText("1 ready")).toBeTruthy();
    expect(screen.getByText("Sell after the batch")).toBeTruthy();
}, 30_000);

it("counts both hoppers through the final pour and clears the count on collection", async () => {
    const { world } = await openIsland();
    await stepRendered(world);
    const authority = requireAuthority(world);
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    for (const side of [HopperSide.West, HopperSide.East])
        addCargo(authority, findHopper(world, { press: 0, side })!, [
            { cargo: lime },
        ]);
    step(world);
    render(
        <WorldProvider world={world}>
            <WorkerLine target={{ kind: TapKind.Press, index: 0 }} />
        </WorldProvider>,
    );
    expect(screen.getByText("2 fruit left")).toBeTruthy();
    expect(screen.getByText("Next bottle in 15s")).toBeTruthy();
    act(() => wait(world, 16));
    expect(screen.getByText("1 fruit left")).toBeTruthy();
    expect(screen.getByText("1 ready")).toBeTruthy();
    expect(screen.getByText("Last bottle in 14s")).toBeTruthy();
    act(() => wait(world, 15));
    expect(screen.getByText("2 ready")).toBeTruthy();
    expect(screen.queryByText(/bottle in/)).toBeNull();
    act(() => {
        removeCargo(authority, spout, { count: 2 });
        step(world);
    });
    expect(screen.getByText("Press empty")).toBeTruthy();
    expect(screen.queryByText("2 ready")).toBeNull();
});

it("explains why a full crate pauses the press with fruit left", async () => {
    const { world } = await openIsland();
    await stepRendered(world);
    const authority = requireAuthority(world);
    addCargo(
        authority,
        findHopper(world, { press: 0, side: HopperSide.West })!,
        [{ cargo: lime }],
    );
    addCargo(
        authority,
        findPressPart(world, { part: "spout", press: 0 })!,
        Array(20).fill({ cargo: limeJuice }),
    );
    step(world);
    render(
        <WorldProvider world={world}>
            <WorkerLine target={{ kind: TapKind.Press, index: 0 }} />
        </WorldProvider>,
    );
    expect(screen.getByText("Crate full")).toBeTruthy();
    expect(screen.getByText("1 fruit left")).toBeTruthy();
    expect(screen.queryByText(/bottle in/)).toBeNull();
});
