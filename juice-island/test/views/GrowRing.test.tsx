import { act, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import {
    createGameWorld,
    readUnixSeconds,
    requireAuthority,
    spawn,
    useEntity,
    WorldProvider,
} from "@spawnite/engine";
import { TapKind } from "../../src/controls/tap";
import { game } from "../../src/tapGame";
import { useHud } from "../../src/hud/hudStore";
import { SocketTrait } from "../../src/juice/stations";
import { GrowRing } from "../../src/views/ChainViews";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useEntity: vi.fn(),
    preloadSound: vi.fn(),
}));
vi.mock("@react-three/drei", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/drei")>()),
    Html: ({ children }: PropsWithChildren) => children,
}));

it("hides the harvest countdown only while its own tree is selected", () => {
    const world = createGameWorld(game);
    const tree = spawn(requireAuthority(world), {
        traits: [
            SocketTrait({
                socket: 0,
                planted: true,
                growStartedAtSeconds: readUnixSeconds(world),
            }),
        ],
    });
    vi.mocked(useEntity).mockReturnValue(tree);
    const view = render(
        <WorldProvider world={world}>
            <GrowRing />
        </WorldProvider>,
    );
    const { select } = useHud.getState();
    const countdown = () => screen.queryByLabelText(/Bears in/);
    try {
        expect(countdown()).not.toBeNull();
        act(() => select({ kind: TapKind.Socket, index: 0 }));
        expect(countdown()).toBeNull();
        act(() => select({ kind: TapKind.Socket, index: 1 }));
        expect(countdown()).not.toBeNull();
        act(() => select({ kind: TapKind.Press, index: 0 }));
        expect(countdown()).not.toBeNull();
    } finally {
        view.unmount();
        select(null);
        world.destroy();
    }
});
