// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    WorldProvider,
    requireAuthority,
    setTrait,
    type Entity,
} from "@spawnite/engine";
import { addCargo } from "@spawnite/engine/carrying";
import { addWorker } from "@spawnite/engine/orders";
import {
    completeTutorial,
    type TutorialTargetProps,
} from "@spawnite/engine/tutorials";
import { plantTutorial, walkTutorial } from "../../src/controls/tutorials";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import type { MarkerProps } from "../../src/hud/ArrivalPointers";
import { ChoreTutorialTargets } from "../../src/hud/ChoreTutorialTargets";
import { ChoreMarkers } from "../../src/hud/ChoreMarkers";
import { useHud } from "../../src/hud/hudStore";
import { useIsPointerDue } from "../../src/hud/useIsPointerDue";
import { lime, limeJuice } from "../../src/juice/cargo";
import {
    findPressPart,
    findSocket,
    SocketTrait,
} from "../../src/juice/stations";
import { OrderKind, type TeachableChore } from "../../src/workers/helpers";
import { join, openBareIslandAt, step } from "../island";

const seat = vi.hoisted(() => ({ player: undefined as Entity | undefined }));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    usePlayer: () => seat.player,
}));
vi.mock("@spawnite/engine/tutorials", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/tutorials")>()),
    TutorialTarget: ({ tutorial, cue }: TutorialTargetProps) => (
        <span>
            {tutorial.name}
            {cue && <span data-extra-picture />}
        </span>
    ),
}));
vi.mock("../../src/hud/ArrivalPointers", async (original) => ({
    ...(await original<typeof import("../../src/hud/ArrivalPointers")>()),
    Marker: ({ picture }: MarkerProps) => <span>{picture}</span>,
}));

afterEach(() => {
    cleanup();
    seat.player = undefined;
    useHud.setState(useHud.getInitialState(), true);
});

interface DueProps {
    chore: TeachableChore | null;
}

function Due({ chore }: DueProps) {
    return useIsPointerDue(chore) ? "due" : "free";
}

it("matches the hand and marker to one goal when a tree and a boat are both ready", async () => {
    const { world } = await openBareIslandAt(3);
    const { player, character } = join(world);
    seat.player = player;
    const writer = requireAuthority(world);
    addWorker(writer, character);
    step(world);
    completeTutorial(writer, player, plantTutorial);
    completeTutorial(writer, player, walkTutorial);
    const tree = findSocket(world, 0)!;
    setTrait(writer, tree, SocketTrait, { planted: true });
    addCargo(writer, tree, [{ cargo: lime }]);
    setTrait(writer, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [4, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    addCargo(writer, findPressPart(world, { part: "spout", press: 0 })!, [
        { cargo: limeJuice },
    ]);
    step(world);
    const targets = (chore: TeachableChore | null) => (
        <WorldProvider world={world}>
            <Due chore={chore} />
            <ChoreTutorialTargets chore={chore} />
            <ChoreMarkers chore={chore} />
        </WorldProvider>
    );
    const { container, rerender } = render(targets(null));
    expect(container.textContent).toBe("free");
    rerender(targets(OrderKind.Pick));
    expect(container.textContent).toBe("duechore-picklime-tree");
    expect(container.querySelector("[data-extra-picture]")).toBeNull();
    rerender(targets(OrderKind.Load));
    expect(container.textContent).toBe("duechore-loadboat");
    act(() => useHud.getState().setBoatOutOfSight(true));
    expect(container.textContent).toBe("free");
    act(() => useHud.getState().setBoatOutOfSight(false));
    expect(container.textContent).toBe("duechore-loadboat");
});
