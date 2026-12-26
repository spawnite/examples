// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import { useSettings } from "@spawnite/engine";
import {
    Camera2DTrait,
    type Camera2DLayout,
    type Camera2DProps,
} from "@spawnite/engine/2d";
import {
    createGameWorld,
    defineGame,
    DownedTrait,
    type World,
} from "@spawnite/engine/core";

import { FarmCamera, measureFightFocusSouth } from "../../src/farm/FarmCamera";
import {
    HayknotTrait,
    HayknotVariant,
    hayknotVariants,
} from "../../src/combat/hayknots";
import { farmCameraPitch } from "../../src/farm/prompt";

/** The world the fixture spawns into, which writes. */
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
//  and the world its fight reads run on, read again on each render.
let standing: object[] = [];
const createFarmWorld = () =>
    createGameWorld(defineGame({ name: "farm", start: "farm" }));
let world: GameWorld = createFarmWorld();
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useQuery: () => standing,
    useWorld: () => world,
    useWorldRead: <Value,>(read: (world: World) => Value) => read(world),
}));

/** A phone's screen held upright or wide, or a tablet's when not
 *  `isNarrow`, with `enemies` standing on its map. */
function stubScreen({ isUpright = true, isNarrow = true, enemies = 0 } = {}) {
    let matches = isUpright;
    standing = Array.from({ length: enemies }, () => ({}));
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
        get matches() {
            if (!isNarrow) return false;
            if (query === "(orientation: portrait) and (max-width: 639px)")
                return matches;
            //  A phone held sideways: its short side under the HUD's line.
            return (
                query === "(orientation: landscape) and (max-height: 639px)" &&
                !matches
            );
        },
        addEventListener: (_type: string, listener: () => void) =>
            listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) =>
            listeners.delete(listener),
    }));
    world.destroy();
    world = createFarmWorld();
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
        redraw() {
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
    act(() => {
        useSettings.setState({ reducedMotion: true });
    });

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

//  Screen up is north on the ground plane, so a focus south of the farmer
//  draws the farmer above the frame's middle.
const focusUp = () => framings.at(-1)?.offset?.[1] ?? 0;

//  The farm's fit spans its 239 texels across the screen's short side,
//  at 16 a metre and the zoom.
const viewHeight = (zoom: number, width: number, height: number) =>
    (239 * height) / (Math.min(width, height) * zoom * 16);

/** A Camera2D whose frame shows `metres` up the screen at the farm's
 *  pitch, and the hayknots each of `knots` makes. */
function stageFight(
    world: GameWorld,
    metres: number,
    knots: {
        variant?: HayknotVariant;
        isNoticing: boolean;
        isDown?: boolean;
    }[],
) {
    const layout = { frameHeight: metres * 16 } as Camera2DLayout;
    world.spawn(
        Camera2DTrait({
            layout,
            pixelsPerMetre: 16,
            livePitch: farmCameraPitch,
        }),
    );
    return knots.map(
        ({ variant = HayknotVariant.SnapPea, isNoticing, isDown }) =>
            isDown
                ? world.spawn(
                      HayknotTrait({ variant, isNoticing }),
                      DownedTrait,
                  )
                : world.spawn(HayknotTrait({ variant, isNoticing })),
    );
}

it("frames the farmer on the middle while no enemy is awake, though one stands", () => {
    const screen = stubScreen({
        isUpright: false,
        isNarrow: false,
        enemies: 3,
    });
    //  One standing that has not noticed, the dummy, which never wakes,
    //  and one that noticed and fell.
    stageFight(world, 6, [
        { isNoticing: false },
        { variant: HayknotVariant.Dummy, isNoticing: true },
        { isNoticing: true, isDown: true },
    ]);
    screen.redraw();

    expect(focusUp()).toBe(0);
});

it("frames the farmer above the middle while an enemy is awake, and back", () => {
    const screen = stubScreen({
        isUpright: false,
        isNarrow: false,
        enemies: 1,
    });
    const [pea] = stageFight(world, 6, [{ isNoticing: true }]);
    screen.redraw();
    const awake = focusUp();
    //  A tap still walks while shifted: the engine reads its ground point
    //  through the camera as it stands, as useClickToWalk's test checks.
    const { clickToWalk } = framings.at(-1) ?? {};
    pea?.destroy();
    screen.redraw();

    expect(awake).toBeCloseTo(
        -measureFightFocusSouth({
            viewHeight: 6,
            screenHeight: window.innerHeight,
            pitch: farmCameraPitch,
        }),
        1,
    );
    expect(awake).toBeLessThan(0);
    expect(clickToWalk).toBe(true);
    expect(focusUp()).toBe(0);
});

it.each([
    //  Width, height, zoom, metres south.
    [1280, 720, 0.71, 0],
    [1280, 720, 1.5, 1.55],
    [1280, 720, 2.5, 3.39],
    [960, 540, 1.5, 2.18],
    [960, 540, 2.5, 3.8],
    [390, 844, 1.5, 0],
    [390, 844, 2.5, 0],
    [844, 390, 0.71, 0],
    [844, 390, 1.5, 3.24],
    [844, 390, 2.5, 4.47],
])(
    "shifts a %i x %i screen's fight at zoom %f by %f m",
    (width, height, zoom, south) => {
        const shift = measureFightFocusSouth({
            viewHeight: viewHeight(zoom, width, height),
            screenHeight: height,
            pitch: farmCameraPitch,
        });

        expect(shift).toBeCloseTo(south, 1);
    },
);
