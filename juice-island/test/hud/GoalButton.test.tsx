// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireAuthority,
    setTrait,
    useCharacter,
    WorldProvider,
} from "@spawnite/engine";
import { readCommandResults, sendWalk } from "@spawnite/engine/core";
import { addCargo } from "@spawnite/engine/carrying";
import { addWorker } from "@spawnite/engine/orders";
import {
    completeTutorial,
    tutorials,
    useTutorialTarget,
    type Tutorial,
} from "@spawnite/engine/tutorials";
import { Vector3 } from "three";
import {
    choreTutorials,
    findWalkSpot,
    plantTutorial,
    walkTutorial,
} from "../../src/controls/tutorials";
import { TapKind } from "../../src/controls/tap";
import { useHud } from "../../src/hud/hudStore";
import { NextMove } from "../../src/hud/NextMove";
import { lime } from "../../src/juice/cargo";
import { findSocket, SocketTrait } from "../../src/juice/stations";
import { OrderKind } from "../../src/workers/helpers";
import { readWorkerOrder } from "../../src/workers/orderState";
import { workers } from "../../src/workers/workers";
import { join, openBareIslandAt, step } from "../island";

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    // The room owns the character in this test. Give the page its seat.
    useCharacter: vi.fn(),
}));
vi.mock("@spawnite/engine/core", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/core")>()),
    // The headless island has no walk mesh.
    sendWalk: vi.fn(() => null),
}));

const Overlay = tutorials().component!;
const elementFromPoint = document.elementFromPoint;

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    document.elementFromPoint = elementFromPoint;
    useHud.setState(useHud.getInitialState(), true);
});

interface TargetProps {
    tutorial: Tutorial;
}

function Target({ tutorial }: TargetProps) {
    return (
        <button type="button" ref={useTutorialTarget(tutorial)}>
            Target
        </button>
    );
}

async function teach(tutorial: Tutorial) {
    const { world } = await openBareIslandAt(1);
    const { player, character } = join(world);
    vi.mocked(useCharacter).mockReturnValue(character);
    const writer = requireAuthority(world);
    addWorker(writer, character);
    const tree = findSocket(world, 0)!;
    setTrait(writer, tree, SocketTrait, { planted: true });
    completeTutorial(writer, player, plantTutorial);
    if (tutorial === choreTutorials[OrderKind.Pick]) {
        completeTutorial(writer, player, walkTutorial);
        addCargo(writer, tree, [{ cargo: lime }]);
    }
    step(world);
    // Give the hand a target separate from the card. jsdom has no layout.
    document.elementFromPoint = () => null;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
        DOMRect.fromRect({ x: 300, y: 300, width: 60, height: 60 }),
    );
    render(
        <WorldProvider world={world}>
            <Overlay>
                <Target tutorial={tutorial} />
                <NextMove />
                <button type="button">Other</button>
            </Overlay>
        </WorldProvider>,
    );
    expect(document.querySelector("[data-tutorial-hand]")).not.toBeNull();
    expect(fireEvent.click(screen.getByText("Other"))).toBe(false);
    return { world, player, character };
}

it.each([
    { input: "keyboard", detail: 0 },
    { input: "pointer", detail: 1 },
])(
    "sends one Pick from a $input press on the goal while the hand teaches",
    async ({ detail }) => {
        const { world, character } = await teach(
            choreTutorials[OrderKind.Pick],
        );
        const button = screen.getByRole("button", { name: /Pick the limes/ });
        fireEvent.click(button, { detail });
        expect(
            readCommandResults(world, workers.commands.sendOrder),
        ).toHaveLength(1);
        expect(useHud.getState().selection).toEqual({
            kind: TapKind.Socket,
            index: 0,
        });
        act(() => step(world));
        expect(readWorkerOrder(character)).toMatchObject({
            kind: OrderKind.Pick,
            index: 0,
        });
    },
);

it("walks to the hand's spot from the keyboard", async () => {
    const { world, player, character } = await teach(walkTutorial);
    fireEvent.click(screen.getByRole("button", { name: /Walk to your tree/ }), {
        detail: 0,
    });
    expect(sendWalk).toHaveBeenCalledExactlyOnceWith(
        world,
        character,
        new Vector3(...findWalkSpot(world, player)!),
    );
});

it("leaves the goal behind the tap block during a purchase", async () => {
    const { world } = await teach(choreTutorials[OrderKind.Pick]);
    act(() => useHud.setState({ isConfirming: true }));
    fireEvent.click(screen.getByText("Pick the limes"));
    expect(readCommandResults(world, workers.commands.sendOrder)).toHaveLength(
        0,
    );
});
