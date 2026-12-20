// @vitest-environment jsdom
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import {
    trackMovementKeys,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import {
    requireAuthority,
    sendCommand,
    setTrait,
    stepSeconds,
    type World,
} from "@spawnite/engine/core";
import { InventoryStore } from "@spawnite/engine/inventory";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { BagCoach } from "../../src/farm/BagCoach";
import { farmPickups } from "../../src/farm/Pickups";
import { launchPickup, usePickups } from "../../src/kits/diorama-village";
import { bagButtonRef, FarmBagButton } from "../../src/farm/BagPanel";
import { bagLesson } from "../../src/farm/bagLesson";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { GladeThought } from "../../src/farm/GladeThought";
import { gladeThoughts } from "../../src/farm/gladeThoughts";
import {
    findPlayersCharacter,
    GuideStep,
    GuideTrait,
} from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { FelledOaksTrait, gladeOaksToFell } from "../../src/farm/gladeGoals";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import {
    GuideMoment,
    isMomentDone,
    isMomentWaiting,
} from "../../src/farm/moments";
import { Glade } from "../../src/scenes/Glade";
import {
    give,
    it,
    loadFarmWorld,
    openResumedFarm,
    readRecord,
} from "./farmyard";
import { OnPage } from "./onPage";
import { padButton, pressPad, takeUpPad } from "./pad";

//  The bag's lesson on the glade: once the second oak's wood has landed in
//  the bag and nothing else shows, the glade dims round the bag's button with a line,
//  until a press, for good.

//  The HUD layer lives in the canvas. On the test's own page the lesson
//  draws in place, and the scene's own copy stays in its HUD.
//  jsdom has no pointer query, so a phone's or a tablet's coarse pointer
//  is stood in for here.
const pointer = vi.hoisted(() => ({ isCoarse: false }));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { use } = await import("react");
    const { OnPage } = await import("./onPage");
    return {
        ...engine,
        useCoarsePointer: () => pointer.isCoarse,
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

/** Ends `moment` as its own view would. */
async function end(world: World, moment: GuideMoment) {
    await act(async () => {
        void sendCommand(world, farmPlugin.commands.endCue, { moment });
    });
}

/** Steps `farm` `seconds` of game time and lets the views draw. */
async function wait(farm: Parameters<typeof stepSeconds>[0], seconds: number) {
    stepSeconds(farm, seconds);
    await act(async () => undefined);
}

/** A new farm's glade at the oaks' step, past the title and the movement
 *  controls, with the lesson and the thoughts drawn over its world. */
async function openOaks(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    setTrait(authority, world, GuideTrait, { step: GuideStep.FellOaks });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    for (const moment of [GuideMoment.Title, GuideMoment.Run])
        await end(farm.world, moment);
    await wait(farm, 0.2);
    draw(farm.world);
    const character = findPlayersCharacter(farm.world);
    if (!character) return expect.unreachable("no character on the glade");
    /** Fells the `felled`th oak and puts its wood in the bag. */
    const giveWood = (count = 2, felled = gladeOaksToFell) => {
        setTrait(authority, farm.world, FelledOaksTrait, { count: felled });
        give({ farm, character, player }, { [FarmItem.Wood]: count });
    };
    /** Fells the second oak with `count` wood in the bag, and ends the
     *  bench's thought it starts as soon as it stands. */
    const fellSecondOak = async (count = 2) => {
        giveWood(count);
        await wait(farm, 0.1);
        await end(farm.world, GuideMoment.ThoughtCraftWeapon);
    };
    return { farm, session, character, giveWood, fellSecondOak };
}

/** Draws the lesson and the thoughts over `world`. */
function draw(world: World) {
    const view = render(
        <OnPage value>
            <WorldProvider world={world}>
                <BagCoach />
                <GladeThought />
            </WorldProvider>
        </OnPage>,
    );
    onTestFinished(view.unmount);
}

/** Lands the flight `id`, as the pickups' view does at its end. */
function land(id: number) {
    usePickups.setState((state) => ({
        flights: state.flights.filter((flight) => flight.id !== id),
    }));
}

const isVeiled = () => document.querySelector("[data-opening-veil]") !== null;

it.for([1, 112])(
    "opens the veil round the bag's own button, not the count of %i beside it",
    { timeout },
    async (count, { scene }) => {
        const { farm, fellSecondOak } = await openOaks(scene);
        const corner = render(
            <WorldProvider world={farm.world}>
                <InventoryStore>
                    <FarmBagButton />
                </InventoryStore>
            </WorldProvider>,
        );
        onTestFinished(corner.unmount);
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        await fellSecondOak(count);
        await wait(farm, bagLesson.delaySeconds);
        //  jsdom lays nothing out: the button alone takes a box, so the
        //  veil cuts its hole only round the button.
        const button = corner.getByRole("button", { name: "Bag" });
        vi.spyOn(button, "getBoundingClientRect").mockReturnValue(
            new DOMRect(700, 330, 44, 44),
        );
        const veil = document.querySelector<HTMLElement>("[data-opening-veil]");

        expect(corner.getByText(String(count))).toBeDefined();
        await waitFor(() =>
            expect(veil?.style.getPropertyValue("mask-image")).not.toBe(""),
        );
    },
);

it(
    "shows the bag's lesson over a dimmed glade a moment after the second oak's wood lands, and none after the first",
    { timeout },
    async ({ scene }) => {
        const { farm, giveWood, fellSecondOak } = await openOaks(scene);
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        await wait(farm, 0.2);
        giveWood(1, 1);
        await wait(farm, bagLesson.delaySeconds + 0.5);
        expect(screen.queryByText(bagLesson.line)).toBeNull();

        await fellSecondOak(1);
        await wait(farm, bagLesson.delaySeconds - 0.6);
        const isEarly = screen.queryByText(bagLesson.line) !== null;

        await wait(farm, 0.7);

        expect(isEarly).toBe(false);
        expect(screen.getByText(bagLesson.line)).toBeDefined();
        expect(isVeiled()).toBe(true);
    },
);

it(
    "waits for the bench's thought the second oak starts to leave, with no second wait after a thought that outlasts it, and holds the next thought back while it stands",
    { timeout },
    async ({ scene }) => {
        const { farm, giveWood } = await openOaks(scene);
        giveWood();
        await wait(farm, bagLesson.delaySeconds + 0.5);
        const benchLine = gladeThoughts[GuideMoment.ThoughtCraftWeapon];
        const isBenchThoughtUp = screen.queryByText(benchLine) !== null;
        const isOverThought = screen.queryByText(bagLesson.line) !== null;

        await end(farm.world, GuideMoment.ThoughtCraftWeapon);
        await wait(farm, 0.3);
        expect(isBenchThoughtUp).toBe(true);
        expect(isOverThought).toBe(false);
        expect(screen.getByText(bagLesson.line)).toBeDefined();

        //  The post's step starts while the lesson stands.
        setTrait(requireAuthority(farm.world), farm.world, GuideTrait, {
            step: GuideStep.TrainPost,
        });
        await wait(farm, bagLesson.pressGuardSeconds);
        const postLine = gladeThoughts[GuideMoment.ThoughtTrainPost];
        expect(screen.queryByText(postLine)).toBeNull();

        act(() => {
            fireEvent.pointerDown(window);
        });
        await wait(farm, 0.3);
        await waitFor(() =>
            expect(screen.queryByText(bagLesson.line)).toBeNull(),
        );
        expect(screen.getByText(postLine)).toBeDefined();
    },
);

it(
    "gives the bench's thought the first word when the second oak falls with no thought standing, and shows the bag's lesson after it",
    { timeout },
    async ({ scene }) => {
        const { farm, giveWood } = await openOaks(scene);
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        giveWood();
        await wait(farm, bagLesson.delaySeconds + 0.5);
        const benchLine = gladeThoughts[GuideMoment.ThoughtCraftWeapon];
        const isBenchThoughtUp = screen.queryByText(benchLine) !== null;
        const isBagWaiting = isMomentWaiting(farm.world, GuideMoment.FirstWood);

        await end(farm.world, GuideMoment.ThoughtCraftWeapon);
        await wait(farm, 0.3);

        expect(isBenchThoughtUp).toBe(true);
        expect(isBagWaiting).toBe(false);
        expect(screen.getByText(bagLesson.line)).toBeDefined();
    },
);

it(
    "counts its wait from the second oak's wood landing, not from the fell that credits it before the wood flies",
    { timeout },
    async ({ scene }) => {
        const { farm, character, giveWood } = await openOaks(scene);
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        //  The fell credits the bag, and the views read it, a step before
        //  its wood takes flight.
        giveWood();
        await wait(farm, 0.05);
        const flight = launchPickup(farmPickups[FarmItem.Wood], {
            from: [0, 0, 0],
            into: character,
            held: true,
        });
        onTestFinished(() => land(flight));
        await wait(farm, 0.05);
        await end(farm.world, GuideMoment.ThoughtCraftWeapon);
        await wait(farm, bagLesson.delaySeconds + 0.5);
        const isShownInFlight = screen.queryByText(bagLesson.line) !== null;

        land(flight);
        await wait(farm, bagLesson.delaySeconds - 0.3);
        const isEarly = screen.queryByText(bagLesson.line) !== null;
        await wait(farm, 0.5);

        expect(isShownInFlight).toBe(false);
        expect(isEarly).toBe(false);
        expect(screen.getByText(bagLesson.line)).toBeDefined();
    },
);

it(
    "stands through a press in the first moment it shows, as a chop's click already on its way, and ends at the next",
    { timeout },
    async ({ scene }) => {
        const { farm, fellSecondOak } = await openOaks(scene);
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        await fellSecondOak();
        await wait(farm, bagLesson.delaySeconds);
        act(() => {
            fireEvent.pointerDown(window);
        });
        await wait(farm, 0.1);
        const isUpAfterEarlyPress =
            screen.queryByText(bagLesson.line) !== null &&
            !isMomentDone(farm.world, GuideMoment.FirstWood);

        await wait(farm, bagLesson.pressGuardSeconds);
        act(() => {
            fireEvent.pointerDown(window);
        });
        await wait(farm, 0.3);

        expect(isUpAfterEarlyPress).toBe(true);
        expect(isMomentDone(farm.world, GuideMoment.FirstWood)).toBe(true);
    },
);

it(
    "ends at once at a press on the bag's own button",
    { timeout },
    async ({ scene }) => {
        const { farm, fellSecondOak } = await openOaks(scene);
        const bag = render(<div ref={bagButtonRef} data-testid="bag" />);
        onTestFinished(bag.unmount);
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        await fellSecondOak();
        await wait(farm, bagLesson.delaySeconds);
        const isShown = screen.queryByText(bagLesson.line) !== null;

        act(() => {
            fireEvent.pointerDown(screen.getByTestId("bag"));
        });
        await wait(farm, 0.1);

        expect(isShown).toBe(true);
        expect(isMomentDone(farm.world, GuideMoment.FirstWood)).toBe(true);
    },
);

it(
    "ends at a press, and a reload shows it no more",
    { timeout },
    async ({ scene }) => {
        const { farm, session, fellSecondOak } = await openOaks(scene);
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        await fellSecondOak();
        await wait(farm, bagLesson.delaySeconds + 0.1);
        await wait(farm, bagLesson.pressGuardSeconds);
        act(() => {
            fireEvent.pointerDown(window);
        });
        await wait(farm, 0.3);
        await waitFor(() =>
            expect(screen.queryByText(bagLesson.line)).toBeNull(),
        );
        const isDoneAtPress = isMomentDone(farm.world, GuideMoment.FirstWood);
        const record = readRecord(session);
        await farm.unmount();

        const back = await openResumedFarm(scene, record);
        draw(back.farm.world);
        await wait(back.farm, bagLesson.delaySeconds + 0.5);

        expect(isDoneAtPress).toBe(true);
        expect(isMomentDone(back.farm.world, GuideMoment.FirstWood)).toBe(true);
        expect(isMomentWaiting(back.farm.world, GuideMoment.FirstWood)).toBe(
            false,
        );
        expect(screen.queryByText(bagLesson.line)).toBeNull();
    },
);

it(
    "names the pad's button and ends at its press with a pad in hand on a touch screen",
    { timeout },
    async ({ scene }) => {
        pointer.isCoarse = true;
        onTestFinished(() => {
            pointer.isCoarse = false;
        });
        const { farm, fellSecondOak } = await openOaks(scene);
        //  The page's own reader of the keys and pads.
        onTestFinished(trackMovementKeys(window, farm.world));
        const pad = await takeUpPad();
        await end(farm.world, GuideMoment.ThoughtFellOaks);
        await fellSecondOak();
        await wait(farm, bagLesson.delaySeconds + 0.1);
        await wait(farm, bagLesson.pressGuardSeconds);
        const isPadCall = screen.queryByText(bagLesson.calls.pad) !== null;

        await pressPad(pad, padButton.A);
        await wait(farm, 0.3);

        expect(isPadCall).toBe(true);
        expect(isMomentDone(farm.world, GuideMoment.FirstWood)).toBe(true);
    },
);
