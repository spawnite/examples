// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { readPlayerId } from "@spawnite/engine/core";
import { drainEvents } from "@spawnite/engine/testing";
import {
    DeepLine,
    deepLineSeconds,
    deepLines,
    bowlLineSeconds,
    DeepSide,
    depthLines,
    depthLineSeconds,
    depthRestSeconds,
    firstDeepLines,
    firstDeepSeconds,
    swellRestSeconds,
} from "../../src/deep/DeepLine";
import { Lesson } from "../../src/hud/lessons";
import { noteTaughtLesson } from "../../src/hud/placeTitle";
import { lessonResendMs } from "../../src/hud/lessonMarks";
import { useShownLesson } from "../../src/hud/shownLesson";
import { Band, type DeepBand } from "../../src/gathering/bands";
import { deepEntry } from "@spawnite/assets/sounds";
import { openDeep, type DeepScene } from "./scene";

//  The HUD's line on crossing the line: the Deep's name on each crossing
//  in, the bowl's on each crossing out, each for a few seconds, and
//  nothing while the player stays on one side. The HUD layer lives in the
//  canvas; here it draws in place.
const played = vi.hoisted(() => [] as string[]);
//  The lesson marks the page sends, and whether the link keeps them.
const marks = vi.hoisted(() => ({ sent: [] as string[], isLinked: true }));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        playSound: (url: string) => {
            played.push(url);
        },
        sendCommand: async (
            _world: unknown,
            _command: unknown,
            payload: { lesson: string },
        ) => {
            marks.sent.push(payload.lesson);
            return {
                status: marks.isLinked
                    ? engine.CommandStatus.Accepted
                    : engine.CommandStatus.Unknown,
            };
        },
        Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
        Panel: ({ children }: { children?: ReactNode }) => (
            <div>{children}</div>
        ),
    };
});

//  The meadow is 100 m across, short of the forest edge's line, so its west
//  half stands in as the Deep, Deep 2 from 30 m west, Deep 3 from 40 m and
//  Deep 4 from 45 m;
//  test/gathering/bands.test.ts reads the real bands.
vi.mock("../../src/gathering/bands", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/gathering/bands")>()),
    readBand: (x: number) =>
        x < -45 ? 4 : x < -40 ? 3 : x < -30 ? 2 : x < 0 ? 1 : 0,
}));

//  The meadow mounted in jsdom takes seconds on a cold worker, and the
//  longer title holds step more physics ticks.
const timeout = 60_000;

//  A short move apart, as a walk or the PvP mark's hold of a marked
//  player outside a light moves a character across the line.
const inDeep: [number, number] = [-1, 0];
const inBowl: [number, number] = [1, 0];
const inDeep2: [number, number] = [-31, 0];
const inDeep3: [number, number] = [-41, 0];
const inDeep4: [number, number] = [-46, 0];

/** Steps `deepScene` and hands its events to the page's views. */
function step(deepScene: DeepScene, seconds: number) {
    act(() => {
        deepScene.step(seconds);
        drainEvents(deepScene.world);
    });
}

/** `deepScene` with the line drawn over its page, for a player shown the
 *  Deep's first lines already unless `isNewcomer`. */
function mountLine(deepScene: DeepScene, isNewcomer = false) {
    if (!isNewcomer) noteTaughtLesson(deepScene.world, Lesson.Deep);
    const view = render(
        <WorldProvider world={deepScene.world}>
            <DeepLine />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

/** Whether the line names `side` now. */
function isNamed(view: ReturnType<typeof render>, side: DeepSide) {
    return view.queryByText(deepLines[side].title) !== null;
}

/** Whether the line names the depth `band` now. */
function isDepthNamed(view: ReturnType<typeof render>, band: DeepBand) {
    return view.queryByText(depthLines[band].title) !== null;
}

describe("the Deep's line", () => {
    it(
        "adds what the Deep is and how a camp is cleared on a player's first crossing in, long enough to read twice, and marks it taught",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            const view = mountLine(deepScene, true);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            moveTo(inDeep);
            expect(isNamed(view, DeepSide.Deep)).toBe(true);
            for (const line of firstDeepLines)
                expect(view.queryByText(line)).not.toBeNull();
            step(deepScene, deepLineSeconds + 1);
            expect(view.queryByText(firstDeepLines[1])).not.toBeNull();
            step(deepScene, firstDeepSeconds - deepLineSeconds - 1);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);

            //  The next crossing in is the short title alone.
            moveTo(inBowl);
            step(deepScene, bowlLineSeconds);
            moveTo(inDeep);
            expect(isNamed(view, DeepSide.Deep)).toBe(true);
            expect(view.queryByText(firstDeepLines[0])).toBeNull();
        },
    );

    it(
        "sends the first entry's lesson mark again until the link keeps it",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            const view = mountLine(deepScene, true);
            marks.sent = [];
            marks.isLinked = false;
            onTestFinished(() => {
                marks.isLinked = true;
                vi.useRealTimers();
            });
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            step(deepScene, 0.2);
            act(() => deepScene.moveTo(ada.character, ...inDeep));
            step(deepScene, 0.1);
            expect(view.queryByText(firstDeepLines[0])).not.toBeNull();
            await act(() => vi.advanceTimersByTimeAsync(0));
            expect(marks.sent).toEqual([Lesson.Deep]);
            //  The link lost it: sent again.
            await act(() => vi.advanceTimersByTimeAsync(lessonResendMs));
            expect(marks.sent).toEqual([Lesson.Deep, Lesson.Deep]);
            //  Kept: no more.
            marks.isLinked = true;
            await act(() => vi.advanceTimersByTimeAsync(lessonResendMs));
            await act(() => vi.advanceTimersByTimeAsync(lessonResendMs * 2));
            expect(marks.sent).toHaveLength(3);
        },
    );

    it(
        "drops a title still showing when a respawn stands the player somewhere new",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            deepScene.plant(30, 10, readPlayerId(ada.player));
            const view = mountLine(deepScene);
            step(deepScene, 0.2);
            act(() => deepScene.moveTo(ada.character, ...inDeep));
            step(deepScene, 0.5);
            expect(isNamed(view, DeepSide.Deep)).toBe(true);
            act(() => deepScene.knockOut(ada.character));
            act(() => void deepScene.ask(ada.player, "giveUp"));
            step(deepScene, 0.2);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
            expect(isNamed(view, DeepSide.Bowl)).toBe(false);
        },
    );

    it(
        "fades a title a hold hid back in where its clock stands, not from its start",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            const view = mountLine(deepScene);
            onTestFinished(() => useShownLesson.setState({ lesson: null }));
            step(deepScene, 0.2);
            act(() => deepScene.moveTo(ada.character, ...inDeep));
            step(deepScene, 0.1);
            const readDelay = () =>
                view.container
                    .querySelector<HTMLElement>("[data-place-title]")
                    ?.style.getPropertyValue("--ll-place-delay");
            //  Shown at once: at most the step's few ticks in.
            expect(Number.parseFloat(readDelay() ?? "")).toBeGreaterThan(-1);
            act(() => useShownLesson.setState({ lesson: Lesson.Crouch }));
            step(deepScene, 1.5);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
            act(() => useShownLesson.setState({ lesson: null }));
            step(deepScene, 0.1);
            const delay = Number.parseFloat(readDelay() ?? "");
            expect(delay).toBeLessThan(-1.5);
            expect(delay).toBeGreaterThan(-deepLineSeconds);
        },
    );

    it(
        "waits while a lesson holds the top of the screen, then shows for its whole seconds",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            const view = mountLine(deepScene);
            onTestFinished(() => useShownLesson.setState({ lesson: null }));
            step(deepScene, 0.2);
            act(() => useShownLesson.setState({ lesson: Lesson.Crouch }));
            act(() => deepScene.moveTo(ada.character, ...inDeep));
            step(deepScene, 2);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
            act(() => useShownLesson.setState({ lesson: null }));
            step(deepScene, 0.1);
            expect(isNamed(view, DeepSide.Deep)).toBe(true);
            step(deepScene, deepLineSeconds - 0.5);
            expect(isNamed(view, DeepSide.Deep)).toBe(true);
            step(deepScene, 0.5);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
        },
    );

    it(
        "names the Deep on each crossing in and the bowl on each crossing out, for a few seconds",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            const view = mountLine(deepScene);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            //  The page's first read names nothing: a player who spawns
            //  on either side has crossed nothing.
            expect(view.queryByText(deepLines[DeepSide.Deep].title)).toBeNull();
            expect(view.queryByText(deepLines[DeepSide.Bowl].title)).toBeNull();

            moveTo(inDeep);
            expect(
                view.queryByText(deepLines[DeepSide.Deep].title),
            ).not.toBeNull();
            expect(
                view.queryByText(deepLines[DeepSide.Deep].line),
            ).not.toBeNull();
            step(deepScene, deepLineSeconds);
            expect(view.queryByText(deepLines[DeepSide.Deep].title)).toBeNull();

            moveTo(inBowl);
            expect(
                view.queryByText(deepLines[DeepSide.Bowl].title),
            ).not.toBeNull();
            expect(view.queryByText(deepLines[DeepSide.Deep].title)).toBeNull();
            step(deepScene, bowlLineSeconds);
            expect(view.queryByText(deepLines[DeepSide.Bowl].title)).toBeNull();

            //  Back in: the Deep's name once more, the bowl's gone at once.
            moveTo(inDeep);
            expect(
                view.queryByText(deepLines[DeepSide.Deep].title),
            ).not.toBeNull();
            expect(view.queryByText(deepLines[DeepSide.Bowl].title)).toBeNull();
        },
    );

    it(
        "names each depth on crossing its edge, deeper or back, and an edge once in its rest",
        { timeout },
        async () => {
            played.length = 0;
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            const view = mountLine(deepScene);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            moveTo(inDeep);
            //  The line in names the Deep, not its first depth.
            expect(isNamed(view, DeepSide.Deep)).toBe(true);
            expect(isDepthNamed(view, Band.First)).toBe(false);
            step(deepScene, deepLineSeconds);

            moveTo(inDeep2);
            expect(isDepthNamed(view, Band.Second)).toBe(true);
            //  Its name alone.
            expect(
                view.getByRole("status").querySelector(".ll-place-line"),
            ).toBeNull();
            //  A depth's edge plays no swell: the beds turn there.
            expect(played).toEqual([deepEntry]);
            step(deepScene, depthLineSeconds);
            expect(isDepthNamed(view, Band.Second)).toBe(false);

            //  Back over the same edge after its rest names the depth
            //  reached.
            step(deepScene, depthRestSeconds);
            moveTo(inDeep);
            expect(isDepthNamed(view, Band.First)).toBe(true);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
        },
    );

    it(
        "takes a depth's name down at once on a step straight back over its edge, and names the next edge's depth",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inDeep);
            const view = mountLine(deepScene);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            moveTo(inDeep2);
            expect(isDepthNamed(view, Band.Second)).toBe(true);
            //  A second later, back over the same edge: inside its rest, so
            //  no name, and the stale "Deep 2" goes.
            step(deepScene, 1);
            moveTo(inDeep);
            expect(isDepthNamed(view, Band.First)).toBe(false);
            expect(isDepthNamed(view, Band.Second)).toBe(false);
            //  And in again a second later: still the edge's rest.
            step(deepScene, 1);
            moveTo(inDeep2);
            expect(isDepthNamed(view, Band.Second)).toBe(false);
            //  The next edge keeps a rest of its own.
            moveTo(inDeep3);
            expect(isDepthNamed(view, Band.Third)).toBe(true);
        },
    );

    it(
        "names no depth on a jump past a depth, takes a shown one down, and names the next step's",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inDeep);
            const view = mountLine(deepScene);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            //  Deep 1 to Deep 3 in one move, as a teleport makes: no edge
            //  was walked, so no name.
            moveTo(inDeep3);
            expect(isDepthNamed(view, Band.Third)).toBe(false);
            //  A walk back over the edge it skipped names the depth.
            moveTo(inDeep2);
            expect(isDepthNamed(view, Band.Second)).toBe(true);
            //  A jump past a depth takes the shown name down and names
            //  none.
            moveTo(inDeep4);
            expect(isDepthNamed(view, Band.Second)).toBe(false);
            expect(isDepthNamed(view, Band.Fourth)).toBe(false);
            //  A walk over the next edge names its depth.
            moveTo(inDeep3);
            expect(isDepthNamed(view, Band.Third)).toBe(true);
        },
    );

    it(
        "names no depth on a jump toward the bowl, and names each depth walked after",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inDeep4);
            const view = mountLine(deepScene);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            moveTo(inDeep3);
            expect(isDepthNamed(view, Band.Third)).toBe(true);
            //  Deep 3 to Deep 1 in one move: the shown name goes, and no
            //  name comes.
            moveTo(inDeep);
            expect(isDepthNamed(view, Band.Third)).toBe(false);
            expect(isDepthNamed(view, Band.First)).toBe(false);
            //  Walking back out names each depth reached.
            moveTo(inDeep2);
            expect(isDepthNamed(view, Band.Second)).toBe(true);
            moveTo(inDeep3);
            expect(isDepthNamed(view, Band.Third)).toBe(true);
        },
    );

    it(
        "names no depth for a character spawned past a depth's edge",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            deepScene.join("ada", ...inDeep2);
            const view = mountLine(deepScene);
            step(deepScene, 0.2);
            expect(isDepthNamed(view, Band.Second)).toBe(false);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
        },
    );

    it(
        "plays the Deep's swell on a crossing in, at most once in its rest",
        { timeout },
        async () => {
            played.length = 0;
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inDeep);
            mountLine(deepScene);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            //  A spawn past the line crosses nothing.
            expect(played).toEqual([]);
            moveTo(inBowl);
            step(deepScene, 0.2);
            expect(played).toEqual([]);
            moveTo(inDeep);
            step(deepScene, 0.2);
            expect(played).toEqual([deepEntry]);
            //  Out and straight back in: no second swell inside the rest.
            moveTo(inBowl);
            step(deepScene, 0.2);
            moveTo(inDeep);
            step(deepScene, 0.2);
            expect(played).toEqual([deepEntry]);
            moveTo(inBowl);
            step(deepScene, swellRestSeconds);
            moveTo(inDeep);
            step(deepScene, 0.2);
            expect(played).toEqual([deepEntry, deepEntry]);
        },
    );

    it(
        "names nothing for a character spawned in the bowl after one seen in the Deep left",
        { timeout },
        async () => {
            played.length = 0;
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inDeep);
            const view = mountLine(deepScene);
            step(deepScene, 0.2);
            act(() => deepScene.leave(ada.player));
            act(() => void deepScene.join("bo", ...inBowl));
            step(deepScene, 0.2);
            expect(isNamed(view, DeepSide.Bowl)).toBe(false);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
        },
    );

    it(
        "plays no swell for a character spawned in the Deep after one seen in the bowl left",
        { timeout },
        async () => {
            played.length = 0;
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            const view = mountLine(deepScene);
            step(deepScene, 0.2);
            act(() => deepScene.leave(ada.player));
            act(() => void deepScene.join("bo", ...inDeep));
            step(deepScene, 0.2);
            expect(played).toEqual([]);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
        },
    );

    it(
        "names nothing as a knockout stands the player at home across the line, and names each crossing after",
        { timeout },
        async () => {
            played.length = 0;
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            deepScene.plant(30, 10, readPlayerId(ada.player));
            const view = mountLine(deepScene);
            const moveTo = (at: [number, number]) =>
                act(() => deepScene.moveTo(ada.character, ...at));
            step(deepScene, 0.2);
            moveTo(inDeep);
            expect(played).toEqual([deepEntry]);
            step(deepScene, deepLineSeconds);
            act(() => deepScene.knockOut(ada.character));
            act(() => void deepScene.ask(ada.player, "giveUp"));
            step(deepScene, 0.2);
            expect(isNamed(view, DeepSide.Bowl)).toBe(false);

            //  The next life's crossings, past the swell's rest, from the
            //  bowl's side of the line.
            step(deepScene, swellRestSeconds);
            moveTo(inBowl);
            expect(isNamed(view, DeepSide.Bowl)).toBe(false);
            moveTo(inDeep);
            expect(isNamed(view, DeepSide.Deep)).toBe(true);
            expect(played).toEqual([deepEntry, deepEntry]);
            step(deepScene, deepLineSeconds);
            moveTo(inBowl);
            expect(isNamed(view, DeepSide.Bowl)).toBe(true);
        },
    );

    it(
        "plays no swell as a knockout stands the player at a home a few metres past the line",
        { timeout },
        async () => {
            played.length = 0;
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", ...inBowl);
            deepScene.plant(-3, 0, readPlayerId(ada.player));
            const view = mountLine(deepScene);
            step(deepScene, 0.2);
            act(() => deepScene.knockOut(ada.character));
            act(() => void deepScene.ask(ada.player, "giveUp"));
            step(deepScene, 0.2);
            expect(played).toEqual([]);
            expect(isNamed(view, DeepSide.Deep)).toBe(false);
        },
    );

    it("rewords the Deep line without 'by lamp', renames the valley without the health line, and holds long enough to read at a walk", () => {
        expect(deepLines[DeepSide.Deep].line).toBe(
            "Its creatures spot you up close, and hear gunshots from farther off",
        );
        expect(deepLines[DeepSide.Deep].line).not.toMatch(/by lamp/i);
        expect(deepLines[DeepSide.Bowl].title).toBe("The valley");
        expect(deepLines[DeepSide.Bowl].line).toBeUndefined();
        expect(deepLineSeconds).toBeGreaterThanOrEqual(8);
        expect(firstDeepSeconds).toBeGreaterThanOrEqual(15);
    });
});
