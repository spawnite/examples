// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import { useSettings } from "@spawnite/engine";
import type { Camera2DProps } from "@spawnite/engine/2d";
import { createGameWorld, defineGame } from "@spawnite/engine/core";
import { FarmCamera } from "../../src/farm/FarmCamera";
import { HayknotVariant, hayknotVariants } from "../../src/combat/hayknots";

/** The world the camera's tests mount it in, which writes. */
type GameWorld = ReturnType<typeof createGameWorld>;

//  The props each render hands the camera, newest last.
const framings: Camera2DProps[] = [];
vi.mock("@spawnite/engine/2d", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/2d")>()),
    Camera2D: (props: Camera2DProps) => {
        framings.push(props);
        return null;
    },
}));

//  The enemies standing on the map, as the camera's query reads them,
//  and the world its press claim registers on.
let standing: object[] = [];
const createFarmWorld = () =>
    createGameWorld(defineGame({ name: "farm", start: "farm" }));
let world: GameWorld = createFarmWorld();
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useQuery: () => standing,
    useWorld: () => world,
}));

/** A phone's screen held upright or wide, or a tablet's when not
 *  `isNarrow`, with `enemies` standing on its map. */
function stubScreen({ isUpright = true, isNarrow = true, enemies = 0 } = {}) {
    let matches = isUpright;
    standing = Array.from({ length: enemies }, () => ({}));
    const listeners = new Set<() => void>();
    world.destroy();
    world = createFarmWorld();
    vi.stubGlobal("matchMedia", (query: string) => ({
        get matches() {
            return (
                query === "(orientation: portrait) and (max-width: 639px)" &&
                matches &&
                isNarrow
            );
        },
        addEventListener: (_type: string, listener: () => void) =>
            listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) =>
            listeners.delete(listener),
    }));
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "performance"] });
    onTestFinished(() => {
        framings.length = 0;
        standing = [];
        vi.useRealTimers();
        vi.unstubAllGlobals();
        useSettings.setState({ reducedMotion: null });
    });
    const view = render(<FarmCamera />);
    onTestFinished(view.unmount);
    return {
        turn() {
            matches = !matches;
            act(() => listeners.forEach((listener) => listener()));
        },
        setEnemies(count: number) {
            standing = Array.from({ length: count }, () => ({}));
            view.rerender(<FarmCamera />);
        },
        wait(seconds: number) {
            act(() => {
                vi.advanceTimersByTime(seconds * 1000);
            });
        },
    };
}

const shown = () => framings.at(-1)?.referenceHeight;

it("frames a wide screen as before, with or without enemies", () => {
    const screen = stubScreen({ isUpright: false, enemies: 1 });
    expect(framings.at(-1)).toMatchObject({ referenceHeight: 239, zoom: 1.5 });

    screen.setEnemies(0);
    screen.wait(2);

    expect(shown()).toBe(239);
});

it("frames an upright screen as before while an enemy stands", () => {
    stubScreen({ enemies: 1 });

    expect(shown()).toBe(239);
});

it("frames an upright tablet as before where no enemy stands", () => {
    stubScreen({ isNarrow: false });

    expect(shown()).toBe(239);
});

it("keeps the snap pea's reach and pod in view upright in a fight", () => {
    stubScreen({ enemies: 1 });
    const { referenceHeight = 0, zoom = 1 } = framings.at(-1) ?? {};
    const peaReach = hayknotVariants[HayknotVariant.SnapPea].reach;

    //  The width below holds for the default fit alone.
    expect(framings.at(-1)?.fit).toBeUndefined();

    //  The reference spans the upright screen's width at 16 texels a
    //  metre, and the pod stands about 0.4 m past its middle.
    const halfWidth = referenceHeight / 16 / zoom / 2;

    expect(halfWidth).toBeGreaterThanOrEqual(peaReach + 0.4);
});

it("opens a map with no enemy larger upright, at once", () => {
    stubScreen();

    expect(framings[0]?.referenceHeight).toBe(163);
});

it("eases larger over 1.5 s as the last enemy falls, keeping the zoom", () => {
    const screen = stubScreen({ enemies: 1 });
    const { zoom } = framings.at(-1) ?? {};

    screen.setEnemies(0);
    screen.wait(0.75);
    const halfway = shown() ?? 0;
    screen.wait(0.8);

    expect(halfway).toBeLessThan(239);
    expect(halfway).toBeGreaterThan(163);
    expect(shown()).toBe(163);
    //  A changed zoom prop would start the player's pinch again.
    expect(framings.every((framing) => framing.zoom === zoom)).toBe(true);
});

it("jumps larger at once while motion is reduced", () => {
    const screen = stubScreen({ enemies: 1 });
    useSettings.setState({ reducedMotion: true });

    screen.setEnemies(0);

    expect(shown()).toBe(163);
});

it("goes back to the fight's framing at once as an enemy comes back", () => {
    const screen = stubScreen();

    screen.setEnemies(1);

    expect(shown()).toBe(239);
});

it("turns to the other framing, leaving the zoom prop and so the pinch", () => {
    const screen = stubScreen({ isUpright: false });
    const { zoom } = framings.at(-1) ?? {};

    screen.turn();
    screen.wait(1.6);
    const upright = shown();
    screen.turn();

    expect(upright).toBe(163);
    expect(shown()).toBe(239);
    expect(framings.every((framing) => framing.zoom === zoom)).toBe(true);
});
