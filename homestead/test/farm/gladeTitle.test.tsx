// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { holdInput, WorldProvider, type PanelProps } from "@spawnite/engine";
import {
    requireAuthority,
    sendCommand,
    setTrait,
    stepSeconds,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { GladeThought } from "../../src/farm/GladeThought";
import { GladeTitle } from "../../src/farm/GladeTitle";
import { gladeThoughts, gladeTitle } from "../../src/farm/gladeThoughts";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import {
    GuideMoment,
    isMomentDone,
    isMomentWaiting,
} from "../../src/farm/moments";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld, openResumedFarm, readRecord } from "./farmyard";
import { OnPage } from "./onPage";

//  The title card on a new glade: the game's name and its one line, for
//  its seconds or until the first move, once a farm, with the waking
//  thought after it.

//  The HUD layer lives in the canvas; on the test's own page the card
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
                <section>{props.children}</section>
            ) : (
                <engine.Panel {...props} />
            ),
    };
});

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 60_000;

const wakeLine = gladeThoughts[GuideMoment.ThoughtWake];

/** Draws the title and the thoughts over `world`. */
function drawOpening(world: World) {
    const view = render(
        <OnPage value>
            <WorldProvider world={world}>
                <GladeTitle />
                <GladeThought />
            </WorldProvider>
        </OnPage>,
    );
    onTestFinished(view.unmount);
    return view;
}

/** A new farm's glade, as a new player wakes on it. */
async function openNewGlade(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const view = drawOpening(farm.world);
    return { farm, session, view };
}

type Farm = Parameters<typeof stepSeconds>[0];

/** Steps `seconds` of game time and lets the views catch up. */
async function wait(farm: Farm, seconds: number) {
    stepSeconds(farm, seconds);
    await act(async () => undefined);
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

const isTitleShown = () =>
    screen.queryByText(gladeTitle.name) !== null &&
    screen.queryByText(gladeTitle.line) !== null;

it("shows the title on a new glade", { timeout }, async ({ scene }) => {
    const { farm } = await openNewGlade(scene);

    expect(isMomentWaiting(farm.world, GuideMoment.Title)).toBe(true);
    expect(isTitleShown()).toBe(true);
});

it("leaves after its seconds", { timeout }, async ({ scene }) => {
    const { farm } = await openNewGlade(scene);
    await wait(farm, gladeTitle.seconds - 1);
    const isShownBefore = isTitleShown();

    await wait(farm, 1.2);
    await waitFor(() => expect(isTitleShown()).toBe(false));

    expect(isShownBefore).toBe(true);
    expect(isMomentDone(farm.world, GuideMoment.Title)).toBe(true);
});

it("leaves at the first move", { timeout }, async ({ scene }) => {
    const { farm } = await openNewGlade(scene);

    holdInput(farm, characters.inputs.move, { x: 0, y: 1 });
    await wait(farm, 0.2);
    await waitFor(() => expect(isTitleShown()).toBe(false));

    expect(isMomentDone(farm.world, GuideMoment.Title)).toBe(true);
});

it("shows no title on a resumed farm", { timeout }, async ({ scene }) => {
    const { farm, session } = await openNewGlade(scene);
    await wait(farm, gladeTitle.seconds + 0.5);
    const record = readRecord(session);
    await farm.unmount();

    const back = await openResumedFarm(scene, record);
    drawOpening(back.farm.world);
    await wait(back.farm, 0.5);

    expect(isMomentWaiting(back.farm.world, GuideMoment.Title)).toBe(false);
    expect(isTitleShown()).toBe(false);
});

it(
    "shows no title on a farm saved while it stood",
    { timeout },
    async ({ scene }) => {
        const { farm, session, view } = await openNewGlade(scene);
        await wait(farm, 1);
        const isShownAtSave = isTitleShown();
        const record = readRecord(session);
        view.unmount();
        await farm.unmount();

        const back = await openResumedFarm(scene, record);
        drawOpening(back.farm.world);
        await wait(back.farm, 0.5);

        expect(isShownAtSave).toBe(true);
        expect(isMomentWaiting(back.farm.world, GuideMoment.Title)).toBe(false);
        expect(isTitleShown()).toBe(false);
    },
);

it(
    "holds the waking thought until the title and the controls have left",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openNewGlade(scene);
        const isThoughtUnderTitle = screen.queryByText(wakeLine) !== null;
        await wait(farm, gladeTitle.seconds + 0.5);
        const isThoughtUnderControls = screen.queryByText(wakeLine) !== null;

        await act(async () => {
            void sendCommand(farm.world, farmPlugin.commands.endCue, {
                moment: GuideMoment.Run,
            });
        });
        await wait(farm, 0.2);

        expect(isThoughtUnderTitle).toBe(false);
        expect(isThoughtUnderControls).toBe(false);
        expect(screen.getByText(wakeLine)).toBeDefined();
    },
);
