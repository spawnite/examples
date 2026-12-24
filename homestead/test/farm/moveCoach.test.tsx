// @vitest-environment jsdom
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, expect, onTestFinished, vi } from "vitest";
import {
    holdInput,
    InputType,
    readGameSeconds,
    Slot,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import {
    requireAuthority,
    sendCommand,
    setTrait,
    stepSeconds,
    teleport,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { create } from "zustand";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import {
    GuideMoment,
    isMomentDone,
    isMomentWaiting,
} from "../../src/farm/moments";
import { findPlayersCharacter } from "../../src/farm/guide";
import { MoveCoach } from "../../src/farm/MoveCoach";
import { moveLesson } from "../../src/farm/moveLesson";
import { Glade } from "../../src/scenes/Glade";
import {
    it,
    loadFarmWorld,
    openResumedFarm,
    readPosition,
    readRecord,
} from "./farmyard";
import { OnPage } from "./onPage";

//  The movement controls on a new glade: up once the title has left, for
//  the device in the player's hand as it changes, over a dim that takes no
//  press, and gone once the player has walked a few steps, for good.

//  ponytail: a game's test cannot set the engine's preferred input, since
//  no entry exports a way to, so the hook the coach reads is stood in for
//  here, and the engine's own prompt inside the pad's stick still reads
//  the keyboard. An export such as `notePreferredInput` in the testing
//  entry lifts it.

//  The HUD layer lives in the canvas; on the test's own page the coach
//  draws in place, and the scene's own copy stays in its HUD.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { use, useRef } = await import("react");
    const { OnPage } = await import("./onPage");
    return {
        ...engine,
        //  A view whose reads come several steps apart, which the engine may
        //  do. A headless run reads after each step.
        useWorldRead: <Value,>(read: (world: World) => Value) => {
            const lastRef = useRef<{ tick: number; value: Value } | null>(null);
            return engine.useWorldRead((world) => {
                const tick = Math.round(engine.readGameSeconds(world) * 60);
                const last = lastRef.current;
                if (last && last.tick !== tick && tick % page.readSteps !== 0)
                    return last.value;
                const value = read(world);
                lastRef.current = { tick, value };
                return value;
            });
        },
        usePreferredInput: () => usePreferredStore((state) => state.inputType),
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

/** How many steps pass between two reads of a view. */
const page = vi.hoisted(() => ({ readSteps: 1 }));
afterEach(() => {
    page.readSteps = 1;
});

/** The input the test puts in the player's hand. */
const usePreferredStore = create<{ inputType: InputType }>(() => ({
    inputType: InputType.KeyboardAndMouse,
}));

/** Puts `inputType` in the player's hand, as a press of it would. */
async function pickUp(inputType: InputType) {
    await act(async () => {
        usePreferredStore.setState({ inputType });
    });
}

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 60_000;

/** The veil that blurs the world behind the coach, found by its mark. */
const findVeil = () => document.querySelector("[data-opening-veil]");

/** Draws the coach over `world`, with a HUD button the dim lies over. */
function drawCoach(world: World, onPress = () => undefined) {
    const view = render(
        <OnPage value>
            <WorldProvider world={world}>
                <button type="button" onClick={onPress}>
                    Attack
                </button>
                <MoveCoach />
            </WorldProvider>
        </OnPage>,
    );
    onTestFinished(view.unmount);
}

async function endTitle(world: World) {
    await act(async () => {
        void sendCommand(world, farmPlugin.commands.endCue, {
            moment: GuideMoment.Title,
        });
    });
}

/** A new farm's glade with the title still standing, as a new player
 *  wakes there. */
async function openNewGlade(scene: Scene) {
    await pickUp(InputType.KeyboardAndMouse);
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    return { farm, session };
}

/** A new farm's glade with its title gone. */
async function openGladeAfterTitle(scene: Scene) {
    const opened = await openNewGlade(scene);
    await endTitle(opened.farm.world);
    stepSeconds(opened.farm, 0.2);
    await act(async () => undefined);
    return opened;
}

type Farm = Parameters<typeof stepSeconds>[0];

/** Stands still past the coach's beat after the title. */
async function waitOutCoach(farm: Farm) {
    stepSeconds(farm, 1.2);
    await act(async () => undefined);
}

/** Holds forward, or back where `forward` is -1, for `seconds`, then
 *  stands still. */
async function walkFor(farm: Farm, seconds: number, forward = 1) {
    holdInput(farm, characters.inputs.move, { x: 0, y: forward });
    stepSeconds(farm, seconds);
    await act(async () => undefined);
    holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
    stepSeconds(farm, 0.3);
    await act(async () => undefined);
}

/** Makes the device's main pointer a finger, or a mouse where `isCoarse`
 *  is false, by the media query jsdom lacks. */
function pointAs(isCoarse: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: isCoarse && query === "(pointer: coarse)",
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
}

/** The HUD slot the element `selector` finds stands in. */
const readSlot = (selector: string) =>
    document.querySelector(selector)?.closest("section")?.dataset.slot;

const readCaps = (selector: string) =>
    [...document.querySelectorAll(selector)].map((cap) => cap.textContent);

it(
    "waits for the title, then shows the controls",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openNewGlade(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);
        const wasUpUnderTheTitle =
            screen.queryByText(moveLesson.label) !== null;

        await endTitle(farm.world);
        await waitOutCoach(farm);

        expect(wasUpUnderTheTitle).toBe(false);
        expect(screen.getByText(moveLesson.label)).toBeDefined();
        expect(findVeil()).not.toBeNull();
    },
);

it(
    "draws one veil from the title through the controls",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openNewGlade(scene);
        drawCoach(farm.world);
        await act(async () => undefined);
        const veilUnderTitle = findVeil();

        await endTitle(farm.world);
        stepSeconds(farm, 0.1);
        await act(async () => undefined);
        const veilInBeat = findVeil();
        await waitOutCoach(farm);

        expect(screen.getByText(moveLesson.label)).toBeDefined();
        expect(veilUnderTitle).not.toBeNull();
        expect(veilInBeat).toBe(veilUnderTitle);
        expect(findVeil()).toBe(veilUnderTitle);
    },
);

it(
    "draws W A S D and the arrows on a keyboard, forward lit",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);

        expect(readCaps("kbd")).toEqual([
            "W",
            "A",
            "S",
            "D",
            "↑",
            "←",
            "↓",
            "→",
        ]);
        expect(readCaps("kbd[data-lit]")).toEqual(["W", "↑"]);
        expect(document.querySelector("[data-coach-knob]")).toBeNull();
    },
);

it(
    "follows the device in hand: the pad's stick, then the touch stick",
    { timeout },
    async ({ scene }) => {
        pointAs(true);
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);

        await pickUp(InputType.Gamepad);
        await waitFor(() => expect(readCaps("kbd[data-lit]")).toEqual([]));
        const padStick = document.querySelector("[data-coach-pad]");

        await pickUp(InputType.Touch);
        await waitFor(() =>
            expect(document.querySelector("[data-coach-pad]")).toBeNull(),
        );

        expect(padStick?.querySelector("[data-coach-knob]")).not.toBeNull();
        expect(document.querySelector("[data-coach-knob]")).not.toBeNull();
        expect(readCaps("kbd")).toEqual([]);
        expect(screen.getByText(moveLesson.label)).toBeDefined();
    },
);

it(
    "draws the keys and the pad's stick in the middle, the touch stick where it stands",
    { timeout },
    async ({ scene }) => {
        pointAs(true);
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);
        const keysSlot = readSlot("kbd[data-lit]");

        await pickUp(InputType.Gamepad);
        await waitFor(() =>
            expect(document.querySelector("[data-coach-pad]")).not.toBeNull(),
        );
        const padSlot = readSlot("[data-coach-pad]");

        await pickUp(InputType.Touch);
        await waitFor(() =>
            expect(document.querySelector("[data-coach-pad]")).toBeNull(),
        );

        expect(keysSlot).toBe(Slot.Center);
        expect(padSlot).toBe(Slot.Center);
        expect(readSlot("[data-coach-knob]")).toBeUndefined();
    },
);

it(
    "keeps the keys for a touch on a screen the stick does not show on",
    { timeout },
    async ({ scene }) => {
        pointAs(false);
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);

        await pickUp(InputType.Touch);

        expect(readCaps("kbd[data-lit]")).toEqual(["W", "↑"]);
        expect(screen.getByText(moveLesson.label)).toBeDefined();
    },
);

it(
    "counts the steps walked, so a walk forward and back ends it",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);

        await walkFor(farm, 0.45);
        await walkFor(farm, 0.45, -1);

        await waitFor(() =>
            expect(screen.queryByText(moveLesson.label)).toBeNull(),
        );
        expect(isMomentDone(farm.world, GuideMoment.Run)).toBe(true);
    },
);

//  The steps of an eighth of a second, and of a quarter.
it.for([8, 15])(
    "ends where the view reads every %i steps",
    { timeout },
    async (readSteps, { scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);
        page.readSteps = readSteps;

        await walkFor(farm, 1);

        await waitFor(() =>
            expect(screen.queryByText(moveLesson.label)).toBeNull(),
        );
        expect(isMomentDone(farm.world, GuideMoment.Run)).toBe(true);
    },
);

it(
    "shows the controls to a player already walking, read every 15 steps",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        page.readSteps = 15;
        holdInput(farm, characters.inputs.move, { x: 0, y: 1 });
        drawCoach(farm.world);
        await act(async () => undefined);
        //  Up to the first read past the beat.
        const tick = Math.round(readGameSeconds(farm.world) * 60);
        const shownTick = Math.ceil((tick + 0.4 * 60) / 15) * 15;
        stepSeconds(farm, (shownTick - tick) / 60);
        await act(async () => undefined);
        const isUpAtFirst = screen.queryByText(moveLesson.label) !== null;
        const wasDoneAtFirst = isMomentDone(farm.world, GuideMoment.Run);
        stepSeconds(farm, 0.5);
        await act(async () => undefined);

        expect(isUpAtFirst).toBe(true);
        expect(wasDoneAtFirst).toBe(false);
        expect(isMomentDone(farm.world, GuideMoment.Run)).toBe(true);
    },
);

it.for([1, 4, 15])(
    "counts no teleport as a walk, read every %i steps",
    { timeout },
    async (readSteps, { scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);
        page.readSteps = readSteps;
        const farmer = findPlayersCharacter(farm.world);
        if (!farmer) throw new Error("No farmer in the glade");
        const start = readPosition(farmer).clone();

        teleport(requireAuthority(farm.world), farmer, {
            position: start.clone().setX(start.x + 3),
        });
        await waitOutCoach(farm);

        expect(readPosition(farmer).distanceTo(start)).toBeGreaterThan(2.5);
        expect(screen.getByText(moveLesson.label)).toBeDefined();
        expect(isMomentDone(farm.world, GuideMoment.Run)).toBe(false);
    },
);

it(
    "stays past the first step and leaves after a few, for good",
    { timeout },
    async ({ scene }) => {
        const { farm, session } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);

        await walkFor(farm, 0.1);
        const isUpAfterAStep = screen.queryByText(moveLesson.label) !== null;
        //  A fifth of a second more of the run, so the coach leaves soon
        //  after the player starts moving.
        await walkFor(farm, 0.2);
        await waitFor(() => {
            expect(screen.queryByText(moveLesson.label)).toBeNull();
            expect(findVeil()).toBeNull();
        });
        const record = readRecord(session);
        await farm.unmount();

        const back = await openResumedFarm(scene, record);
        drawCoach(back.farm.world);
        await waitOutCoach(back.farm);

        expect(isUpAfterAStep).toBe(true);
        expect(isMomentDone(back.farm.world, GuideMoment.Run)).toBe(true);
        expect(isMomentWaiting(back.farm.world, GuideMoment.Run)).toBe(false);
        expect(screen.queryByText(moveLesson.label)).toBeNull();
    },
);

it(
    "lets a press through the veil to the HUD button under it",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        const onPress = vi.fn();
        drawCoach(farm.world, onPress);
        await waitOutCoach(farm);
        const veil = findVeil();
        if (!(veil instanceof HTMLElement)) throw new Error("No veil drawn");

        fireEvent.click(screen.getByRole("button", { name: "Attack" }));

        expect(getComputedStyle(veil).pointerEvents).toBe("none");
        for (const piece of veil.querySelectorAll<HTMLElement>("*"))
            expect(["", "none"]).toContain(piece.style.pointerEvents);
        expect(onPress).toHaveBeenCalledOnce();
    },
);

it(
    "cuts the veil's hole to the plate's own border box and corners",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);
        const plate = document.querySelector("[data-coach-plate]");
        if (!(plate instanceof HTMLElement)) throw new Error("No plate drawn");
        plate.style.borderTopLeftRadius = "6px";
        vi.spyOn(plate, "offsetWidth", "get").mockReturnValue(300);
        vi.spyOn(plate, "getBoundingClientRect").mockReturnValue(
            new DOMRect(100, 200, 300, 60),
        );

        await act(
            () => new Promise((resolve) => requestAnimationFrame(resolve)),
        );
        const veil = findVeil();
        if (!(veil instanceof HTMLElement)) throw new Error("No veil drawn");

        expect(veil.style.getPropertyValue("mask-position")).toBe(
            "0 0, 100px 200px",
        );
        expect(veil.style.getPropertyValue("mask-size")).toBe(
            "100% 100%, 300px 60px",
        );
        expect(
            decodeURIComponent(veil.style.getPropertyValue("mask-image")),
        ).toContain('rx="6"');
    },
);

//  jsdom lays nothing out, so the class that sizes the plate stands in:
//  the middle slot is a third of the screen, and a plate held to it
//  squeezes the caps' columns until the two sets overlap. On a screen
//  narrower than the row, the sets wrap whole rather than squeeze.
it(
    "sizes the plate to its caps, not to the middle slot",
    { timeout },
    async ({ scene }) => {
        const { farm } = await openGladeAfterTitle(scene);
        drawCoach(farm.world);
        await waitOutCoach(farm);

        const plate = document.querySelector("[data-coach-plate]");
        const capSets = [...(plate?.children ?? [])].filter((child) =>
            child.querySelector("kbd"),
        );

        expect(plate?.classList.contains("w-max")).toBe(true);
        expect(plate?.classList.contains("flex-wrap")).toBe(true);
        expect(capSets).toHaveLength(2);
        for (const caps of capSets)
            expect(caps.classList.contains("shrink-0")).toBe(true);
    },
);
