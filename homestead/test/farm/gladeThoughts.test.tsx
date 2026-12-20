// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { PerspectiveCamera } from "three";
import { expect, onTestFinished, vi } from "vitest";
import { Slot, WorldProvider, type PanelProps } from "@spawnite/engine";
import {
    requireAuthority,
    sendCommand,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { GladeThought, isLowInFrame } from "../../src/farm/GladeThought";
import { gladeThoughts } from "../../src/farm/gladeThoughts";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import {
    GuideMoment,
    isMomentDone,
    isMomentWaiting,
} from "../../src/farm/moments";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld, openResumedFarm, readRecord } from "./farmyard";
import { OnPage } from "./onPage";

//  The glade's thoughts: one line at the bottom as each step starts, once
//  a farm, and none for a step a loaded save has already passed.

//  The HUD layer lives in the canvas; on the test's own page the thought
//  draws in place, and the scene's own copy stays in its HUD.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { use } = await import("react");
    const { OnPage } = await import("./onPage");
    return {
        ...engine,
        Hud: (props: Pick<PanelProps, "children">) =>
            use(OnPage) ? <>{props.children}</> : <engine.Hud {...props} />,
        Panel: (props: PanelProps) =>
            use(OnPage) ? (
                <section data-slot={props.slot}>{props.children}</section>
            ) : (
                <engine.Panel {...props} />
            ),
    };
});

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 60_000;

const wakeLine = gladeThoughts[GuideMoment.ThoughtWake];
const benchLine = gladeThoughts[GuideMoment.ThoughtCraftWeapon];

/** A new farm's glade at `step`, as a player wakes on it, past the title
 *  and the movement controls the thoughts wait for, with the thought's
 *  view drawn over its world. */
async function openGlade(scene: Scene, step = GuideStep.PullAxe) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    setTrait(authority, world, GuideTrait, { step });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    await act(async () => {
        for (const moment of [GuideMoment.Title, GuideMoment.Run])
            void sendCommand(farm.world, farmPlugin.commands.endCue, {
                moment,
            });
    });
    stepSeconds(farm, 0.2);
    await act(async () => undefined);
    drawThought(farm.world);
    return { farm, session };
}

/** Draws the thought over `world`. */
function drawThought(
    world: Parameters<typeof WorldProvider>[0]["world"],
    isGoalLow = false,
) {
    const view = render(
        <OnPage value>
            <WorldProvider world={world}>
                <GladeThought isGoalLow={isGoalLow} />
            </WorldProvider>
        </OnPage>,
    );
    onTestFinished(view.unmount);
}

it("says the waking line on a new glade", { timeout }, async ({ scene }) => {
    const { farm } = await openGlade(scene);

    expect(isMomentWaiting(farm.world, GuideMoment.ThoughtWake)).toBe(true);
    expect(screen.getByText(wakeLine)).toBeDefined();
});

it(
    "says a line once: a click ends it, and a reload says it no more",
    { timeout },
    async ({ scene }) => {
        const { farm, session } = await openGlade(scene);
        act(() => {
            fireEvent.pointerDown(window);
        });
        stepSeconds(farm, 0.2);
        await act(async () => undefined);
        const isGoneAtClick = screen.queryByText(wakeLine) === null;
        const record = readRecord(session);
        await farm.unmount();

        const back = await openResumedFarm(scene, record);
        drawThought(back.farm.world);
        stepSeconds(back.farm, 0.5);
        await act(async () => undefined);

        expect(isGoneAtClick).toBe(true);
        expect(isMomentDone(back.farm.world, GuideMoment.ThoughtWake)).toBe(
            true,
        );
        expect(screen.queryByText(wakeLine)).toBeNull();
    },
);

it(
    "says only the bench's line on a glade past the oaks",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGlade(scene, GuideStep.CraftWeapon);

        expect(screen.getByText(benchLine)).toBeDefined();
        expect(screen.queryByText(wakeLine)).toBeNull();
        for (const moment of [
            GuideMoment.ThoughtWake,
            GuideMoment.ThoughtNearAxe,
            GuideMoment.ThoughtFellOaks,
        ])
            expect(isMomentWaiting(farm.world, moment)).toBe(false);
    },
);

//  The dummy the sword lesson asks for stands south of the bench, at the
//  frame's bottom edge, where the line stood across its body.
it(
    "moves the line to the top while the goal stands low in the frame",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGlade(scene, GuideStep.CraftWeapon);
        const atBottom = screen.getByText(benchLine).closest("section");
        expect(atBottom?.dataset.slot).toBe(Slot.Bottom);
        drawThought(farm.world, true);

        const lines = screen.getAllByText(benchLine);
        expect(lines.at(-1)?.closest("section")?.dataset.slot).toBe(Slot.Top);
    },
);

//  A walk from the bench toward the dummy lifts it out of the bottom fifth
//  within the line's five seconds, and the line jumped down across it.
it(
    "keeps the line on the side it grew in on while it stands",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGlade(scene, GuideStep.CraftWeapon);
        const thought = (isGoalLow: boolean) => (
            <OnPage value>
                <WorldProvider world={farm.world}>
                    <GladeThought isGoalLow={isGoalLow} />
                </WorldProvider>
            </OnPage>
        );
        const view = render(thought(true));
        onTestFinished(view.unmount);
        const readSlot = () =>
            within(view.container).getByText(benchLine).closest("section")
                ?.dataset.slot;
        expect(readSlot()).toBe(Slot.Top);

        stepSeconds(farm, 1);
        await act(async () => undefined);
        view.rerender(thought(false));

        expect(readSlot()).toBe(Slot.Top);
    },
);

it("reads a point as low in the frame in the frame's bottom fifth alone", () => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100);
    camera.position.set(0, 10, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const lowest = Math.tan((25 * Math.PI) / 180);
    //  Straight under the frame's middle, toward its bottom edge.
    const below = (share: number): [number, number, number] => {
        const angle = Math.PI / 4 + Math.atan(lowest * share);
        return [0, 0, 10 - 10 / Math.tan(angle)];
    };

    expect(isLowInFrame(camera, [0, 0, 0])).toBe(false);
    expect(isLowInFrame(camera, below(0.5))).toBe(false);
    expect(isLowInFrame(camera, below(0.7))).toBe(true);
    expect(isLowInFrame(camera, below(1.2))).toBe(true);
    //  Past the frame's side, or behind the camera, it stands in no band.
    const [, , z] = below(0.7);
    expect(isLowInFrame(camera, [30, 0, z])).toBe(false);
    expect(isLowInFrame(camera, [0, 0, 30])).toBe(false);
});
