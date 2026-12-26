// @vitest-environment jsdom
import {
    NightOutcome,
    NightRecordTrait,
    NightRole,
} from "../../src/night/record";
import { BellWaitTrait } from "../../src/night/admission";
import { NightPlacedTrait } from "../../src/night/placed";
import { NightResultTrait } from "../../src/night/result";
import { act, fireEvent, render, within } from "@testing-library/react";
import { useEffect, useRef, type ReactNode } from "react";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import {
    AudioBusName,
    InputKind,
    playSound,
    readBoundKeys,
    trackMovementKeys,
    useCursor,
    useInputHeld,
    useLoading,
    useMenu,
    useSettings,
    WorldProvider,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    addTrait,
    DownedTrait,
    findCharacter,
    HealthTrait,
    readLocalPlayer,
    removeTrait,
    addOrSetTrait,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type Entity,
    type TraitRecord,
} from "@spawnite/engine/core";
import { formatClock } from "../../src/hud/clock";
import { Lesson, LessonsSeenTrait } from "../../src/hud/lessons";
import {
    cycleSeconds,
    dawnSeconds,
    daySeconds,
    duskSeconds,
    nightSeconds,
} from "../../src/night/clock";
import {
    continueAfterMs,
    DayTrack,
    newcomerGatherOffer,
    newcomerOffer,
    pickQuietNightLine,
    RisenLevelTag,
} from "../../src/hud/DayTrack";
import type { AwayStripState } from "../../src/hud/AwayStrip";
import type { BellState } from "../../src/hud/NightStrip";
import { lateCardSeconds } from "../../src/hud/resultCard";
import { plateBeatTimes, plateSoundLateMs } from "../../src/hud/plateBeats";
import { resultLevelSound, resultRowSound } from "../../src/hud/plateSounds";
import { isResultWaiting } from "../../src/hud/waitingResults";
import { PayTier } from "../../src/landmarks/pay";
import { PineReceiptTrait } from "../../src/pine/receipt";
import {
    BoardFight,
    BoardRankingTrait,
    PineBoardTrait,
} from "../../src/board/traits";
import { BoardColumn } from "../../src/board/rules";
import { CacheShare } from "../../src/pine/pay";
import { readOwed, setOwed } from "../../src/night/materials";
import { noteFind } from "../../src/night/pay";
import { tierCues } from "../../src/landmarks/payCues";
import { holdfastCoin, pickup, sledCoin } from "@spawnite/assets/sounds";
import { Material, readRiseCost } from "../../src/gathering/resources";
import { gameValley } from "../../src/lantern/valley";
import { pineDarkRadius, pineWaves } from "../../src/pine/rules";
import { Vector3 } from "three";
import {
    addPlayer,
    addTraitForTest,
    changeTickRate,
    removeTraitForTest,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { playNightWarning } from "../../src/hud/nightWarnings";
import { useMapScreen } from "../../src/map/MapScreen";
import { useLadderScreen } from "../../src/hud/LadderScreen";
import { useResultReopen } from "../../src/hud/resultReopen";
import {
    BiteKind,
    isRunning,
    ownNight,
    SiegeLoss,
    SiegeStage,
    SiegeTrait,
    columnLeaveSeconds,
    SealedRosterTrait,
    spawnSealedRoster,
    type SiegeRecord,
} from "../../src/night/siege";
import { PineEnd, PineEventTrait } from "../../src/pine/eventTrait";
import { pineBossName } from "../../src/pine/lines";
import {
    destroy,
    readGameSeconds,
    readGameSecondsAfter,
} from "@spawnite/engine/core";
import { openNight } from "../night/scene";
import { readUnixSeconds } from "@spawnite/engine/core";
import type { WritableWorld } from "@spawnite/engine/testing";
import {
    readTestGroup,
    spawnTestGroup,
    spawnTestLantern,
} from "../group/fixtures";
import { LanternDepositTrait } from "../../src/night/setup";
import { joinKeeper } from "../join";
import { OpenCardKind, setCardOpen } from "../../src/hud/openCard";
import { addItem } from "@spawnite/engine/inventory";
import { BenchItem } from "../../src/lantern/bench";
import { GroupTrait, setGroupRecord } from "../../src/group/group";
import { LanternTrait } from "../../src/lantern/lantern";
import { useLanternPanel } from "../../src/lantern/LanternPanel";
import { PackedLanternTrait } from "../../src/lantern/packed";
import { bellLeadSeconds, heldSettleSeconds } from "../../src/night/table";
import { giveMaterials } from "../night/saveFixture";
import { writeStart } from "../night/startNight";

//  The day's track at the top of the HUD: the phase and the time to the
//  night, or through it to the dawn, and the bell's key and its seconds
//  while its window is open.
//  The HUD layer lives in the canvas; here it draws in place.
//  The tolls, heard by the test rather than played.
vi.mock("../../src/hud/nightWarnings", () => ({ playNightWarning: vi.fn() }));
//  The engine's modal draws through a screen layer this file does not
//  mount, so the card's modal stands in place: a dialog named by its title
//  that frees the cursor and focuses its autofocus element. What the real
//  dialog, its cursor and its keys do is test/hud/ResultCardDialog.test.tsx.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
        playSound: vi.fn(),
        Panel: ({ children }: { children?: ReactNode }) => (
            <div>{children}</div>
        ),
        Modal: ({
            open,
            title,
            dialogClassName,
            children,
        }: {
            open: boolean;
            title?: string;
            dialogClassName?: string;
            children?: ReactNode;
        }) => {
            engine.useFreeCursor(open);
            return open ? (
                <OpenedDialog title={title} className={dialogClassName}>
                    {children}
                </OpenedDialog>
            ) : null;
        },
    };
});

function OpenedDialog({
    title,
    className,
    children,
}: {
    title?: string;
    className?: string;
    children?: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        ref.current?.querySelector<HTMLElement>("[autofocus]")?.focus();
    }, []);
    return (
        <div ref={ref} role="dialog" aria-label={title} className={className}>
            {children}
        </div>
    );
}

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;
//  A case that steps the dusk's two and a half minutes on the room's clock.
const sweepTimeout = 90_000;

//  The page's clock, run ahead by `continuePast` so a card has stood its
//  moment before Space takes it down, or held still from `frozenAt`.
let pageAheadMs = 0;
let frozenAt: number | null = null;
beforeEach(() => {
    const realNow = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(
        () => (frozenAt ?? realNow()) + pageAheadMs,
    );
});
afterEach(() => {
    useLanternPanel.setState({ lantern: null, inReach: null });
    vi.mocked(performance.now).mockRestore();
    pageAheadMs = 0;
    frozenAt = null;
});

/** Presses and lets go of the jump's key, Space. */
function pressSpace() {
    //  The card's dialog holds the focus on its own action, which the
    //  browser presses on Space.
    const focused = document.activeElement;
    if (!(focused instanceof HTMLButtonElement)) return;
    const down = new KeyboardEvent("keydown", {
        code: "Space",
        key: " ",
        bubbles: true,
        cancelable: true,
    });
    act(() => {
        focused.dispatchEvent(down);
    });
    act(() => {
        focused.dispatchEvent(
            new KeyboardEvent("keyup", {
                code: "Space",
                key: " ",
                bubbles: true,
            }),
        );
    });
    //  A key the page took is no press of the button.
    if (!down.defaultPrevented) act(() => focused.click());
}

/** Reopens the held night's plate through the page's G binding. */
function pressResultKey() {
    for (const type of ["keydown", "keyup"])
        act(() => {
            document.body.dispatchEvent(
                new KeyboardEvent(type, { code: "KeyG", bubbles: true }),
            );
        });
}

/** Holds the page's clock still from now, so a plate's reveal waits for
 *  `advancePageClock`. */
function freezePageClock() {
    frozenAt = performance.now() - pageAheadMs;
}

/** Runs the page's clock on by `ms` and lets a frame draw what it shows. */
async function advancePageClock(ms: number) {
    pageAheadMs += ms;
    await act(
        () => new Promise<void>((done) => requestAnimationFrame(() => done())),
    );
}

/** Whether `element` shows: no part of the plate around it waits to come
 *  in. */
const isShown = (element: Element) =>
    element.closest(".ll-land-hidden") === null;

/** Whether `plate` shows every part, its reveal done. */
function isPlateComplete(plate: Element | null) {
    if (!plate) throw new Error("No result plate.");
    return plate.querySelector(".ll-land-hidden") === null;
}

/** Presses Space once the card has stood its moment. */
function continuePast() {
    //  A millisecond past it: a frozen clock's sum with the moment can
    //  round a hair under it where the sum crosses a power of two.
    pageAheadMs += continueAfterMs + 1;
    pressSpace();
}

/** A sealed roster with the page's player on it, joined as "ada" where no
 *  player has joined: a night's card shows to its defenders alone. The
 *  player joins with no character, which a long step would tick. */
function sealPagePlayer(world: WritableWorld, name = "ada") {
    if (!readLocalPlayer(world)) addPlayer(world, { name, account: name });
    return spawnSealedRoster(requireAuthority(world), [name]);
}

/** Joins the page's player, "ada", in the Pine's dark, where the Pine's
 *  defenders stand, on a bare character, which a long step ticks cheaply. */
function joinAtPine(world: WritableWorld) {
    const { x, z } = gameValley.pine;
    addPlayer(world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(world, {
            position: new Vector3(x, 0, z),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
}

/** Marks each ended Pine siege settled, as the room's settlement does in
 *  the step it pays the end. */
function settlePineEnds(world: WritableWorld) {
    const writer = requireAuthority(world);
    for (const siege of world.query(PineEventTrait)) {
        const record = siege.get(SiegeTrait);
        if (siege.get(PineEventTrait)?.end && record && !record.isSettled)
            setTrait(writer, siege, SiegeTrait, { ...record, isSettled: true });
    }
}

/** The first key bound to a button input of the characters plugin. */
function readFirstKey(input: typeof characters.inputs.jump) {
    return (
        (input.kind === InputKind.Button ? readBoundKeys(input)[0] : "") ?? ""
    );
}

/** Whether the crouch's key is held, as `CrouchProbe` last read it. */
let isCrouchHeld = false;

/** Reads whether the crouch's key is held, as the game's bindings see it. */
function CrouchProbe() {
    isCrouchHeld = useInputHeld(characters.inputs.crouch);
    return null;
}

/** The words of each live status on the page, such as the banner's and
 *  the phase's. */
const readStatuses = (view: ReturnType<typeof render>) =>
    view.queryAllByRole("status").map((each) => each.textContent);

describe("the day's track on the HUD", () => {
    it(
        "names the phase and counts down to the nightfall",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 10 });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));

            //  Ten seconds into the day: the rest of it and the dusk to go,
            //  from the clock's own lengths.
            const toNight = daySeconds + duskSeconds - 10;
            //  The words stand in the label, the time alone on the screen.
            const clock = `${Math.floor(toNight / 60)}:${String(toNight % 60).padStart(2, "0")}`;
            const timer = view.getByRole("timer");
            expect(timer.getAttribute("aria-label")).toBe(
                `Nightfall in ${clock}`,
            );
            //  A small "left" after the figures, so they never read as the
            //  time of day.
            expect(timer.textContent).toBe(`${clock}left`);
            expect(
                view.queryByText("Ring the bell from the lantern"),
            ).toBeNull();
            //  The pill alone under the compass, with no strip of the cycle.
            expect(view.queryByRole("img")).toBeNull();
        },
    );

    it(
        "shows a player whose group has held no night the phase alone, and tolls none of the dusk's warnings",
        { timeout: sweepTimeout },
        async () => {
            const toNightfall = daySeconds + duskSeconds;
            const night = await openNight({
                second: dawnSeconds + toNightfall - 121,
            });
            joinKeeper(night.world, { name: "ada" });
            vi.mocked(playNightWarning).mockClear();
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByRole("timer")).toBeNull();
            //  Two minutes from the nightfall, in the dusk.
            //  The phase's mark alone, its word in the label.
            expect(view.getByLabelText(/^The day's phase/).textContent).toBe(
                "",
            );
            view.getByLabelText("The day's phase: Dusk");
            //  Past the two minutes', the half minute's and the nightfall's.
            act(() => night.step(2));
            act(() => night.moveClock(dawnSeconds + toNightfall - 31));
            act(() => night.step(2));
            act(() => night.moveClock(dawnSeconds + toNightfall - 1));
            act(() => night.step(2));
            view.getByLabelText("The day's phase: Night");
            expect(playNightWarning).not.toHaveBeenCalled();
            //  A group whose first night is not yet held keeps it hidden.
            act(() => {
                spawnTestLantern(night.world, {
                    leader: "ada",
                    level: 1,
                    position: [45, 0, 45],
                });
                night.step(1 / 60);
            });
            expect(view.queryByRole("timer")).toBeNull();
        },
    );

    it(
        "tolls the dusk's warnings for a player whose group has held a night",
        { timeout },
        async () => {
            const toNightfall = daySeconds + duskSeconds;
            const night = await openNight({
                second: dawnSeconds + toNightfall - 121,
            });
            spawnTestLantern(night.world, {
                leader: "ada",
                level: 2,
                position: [45, 0, 45],
            });
            joinKeeper(night.world, { name: "ada" });
            vi.mocked(playNightWarning).mockClear();
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.getByRole("timer")).not.toBeNull();
            //  The open map's case sweeps all three for a shown count.
            act(() => night.step(2));
            expect(playNightWarning).toHaveBeenLastCalledWith(120);
        },
    );

    it(
        "counts down to the nightfall from the start for a player who joins a group that has held a night",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 10 });
            spawnTestLantern(night.world, {
                leader: "ada",
                members: ["ada", "bo"],
                level: 2,
                position: [45, 0, 45],
            });
            joinKeeper(night.world, { name: "bo" });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.getByRole("timer")).toHaveAccessibleName(
                /^Nightfall in \d+:\d\d$/,
            );
            expect(view.queryByLabelText(/^The day's phase/)).toBeNull();
        },
    );

    it(
        "shows no bell window's line in the world's night, since the bell rings at any hour",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 1,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));

            expect(
                view.queryByText("Ring the bell from the lantern"),
            ).toBeNull();
            expect(view.getByRole("timer")).toHaveAccessibleName(
                /^Dawn in \d:\d\d$/,
            );
        },
    );

    it(
        "draws no wave on a rung night's line until its count arrives with the first wave",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 1,
                level: 2,
            });
            const character = spawnBareCharacter(night.world, {
                position: new Vector3(2, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            });
            const ada = addPlayer(night.world, {
                name: "ada",
                account: "ada",
                controlled: character,
            });
            giveMaterials(night.world, ada, readRiseCost(3));
            writeStart(night.world, ada);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            //  The bell's lead: the night gathers, with no count yet.
            const plate = view.getByLabelText("The lantern's night");
            expect(plate.textContent).toMatch(/Wave 1 in \d+:\d\d/);
            expect(plate.textContent).not.toMatch(/Wave \d \//);
            act(() => night.step(bellLeadSeconds + 1));
            expect(
                view.getByLabelText("The lantern's night").textContent,
            ).toMatch(/Wave 1 \/ [1-9]/);
        },
    );

    it.each([
        {
            stage: SiegeStage.Ready,
            wave: 0,
            strip: /^\d?Lantern\d+%Wave 1 in \d+:\d\d/,
            second: cycleSeconds - nightSeconds + 60,
            phase: "Night",
        },
        {
            stage: SiegeStage.Wave,
            wave: 1,
            strip: /^\d?Lantern\d+%Wave 1 \/ 3/,
            second: cycleSeconds - nightSeconds + 60,
            phase: "Night",
        },
        //  A night at any hour brings its own dusk around the home, never
        //  the world's: the bar's time stays the world's day.
        {
            stage: SiegeStage.Wave,
            wave: 1,
            strip: /^\d?Lantern\d+%Wave 1 \/ 3/,
            second: dawnSeconds + 60,
            phase: "",
        },
    ])(
        "keeps the time mounted on the world's phase through the player's own hold, hides the home's level, and leads the strip with the lantern: $stage at $phase",
        { timeout },
        async ({ stage, wave, strip, second, phase }) => {
            const night = await openNight({ second });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const bar = within(view.getByLabelText("The day's track"));
            //  The countdown, or the phase alone for a group that has held
            //  no night yet.
            const readTime = () =>
                (
                    bar.queryByRole("timer") ??
                    bar.getByRole("status", { name: /^The day's phase/ })
                ).getAttribute("aria-label");
            //  The night counts to the dawn, the day to the nightfall.
            const time = new RegExp(
                phase === "Night" ? "^Dawn in " : "^Nightfall in ",
            );
            expect(readTime()).toMatch(time);
            spawnOwnNight(night.world, "ada", {
                stage,
                level: 3,
                wave,
                waves: 3,
            });
            act(() => night.step(1 / 60));
            //  Still mounted, so its warnings toll; the stylesheet hides it
            //  while the strip stands in the bar's place.
            expect(readTime()).toMatch(time);
            expect(view.container.querySelector(".ll-holding")).not.toBeNull();
            expect(
                bar.queryByRole("group", { name: "Your home lantern" }),
            ).toBeNull();
            expect(
                within(view.getByLabelText("The night")).getByLabelText(
                    "The lantern's night",
                ).textContent,
            ).toMatch(strip);
        },
    );

    it(
        "hides under the open map, which tells the time itself, and tolls its warnings under it",
        { timeout: sweepTimeout },
        async () => {
            const toNightfall = daySeconds + duskSeconds;
            const night = await openNight({
                second: dawnSeconds + toNightfall - 121,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            onTestFinished(() => useMapScreen.setState({ isOpen: false }));
            act(() => night.step(1 / 60));
            const track = view.getByLabelText("The day's track");
            expect(track.style.visibility).toBe("");
            act(() => useMapScreen.setState({ isOpen: true }));
            expect(track.style.visibility).toBe("hidden");
            //  Past the two minutes' toll with the map open.
            act(() => night.step(2));
            expect(playNightWarning).toHaveBeenLastCalledWith(120);
            //  Closed and opened again. Jump to just before each warning,
            //  then step across it with the clock running normally.
            act(() => useMapScreen.setState({ isOpen: false }));
            act(() => useMapScreen.setState({ isOpen: true }));
            act(() => night.moveClock(dawnSeconds + toNightfall - 31));
            act(() => night.step(2));
            expect(playNightWarning).toHaveBeenLastCalledWith(30);
            act(() => night.moveClock(dawnSeconds + toNightfall - 1));
            act(() => night.step(2));
            expect(playNightWarning).toHaveBeenLastCalledWith(0);
        },
    );

    it.each([{ flame: 87.5, fullFlame: 175, shown: "50" }])(
        "shows the flame as a bar of its share: $shown",
        { timeout },
        async ({ flame, fullFlame, shown }) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 1,
                        waves: 3,
                        flame,
                        fullFlame,
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const bar = view.queryByRole("meter", { name: "Lantern flame" });
            expect(bar?.getAttribute("aria-valuenow")).toBe(shown);
        },
    );

    it(
        "names only the next wave in a gap, not the one just fought",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Gap,
                        wave: 1,
                        waves: 3,
                        stageEndAtSeconds: readGameSecondsAfter(
                            night.world,
                            10,
                        ),
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const plate = view.getByLabelText("The lantern's night");
            expect(plate.textContent).toMatch(/Wave 2 next/);
            expect(view.getByLabelText("The wave cleared").textContent).toMatch(
                /^Wave 1 clearedNext wave in 1\d$/,
            );
            expect(plate.textContent).not.toMatch(/Wave 1 \/ 3/);
        },
    );

    it(
        "cuts the night's strip to what a newcomer acts on: the wave, the creatures left and the lantern's bar, and steps the lamp's line back",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 1,
                        waves: 3,
                        flame: 85,
                        fullFlame: 100,
                        flares: 2,
                        defenders: 1,
                        sealedRoster: sealPagePlayer(night.world),
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const plate = view.getByLabelText("The lantern's night");
            expect(plate.textContent).toMatch(/^\dLantern85%Wave 1 \/ 3/);
            //  A wave has one left at the least, as its last creature
            //  falls a step before the wave closes.
            expect(plate.textContent).toMatch(/1 left/);
            expect(plate.textContent).toMatch(/Lantern/);
            expect(plate.textContent).not.toMatch(
                /Flares|Defenders|[Ww]ood|Open to anyone|Group only/,
            );
            expect(
                view
                    .queryByRole("meter", { name: "Lantern flame" })
                    ?.getAttribute("aria-valuenow"),
            ).toBe("85");
            //  The stylesheet dims the lamp's line and the chat key to 40%.
            expect(document.documentElement.dataset.llWave).toBe("");
            view.unmount();
            expect(document.documentElement.dataset.llWave).toBeUndefined();
        },
    );

    it.each([
        {
            stage: SiegeStage.Lost,
            result: "Night lost",
            reason: /^Their lantern stays level \d$/,
            flag: "lost",
        },
        {
            stage: SiegeStage.Held,
            result: "Night defended",
            reason: /^Their lantern keeps level \d$/,
            flag: "held",
        },
    ])(
        "holds a night's result until Space, then gives the line back to the night: $result",
        { timeout },
        async ({ stage, result, reason, flag }) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 2,
                        waves: 3,
                        flame: 40,
                        fullFlame: 100,
                        sealedRoster: sealPagePlayer(night.world),
                    }),
                ],
            });
            //  A group that has held a night, so the line given back counts
            //  the world's night.
            spawnTestGroup(night.world, { level: 2, leader: "ada" });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByLabelText("The lantern's night")).not.toBeNull();
            expect(view.container.textContent).not.toMatch(/siege/i);

            //  The page's clock holds still, so the card's moment is the
            //  test's to end.
            frozenAt = performance.now();
            act(() => {
                const record = siege.get(SiegeTrait);
                if (record)
                    setTrait(writer, siege, SiegeTrait, { ...record, stage });
                night.step(1 / 60);
            });
            //  One card holds the result over the blurred world: no strip
            //  beside it. The bar keeps the time under the card's layer,
            //  which the card's flag hides whole.
            const card = view.getByRole("dialog", {
                name: "The night's result",
            });
            expect(card.querySelector("h2")?.textContent).toBe(result);
            expect(view.queryByText(reason)).not.toBeNull();
            expect(document.documentElement.dataset.llCard).toBe(flag);
            expect(view.queryByLabelText("The lantern's night")).toBeNull();
            expect(view.queryByRole("timer")).not.toBeNull();
            expect(view.container.textContent).not.toMatch(/siege/i);
            expect(
                view.container.querySelector('[aria-label*="iege" i]'),
            ).toBeNull();

            //  No clock takes it down, and a press as it comes up, such as
            //  a jump as the last creature fell, keeps it.
            // Run a minute on the game's shipping tick rate. The card
            // must survive both the simulation and the wall clock.
            act(() => {
                changeTickRate(night.world, {
                    atSeconds: readGameSeconds(night.world),
                    tickRate: 20,
                });
                night.step(60);
            });
            pressSpace();
            expect(view.queryByText(result)).not.toBeNull();
            //  Space past its moment does, while the ended night's record
            //  stays till the dawn.
            continuePast();
            expect(view.queryByText(result)).toBeNull();
            expect(view.queryByText(reason)).toBeNull();
            expect(view.queryByRole("dialog")).toBeNull();
            expect(document.documentElement.dataset.llCard).toBeUndefined();
            expect(siege.isAlive()).toBe(true);
            expect(view.getByRole("timer")).toHaveAccessibleName(
                /^Dawn in \d:\d\d$/,
            );
        },
    );

    it(
        'stands "Night defended" over live play throughout the final settle',
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Gap,
                        wave: 4,
                        waves: 4,
                        sealedRoster: sealPagePlayer(night.world),
                    }),
                ],
            });
            const settleIn = (seconds: number) =>
                act(() => {
                    const record = siege.get(SiegeTrait);
                    if (record)
                        setTrait(writer, siege, SiegeTrait, {
                            ...record,
                            stageEndAtSeconds: readGameSecondsAfter(
                                night.world,
                                seconds,
                            ),
                        });
                    night.step(1 / 60);
                });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            settleIn(heldSettleSeconds);
            expect(readStatuses(view)).toContain("Night defended");
        },
    );

    it(
        "opens a held night's plate automatically when it settles: the list ranked by creatures with the player's own row, the four totals, and Continue",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const roster = sealPagePlayer(night.world);
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 4,
                        waves: 4,
                        sealedRoster: roster,
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            onTestFinished(trackMovementKeys(window, night.world));
            act(() => {
                const record = siege.get(SiegeTrait);
                if (record)
                    setTrait(writer, siege, SiegeTrait, {
                        ...record,
                        stage: SiegeStage.Gap,
                        stageEndAtSeconds: readGameSecondsAfter(night.world, 1),
                    });
                night.step(1 / 60);
            });
            expect(readStatuses(view)).toContain("Night defended");
            act(() => {
                const listed = (
                    account: string,
                    name: string,
                    creatures: number,
                ) => ({
                    account,
                    name,
                    role: NightRole.Member,
                    creatures,
                    damage: creatures * 30,
                    flame: 0,
                    revives: 0,
                    leads: [],
                });
                addTrait(writer, roster, NightResultTrait, {
                    rows: [listed("ada", "ada", 27), listed("ben", "Ben", 31)],
                    wavesHeld: 4,
                    waves: 4,
                    kills: 58,
                    lowestFlame: 0.41,
                    seconds: 408,
                    potEach: 57,
                });
                const record = siege.get(SiegeTrait);
                if (record)
                    setTrait(writer, siege, SiegeTrait, {
                        ...record,
                        stage: SiegeStage.Held,
                        isSettled: true,
                    });
                night.step(1 / 60);
            });
            expect(
                view.getByRole("dialog", { name: "The night's result" }),
            ).not.toBeNull();
            const list = view.getByRole("table", { name: "The night's list" });
            const rows = within(list).getAllByRole("row").slice(1);
            expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
                "Ben",
                "You",
            ]);
            expect(rows[1]?.className).toContain("ll-own");
            const totals = view.getByRole("list", {
                name: "The night's totals",
            });
            expect(
                within(totals)
                    .getAllByRole("listitem")
                    .map((total) => total.getAttribute("aria-label")),
            ).toEqual([
                "Waves held: 4 / 4",
                "Creatures downed: 58",
                "Lowest flame: 41%",
                "Time: 6:48",
            ]);
            expect(readStatuses(view)).not.toContain("Night defended");
            expect(view.queryByText("Night defended")).not.toBeNull();
            //  The first press shows the plate whole, the next continues.
            pressSpace();
            expect(view.queryByText("Night defended")).not.toBeNull();
            continuePast();
            expect(view.queryByText("Night defended")).toBeNull();
        },
    );

    it(
        "holds a held night's result until its plate's rows reach the page, then shows it",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const roster = sealPagePlayer(night.world);
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 4,
                        waves: 4,
                        sealedRoster: roster,
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            //  The room wrote the result, which has not reached this page.
            act(() => {
                const sealed = roster.get(SealedRosterTrait);
                if (sealed)
                    setTrait(writer, roster, SealedRosterTrait, {
                        ...sealed,
                        accounts: [...sealed.accounts],
                        isResultKept: true,
                    });
                const record = siege.get(SiegeTrait);
                if (record)
                    setTrait(writer, siege, SiegeTrait, {
                        ...record,
                        stage: SiegeStage.Held,
                        isSettled: true,
                    });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).toBeNull();
            act(() => {
                addTrait(writer, roster, NightResultTrait, {
                    rows: [
                        {
                            account: "ada",
                            name: "ada",
                            role: NightRole.Member,
                            creatures: 9,
                            damage: 270,
                            flame: 0,
                            revives: 0,
                            leads: [],
                        },
                    ],
                    wavesHeld: 4,
                    waves: 4,
                    kills: 9,
                    lowestFlame: 0.6,
                    seconds: 240,
                    potEach: 57,
                });
                night.step(1 / 60);
            });
            const result = view.getByRole("dialog", {
                name: "The night's result",
            });
            expect(within(result).getByText("270")).not.toBeNull();
        },
    );

    it.each([
        { stage: SiegeStage.Lost, title: "Night lost", isPlate: true },
        {
            stage: SiegeStage.Retreat,
            title: "The night ended unfinished",
            isPlate: false,
        },
    ] as const)(
        "gives a night that ends $stage its own title, and the plate only where it was fought to its end, whose reveal takes a stray press",
        { timeout },
        async ({ stage, title, isPlate }) => {
            freezePageClock();
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const roster = sealPagePlayer(night.world);
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 3,
                        waves: 4,
                        sealedRoster: roster,
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                addTrait(writer, roster, NightResultTrait, {
                    //  Two listed, so the plate shows its list.
                    rows: [
                        {
                            account: "ada",
                            name: "ada",
                            role: NightRole.Member,
                            creatures: 12,
                            damage: 360,
                            flame: 0,
                            revives: 0,
                            leads: [],
                        },
                        {
                            account: "ben",
                            name: "Ben",
                            role: NightRole.Member,
                            creatures: 4,
                            damage: 120,
                            flame: 0,
                            revives: 0,
                            leads: [],
                        },
                    ],
                    wavesHeld: 2,
                    waves: 4,
                    kills: 12,
                    lowestFlame: 0,
                    seconds: 300,
                    potEach: 0,
                });
                const record = siege.get(SiegeTrait);
                if (record)
                    setTrait(writer, siege, SiegeTrait, {
                        ...record,
                        stage,
                        isSettled: true,
                    });
                night.step(1 / 60);
            });
            expect(view.queryByText(title)).not.toBeNull();
            const list = view.queryByRole("table", {
                name: "The night's list",
            });
            expect(list !== null).toBe(isPlate);
            //  A lost night pays nobody from the pot.
            if (list)
                expect(within(list).queryAllByText("None")).toHaveLength(2);
            //  A plate's first press completes its reveal and the next fresh
            //  one continues at once; a card with no reveal waits its moment.
            pressSpace();
            if (isPlate) {
                const shown = view.queryByRole("dialog", {
                    name: "The night's result",
                });
                expect(shown).not.toBeNull();
                expect(isPlateComplete(shown)).toBe(true);
                pressSpace();
            }
            expect(
                view.queryByRole("dialog", { name: "The night's result" }) ===
                    null,
            ).toBe(isPlate);
        },
    );

    it(
        "keeps a night's result after the room takes the night away, until Space",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 3,
                        waves: 3,
                        sealedRoster: sealPagePlayer(night.world),
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                const record = siege.get(SiegeTrait);
                if (record)
                    setTrait(writer, siege, SiegeTrait, {
                        ...record,
                        stage: SiegeStage.Held,
                    });
                night.step(1 / 60);
            });
            //  A settled night goes at once, as a ward night held at the
            //  dawn does on the next tick.
            act(() => {
                destroy(writer, siege);
                night.step(1);
            });
            expect(view.queryByText("Night defended")).not.toBeNull();
            act(() => night.jumpUnix(60));
            expect(view.queryByText("Night defended")).not.toBeNull();
            continuePast();
            expect(view.queryByText("Night defended")).toBeNull();
        },
    );

    it.each([
        ["a home night's", "Night defended", false],
        ["the Pine's", "The Pine's flame fell", true],
    ] as const)(
        "shows %s result to a page that joins within seconds of its end, and none to one that joins later",
        { timeout },
        async (_, title, isPine) => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            if (isPine) joinAtPine(night.world);
            const endAt = (agoSeconds: number) =>
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            stage: isPine ? SiegeStage.Lost : SiegeStage.Held,
                            waves: 3,
                            ...(isPine
                                ? { isSettled: true }
                                : {
                                      sealedRoster: sealPagePlayer(night.world),
                                  }),
                            endedAtSeconds:
                                readUnixSeconds(night.world) - agoSeconds,
                        }),
                        ...(isPine
                            ? [PineEventTrait({ end: PineEnd.Lost })]
                            : []),
                    ],
                });
            const old = endAt(lateCardSeconds + 1);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText(title)).toBeNull();
            //  One that ended a second before the page saw it shows, and
            //  waits for Space as any card does.
            act(() => {
                destroy(writer, old);
                endAt(1);
                night.step(1 / 60);
            });
            act(() => night.jumpUnix(60));
            expect(view.queryByText(title)).not.toBeNull();
            //  The Pine's plate shows whole on the first press.
            if (isPine) pressSpace();
            continuePast();
            expect(view.queryByText(title)).toBeNull();
        },
    );

    it(
        "names a Pine loss from the recorded deadline and final flame",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinAtPine(night.world);
            const writer = requireAuthority(night.world);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const loss = (flame: number, secondsLeft: number) => {
                const now = readGameSecondsAfter(night.world, 0);
                const siege = spawn(writer, {
                    traits: [
                        SiegeTrait({
                            stage: SiegeStage.Lost,
                            waves: 3,
                            flame,
                            endedAtSeconds: readUnixSeconds(night.world),
                        }),
                        PineEventTrait({
                            end: PineEnd.Lost,
                            endedAtSeconds: now,
                            deadlineAtSeconds: now + secondsLeft,
                        }),
                    ],
                });
                settlePineEnds(night.world);
                act(() => night.step(1 / 60));
                return siege;
            };
            const timedOut = loss(10, 0);
            expect(view.queryByText("The Pine's time ran out")).not.toBeNull();
            pressSpace();
            continuePast();
            destroy(writer, timedOut);
            const flameFell = loss(0, 20);
            expect(view.queryByText("The Pine's flame fell")).not.toBeNull();
            pressSpace();
            continuePast();
            destroy(writer, flameFell);
            loss(0, 0);
            expect(view.queryByText("The Pine's flame fell")).not.toBeNull();
        },
    );

    it(
        "holds the Pine's end until Space, as a home night's result",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinAtPine(night.world);
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Lost,
                        waves: 3,
                    }),
                    PineEventTrait({ end: PineEnd.Lost }),
                ],
            });
            settlePineEnds(night.world);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText("The Pine's flame fell")).not.toBeNull();
            act(() => night.jumpUnix(60));
            expect(view.queryByText("The Pine's flame fell")).not.toBeNull();
            //  The first press shows the plate whole, the next continues.
            pressSpace();
            expect(view.queryByText("The Pine's flame fell")).not.toBeNull();
            continuePast();
            expect(view.queryByText("The Pine's flame fell")).toBeNull();
        },
    );

    it(
        "judges the Pine's end only once the character's place arrives, so a join keeps its card",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinAtPine(night.world);
            const player = readLocalPlayer(night.world);
            const character = player && findCharacter(night.world, player);
            const place = character?.get(TransformTrait)?.position.clone();
            if (!character || !place) throw new Error("No local character.");
            removeTraitForTest(character, TransformTrait);
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({ stage: SiegeStage.Lost, waves: 3 }),
                    PineEventTrait({ end: PineEnd.Lost }),
                ],
            });
            settlePineEnds(night.world);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText("The Pine's flame fell")).toBeNull();
            act(() => addTraitForTest(character, TransformTrait));
            standAt(night, character, place.x, place.z);
            expect(view.queryByText("The Pine's flame fell")).not.toBeNull();
        },
    );

    it.each([
        { other: "the Pine", first: "home" },
        { other: "the Pine", first: "other" },
        { other: "another lantern", first: "home" },
        { other: "another lantern", first: "other" },
    ] as const)(
        "keeps the line's own night's result from $other's, whichever ends first: $first",
        { timeout },
        async ({ other: otherKind, first }) => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            const home = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        waves: 3,
                        sealedRoster: sealPagePlayer(night.world),
                    }),
                ],
            });
            const isPine = otherKind === "the Pine";
            const other = spawn(writer, {
                traits: [
                    SiegeTrait({ stage: SiegeStage.Wave, waves: 3 }),
                    ...(isPine ? [PineEventTrait({})] : []),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const endHome = () => {
                const record = home.get(SiegeTrait);
                if (record)
                    setTrait(writer, home, SiegeTrait, {
                        ...record,
                        stage: SiegeStage.Lost,
                    });
            };
            const endOther = () => {
                if (isPine) {
                    setTrait(writer, other, PineEventTrait, {
                        ...other.get(PineEventTrait)!,
                        end: PineEnd.Held,
                    });
                    settlePineEnds(night.world);
                } else
                    setTrait(writer, other, SiegeTrait, {
                        ...other.get(SiegeTrait)!,
                        stage: SiegeStage.Held,
                    });
            };
            act(() => {
                if (first === "home") endHome();
                else endOther();
                night.step(1 / 60);
            });
            act(() => night.step(1));
            act(() => {
                if (first === "home") endOther();
                else endHome();
                night.step(1 / 60);
            });
            //  Away from the Pine the line is the first lantern's night, so
            //  its result shows, never the other's newer or older one.
            expect(view.queryByText("Night lost")).not.toBeNull();
            expect(view.queryByText(/lantern stays level/)).not.toBeNull();
            expect(view.queryByText("The Pine held")).toBeNull();
            expect(view.queryByText("Night defended")).toBeNull();
        },
    );

    it.each(["the Pine", "another lantern"] as const)(
        "keeps the line's own night's result after the room takes it, while %s's night runs, until Space",
        { timeout },
        async (otherKind) => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            const home = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        waves: 3,
                        sealedRoster: sealPagePlayer(night.world),
                    }),
                ],
            });
            spawn(writer, {
                traits: [
                    SiegeTrait({ stage: SiegeStage.Wave, waves: 3 }),
                    ...(otherKind === "the Pine" ? [PineEventTrait({})] : []),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => {
                setTrait(writer, home, SiegeTrait, {
                    ...home.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                });
                night.step(1 / 60);
            });
            act(() => night.step(1));
            //  The room settles the night and takes it away: the line
            //  moves to the running night, under the kept result.
            act(() => {
                destroy(writer, home);
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            expect(view.queryByText(/lantern stays level/)).not.toBeNull();
            continuePast();
            expect(view.queryByText("Night lost")).toBeNull();
            expect(view.queryByText(/lantern stays level/)).toBeNull();
        },
    );

    it(
        "reads the Pine's event: the gather's countdown, then its wave and its flame's share",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            //  A newcomer whose group has held no night: the world's count
            //  is hidden from them, and the Pine's line is not.
            joinKeeper(night.world, { name: "ada" });
            const siege = spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Ready,
                        stageEndAtSeconds: readGameSecondsAfter(
                            night.world,
                            480,
                        ),
                        waves: 3,
                        flame: 100,
                        fullFlame: 100,
                    }),
                    PineEventTrait({}),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText("The Pine gathers")).not.toBeNull();
            expect(
                view.queryByText(`First wave in ${formatClock(480)}`),
            ).not.toBeNull();
            //  The Pine's line stands in the night's row, under the bar's
            //  time, which it never replaces.
            expect(
                within(view.getByLabelText("The night")).queryByText(
                    "The Pine gathers",
                ),
            ).not.toBeNull();
            act(() => {
                const record = siege.get(SiegeTrait);
                if (record)
                    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                        ...record,
                        stage: SiegeStage.Wave,
                        wave: 2,
                        flame: 162.5,
                        fullFlame: 325,
                    });
                night.step(1 / 60);
            });
            expect(view.queryByText("Wave 2 of 3")).not.toBeNull();
            expect(
                view
                    .queryByRole("meter", { name: "Flame" })
                    ?.getAttribute("aria-valuenow"),
            ).toBe("50");
            //  The third wave falls and the event calls its Warden: the
            //  last round stands in the wave's place from then on, its
            //  gaps counted down to the round and to its last wave. The
            //  Warden's name and numbers are its bar's.
            const gapSeconds = 12;
            const enter = (stage: SiegeStage, wave: number) =>
                act(() => {
                    const writer = requireAuthority(night.world);
                    const record = siege.get(SiegeTrait);
                    const event = siege.get(PineEventTrait);
                    if (!record || !event) throw new Error("No event.");
                    setTrait(writer, siege, SiegeTrait, {
                        ...record,
                        stage,
                        wave,
                        waves: pineWaves,
                        stageEndAtSeconds: readGameSecondsAfter(
                            night.world,
                            gapSeconds,
                        ),
                    });
                    setTrait(writer, siege, PineEventTrait, {
                        ...event,
                        wavesDone: 3,
                    });
                    night.step(1 / 60);
                });
            for (const [stage, wave, fact] of [
                [SiegeStage.Gap, 3, `Last round in ${formatClock(gapSeconds)}`],
                [SiegeStage.Wave, 4, "Last round"],
                [SiegeStage.Gap, 4, `Last wave in ${formatClock(gapSeconds)}`],
                [SiegeStage.Wave, 5, "Last round"],
            ] as const) {
                enter(stage, wave);
                expect(view.queryByText(fact)).not.toBeNull();
                expect(view.queryByText(/^Wave /)).toBeNull();
                expect(view.queryByText(pineBossName)).toBeNull();
            }
        },
    );
    it(
        "counts the Pine's gather to its own end in the dusk, not to the nightfall",
        { timeout },
        async () => {
            //  Ten seconds into the dusk, the gather 10 s from its end.
            const night = await openNight({
                second: dawnSeconds + daySeconds + 10,
            });
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Ready,
                        stageEndAtSeconds: readGameSecondsAfter(
                            night.world,
                            10,
                        ),
                        waves: 3,
                        flame: 100,
                        fullFlame: 100,
                    }),
                    PineEventTrait({}),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(
                view.queryByText(`First wave in ${formatClock(10)}`),
            ).not.toBeNull();
        },
    );
    it("counts the Pine's gap down to its next wave", { timeout }, async () => {
        const night = await openNight({ second: cycleSeconds - 600 });
        spawn(requireAuthority(night.world), {
            traits: [
                SiegeTrait({
                    stage: SiegeStage.Gap,
                    stageEndAtSeconds: readGameSecondsAfter(night.world, 25),
                    wave: 1,
                    waves: 3,
                    flame: 80,
                    fullFlame: 100,
                }),
                PineEventTrait({}),
            ],
        });
        const view = render(
            <WorldProvider world={night.world}>
                <DayTrack />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => night.step(1 / 60));
        expect(view.queryByText(`Wave 2 in ${formatClock(25)}`)).not.toBeNull();
        expect(view.queryByText("Wave 1 of 3")).toBeNull();
    });
    it(
        "offers a newcomer outside the Pine's dark the fight or the plot while its event runs, and drops the offer once the newcomer steps in",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            const pine = spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        wave: 1,
                        waves: 3,
                        flame: 100,
                        fullFlame: 100,
                    }),
                    PineEventTrait({}),
                ],
            });
            const { x, z } = gameValley.pine;
            //  The arrival's distance, 1 m past the dark.
            const character = spawnBareCharacter(night.world, {
                position: new Vector3(x + pineDarkRadius + 1, 0, z),
                facing: 0,
                health: HealthTrait.schema,
            });
            const cy = addPlayer(night.world, {
                name: "cy",
                account: "cy",
                controlled: character,
            });
            //  The first lesson, which would hold the news row.
            addOrSetTrait(writer, cy, LessonsSeenTrait, {
                seen: [Lesson.Move],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            //  Before the first wave no column marks the dark: the Pine is
            //  the way in.
            expect(view.queryByText(newcomerGatherOffer)).not.toBeNull();
            const event = pine.get(PineEventTrait);
            if (!event) throw new Error("No Pine's event.");
            act(() => {
                setTrait(writer, pine, PineEventTrait, {
                    ...event,
                    firstWaveAtSeconds: 0,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText(newcomerGatherOffer)).toBeNull();
            expect(view.queryByText(newcomerOffer)).not.toBeNull();
            //  A step into the dark is the choice made.
            standAt(night, character, x + pineDarkRadius - 1, z);
            act(() => night.step(1 / 60));
            expect(view.queryByText(newcomerOffer)).toBeNull();
        },
    );

    /** Stands `character` at `x`, `z` on `night`'s ground, as the room
     *  moves it, and steps a tick. */
    function standAt(
        night: Awaited<ReturnType<typeof openNight>>,
        character: Entity,
        x: number,
        z = 0,
    ) {
        act(() => {
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) =>
                    void teleport(step, character, {
                        position: { x, y: 0, z },
                    }),
            );
        });
    }

    /** A lantern of `name`'s group at `level` and `position`, `name`
     *  joined as the page's player, and its night with `record`'s
     *  fields, `name` sealed on its roster as its first wave started. */
    function spawnOwnNight(
        world: WritableWorld,
        name: string,
        record: Parameters<typeof SiegeTrait>[0],
        level: 1 | 2 = 2,
        position: readonly [number, number, number] = [0, 0, 0],
        planter = name,
    ) {
        joinKeeper(world, { name });
        const lantern = spawnTestLantern(world, {
            leader: name,
            planter,
            level,
            position,
        });
        const authority = requireAuthority(world);
        return spawn(authority, {
            traits: [
                SiegeTrait({
                    lantern,
                    sealedRoster: spawnSealedRoster(authority, [name]),
                    ...record,
                }),
            ],
        });
    }

    /** Writes on `siege` the record its bell would have, the page's player
     *  its ringer alone on the list, so its settlement's pay reaches them
     *  and no return stands their character at the lantern. */
    function recordNight(
        world: WritableWorld,
        siege: Entity,
        fields: Partial<TraitRecord<typeof NightRecordTrait>>,
    ) {
        const writer = requireAuthority(world);
        const roster = siege.get(SiegeTrait)?.sealedRoster;
        if (!roster) throw new Error("No roster.");
        const id = "7@0.0,0.0#1.000";
        setTrait(writer, roster, SealedRosterTrait, {
            accounts: [...(roster.get(SealedRosterTrait)?.accounts ?? [])],
            night: id,
        });
        addOrSetTrait(writer, siege, NightRecordTrait, {
            ...NightRecordTrait.schema,
            id,
            list: [{ account: "ada", role: NightRole.Member }],
            staker: "ada",
            stake: {},
            deposits: [],
            sources: [],
            ...fields,
        });
        const player = readLocalPlayer(world);
        const character = player && findCharacter(world, player);
        if (character)
            addOrSetTrait(writer, character, NightPlacedTrait, {
                nights: [id],
            });
    }

    it(
        "teaches the first night's lessons and pulses the bar at each bite for the night's own players, never for a bystander in the valley",
        { timeout },
        async () => {
            const record = {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 1,
                waves: 3,
            } as const;
            for (const isOwn of [true, false]) {
                const night = await openNight({
                    second: cycleSeconds - nightSeconds + 60,
                });
                let siege: Entity;
                if (isOwn) siege = spawnOwnNight(night.world, "ada", record);
                else {
                    joinKeeper(night.world, { name: "bea" });
                    const lantern = spawnTestLantern(night.world, {
                        leader: "ada",
                        level: 1,
                    });
                    siege = spawn(requireAuthority(night.world), {
                        traits: [SiegeTrait({ lantern, ...record })],
                    });
                }
                const view = render(
                    <WorldProvider world={night.world}>
                        <DayTrack />
                    </WorldProvider>,
                );
                act(() => night.step(1 / 60));
                //  The aim's lesson, the first wave's line: a bystander may
                //  meet another, such as the walk's.
                expect(
                    /to shoot\.$/.test(
                        view.queryByLabelText("Lesson")?.textContent ?? "",
                    ),
                ).toBe(isOwn);
                //  The wave's dimming is a defender's alone.
                expect(
                    document.documentElement.dataset.llWave !== undefined,
                ).toBe(isOwn);
                act(() => {
                    const was = siege.get(SiegeTrait);
                    if (!was) throw new Error("No night.");
                    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                        ...was,
                        bites: {
                            [BiteKind.Runner]: { count: 1, share: 1 / 3 },
                        },
                    });
                    night.step(1 / 60);
                });
                expect(
                    view
                        .getByRole("meter", { name: "Lantern flame" })
                        .classList.contains("ll-bit"),
                ).toBe(isOwn);
                view.unmount();
            }
        },
    );

    it(
        "says the lead's line to the night's own players alone, never to a bystander in the valley",
        { timeout },
        async () => {
            //  A night past the first, whose card holds its whole lead.
            const record = {
                stage: SiegeStage.Ready,
                level: 3,
                wave: 0,
                waves: 3,
            } as const;
            for (const isOwn of [true, false]) {
                const night = await openNight({
                    second: cycleSeconds - nightSeconds + 60,
                });
                if (isOwn) spawnOwnNight(night.world, "ada", record);
                else {
                    joinKeeper(night.world, { name: "bea" });
                    const lantern = spawnTestLantern(night.world, {
                        leader: "ada",
                        level: 1,
                    });
                    spawn(requireAuthority(night.world), {
                        traits: [SiegeTrait({ lantern, ...record })],
                    });
                }
                const view = render(
                    <WorldProvider world={night.world}>
                        <DayTrack />
                    </WorldProvider>,
                );
                act(() => night.step(1 / 60));
                expect(view.queryByText("Protect your lantern") !== null).toBe(
                    isOwn,
                );
                view.unmount();
            }
        },
    );

    it(
        "says nothing of a home's night that is not ready while a group's first night waits for the starter's bandages, as the room refuses it, then that it is ready",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinKeeper(night.world, { name: "ada" });
            //  A group that never rang: its first bell waits on bandages.
            spawnTestLantern(night.world, {
                leader: "ada",
                level: 1,
                hasRung: false,
            });
            const ada = readLocalPlayer(night.world);
            const character = ada && findCharacter(night.world, ada);
            if (!character) throw new Error("No local character.");
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            standAt(night, character, 2);
            const readBell = () =>
                view.queryByRole("group", { name: "The next night" })
                    ?.textContent ?? "";
            //  Past the bill's next look at who stands in the ring. The
            //  lantern's window says what a night not ready needs.
            act(() => night.step(0.3));
            expect(readBell()).toBe("");
            act(() => {
                addItem(requireAuthority(night.world), character, {
                    item: BenchItem.Bandage,
                    count: 2,
                });
                night.step(1 / 60);
            });
            expect(readBell()).toBe("Tonight is ready: ring the bell");
        },
    );

    it(
        "draws what the home's setup still needs in one line under the time, and leaves the night's row empty",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const { character } = joinKeeper(night.world, { name: "ada" });
            const home = spawnTestLantern(night.world, {
                leader: "ada",
                level: 6,
                hasRung: true,
            });
            addTrait(
                requireAuthority(night.world),
                readTestGroup(home),
                LanternDepositTrait,
                {
                    puts: [
                        { account: "ada", material: Material.Ember, count: 5 },
                    ],
                },
            );
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            standAt(night, character, 2);
            //  Past the bill's next look at who stands in the ring.
            act(() => night.step(0.3));
            const tag = view.getByRole("group", { name: "Your home's night" });
            //  Five embers in of the rise to level 7: its spark and several
            //  materials still short.
            expect(tag.textContent).toBe(
                "Tonight needs a spark and more materials",
            );
            expect(tag.closest(".ll-day-night")).not.toBeNull();
            expect(view.getByLabelText("The night").childElementCount).toBe(0);
        },
    );

    it(
        "shows the time alone on the bar from anywhere, the home's light included, with no level at rest",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinKeeper(night.world, { name: "ada" });
            spawnTestLantern(night.world, { leader: "ada", level: 4 });
            const ada = readLocalPlayer(night.world);
            const character = ada && findCharacter(night.world, ada);
            if (!character) throw new Error("No local character.");
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const readStrips = () =>
                view
                    .queryAllByRole("group", { name: "Your home lantern" })
                    .map((strip) => strip.textContent);
            for (const x of [2, 300]) {
                standAt(night, character, x);
                //  Past the bill's next look at who stands in the ring.
                act(() => night.step(0.3));
                expect(readStrips(), `at ${x} m`).toEqual([]);
                expect(view.getByRole("timer")).toHaveAccessibleName(
                    /^Nightfall in /,
                );
            }
        },
    );

    it(
        "shows the home's level on the bar for a few seconds once it rises, then the time alone",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinKeeper(night.world, { name: "ada" });
            const lantern = spawnTestLantern(night.world, {
                leader: "ada",
                level: 4,
            });
            const group = lantern.get(LanternTrait)?.group;
            if (!group) throw new Error("No group.");
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const readStrips = () =>
                view
                    .queryAllByRole("group", { name: "Your home lantern" })
                    .map((strip) => strip.textContent);
            act(() => night.step(0.5));
            expect(readStrips()).toEqual([]);
            act(() => {
                setGroupRecord(requireAuthority(night.world), group, {
                    level: 5,
                });
                night.step(1);
            });
            expect(readStrips()).toEqual(["5Level 5"]);
            act(() => night.step(6));
            expect(readStrips()).toEqual([]);
        },
    );

    it(
        "shows a rise that lands while the tag is hidden, as a held night's does, once it can show",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const draw = (level: number, isHidden: boolean) => (
                <WorldProvider world={night.world}>
                    <RisenLevelTag level={level} isHidden={isHidden} />
                </WorldProvider>
            );
            const view = render(draw(4, false));
            onTestFinished(view.unmount);
            const read = () =>
                view.queryByRole("group", { name: "Your home lantern" })
                    ?.textContent ?? null;
            view.rerender(draw(5, true));
            act(() => night.step(10));
            expect(read()).toBeNull();
            view.rerender(draw(5, false));
            act(() => night.step(1));
            expect(read()).toBe("5Level 5");
            act(() => night.step(6));
            expect(read()).toBeNull();
        },
    );

    it(
        "shows a single waiting line beside the home lantern",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinKeeper(night.world, { name: "ada" });
            const lantern = spawnTestLantern(night.world, {
                leader: "ada",
                level: 4,
            });
            const ada = readLocalPlayer(night.world);
            const character = ada && findCharacter(night.world, ada);
            if (!character) throw new Error("No local character.");
            spawn(requireAuthority(night.world), {
                traits: [BellWaitTrait({ lantern, ahead: 1 })],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            standAt(night, character, 2);
            act(() => night.step(0.3));
            expect(
                view.getByText("2nd in line. Then 60 s to start."),
            ).toBeTruthy();
            expect(view.queryByText("Night waits")).toBeNull();
        },
    );

    it(
        "shows no level at rest, to a party with no home, a packed home or a dark one",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinKeeper(night.world, { name: "ada" });
            const writer = requireAuthority(night.world);
            const group = spawnTestGroup(night.world, { level: 4 });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const readStrips = () => {
                act(() => night.step(0.5));
                return view
                    .queryAllByRole("group", { name: "Your home lantern" })
                    .map((strip) => strip.textContent);
            };
            expect(readStrips()).toEqual([]);
            const packed = spawn(writer, {
                traits: [
                    PackedLanternTrait({ group, outAtSeconds: 0, stacks: [] }),
                ],
            });
            expect(readStrips()).toEqual([]);
            destroy(writer, packed);
            expect(readStrips()).toEqual([]);
            spawnTestLantern(night.world, {
                group,
                level: 4,
                position: [400, 0, 0],
                emptyAtSeconds: 0,
            });
            expect(readStrips()).toEqual([]);
        },
    );

    it(
        "shows a resting bell's clock under the time, outside the home's light too",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            joinKeeper(night.world, { name: "ada" });
            const lantern = spawnTestLantern(night.world, {
                leader: "ada",
                level: 5,
            });
            const group = lantern.get(LanternTrait)?.group;
            const ada = readLocalPlayer(night.world);
            const character = ada && findCharacter(night.world, ada);
            if (!group || !character) throw new Error("No home or character.");
            setGroupRecord(requireAuthority(night.world), group, {
                restEndsAtSeconds: readUnixSeconds(night.world) + 120,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            for (const x of [2, 300]) {
                standAt(night, character, x);
                expect(
                    view.getByRole("group", { name: "The next night" })
                        .textContent,
                    `at ${x} m`,
                ).toMatch(/^Bell rests(2:00|1:59)$/);
            }
        },
    );

    it(
        "shows no home's level beside a neighbour's night, in a night the player holds, their group's or one they help, or with no home",
        { timeout },
        async () => {
            const record = {
                stage: SiegeStage.Wave,
                level: 7,
                wave: 1,
                waves: 3,
            } as const;
            const readLevels = async (
                isOwn: boolean,
                hasHome: boolean,
                isHelped = false,
            ) => {
                const night = await openNight({
                    second: cycleSeconds - nightSeconds + 60,
                });
                if (isOwn) spawnOwnNight(night.world, "ada", record);
                else {
                    joinKeeper(night.world, { name: "ada" });
                    if (hasHome)
                        spawnTestLantern(night.world, {
                            leader: "ada",
                            level: 4,
                            position: [200, 0, 0],
                        });
                    const lantern = spawnTestLantern(night.world, {
                        leader: "bea",
                        level: 6,
                    });
                    spawn(requireAuthority(night.world), {
                        traits: [
                            SiegeTrait({
                                lantern,
                                sealedRoster: spawnSealedRoster(
                                    requireAuthority(night.world),
                                    isHelped ? ["bea", "ada"] : ["bea"],
                                ),
                                ...record,
                            }),
                        ],
                    });
                }
                const view = render(
                    <WorldProvider world={night.world}>
                        <DayTrack />
                    </WorldProvider>,
                );
                act(() => night.step(1 / 60));
                //  The night's own strip stands in each.
                view.getByRole("group", { name: "The lantern's night" });
                const strips = view
                    .queryAllByRole("group", { name: "Your home lantern" })
                    .map((strip) => strip.textContent);
                view.unmount();
                return strips;
            };
            expect(await readLevels(false, true)).toEqual([]);
            expect(await readLevels(false, true, true)).toEqual([]);
            expect(await readLevels(true, true)).toEqual([]);
            expect(await readLevels(false, false)).toEqual([]);
        },
    );

    it(
        "keeps the bar for a bystander shown a neighbour's night",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            joinKeeper(night.world, { name: "ada" });
            const lantern = spawnTestLantern(night.world, {
                leader: "bea",
                level: 6,
            });
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        lantern,
                        sealedRoster: spawnSealedRoster(
                            requireAuthority(night.world),
                            ["bea"],
                        ),
                        stage: SiegeStage.Wave,
                        level: 7,
                        wave: 1,
                        waves: 3,
                    }),
                ],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            view.getByRole("group", { name: "The lantern's night" });
            expect(view.container.querySelector(".ll-holding")).toBeNull();
        },
    );

    /** Ada's night at her lantern at `x`, lost and settled with her page
     *  rendered, its card up. */
    async function openLostCard(
        record: Partial<Parameters<typeof SiegeTrait>[0]> = {},
        { x = 40, standAtX = 42, extra = null as ReactNode } = {},
    ) {
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 60,
        });
        const writer = requireAuthority(night.world);
        const siege = spawnOwnNight(
            night.world,
            "ada",
            {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 2,
                waves: 3,
                night: ownNight,
                ...record,
            },
            2,
            [x, 0, 0],
        );
        const ada = readLocalPlayer(night.world);
        const character = ada && findCharacter(night.world, ada);
        if (!ada || !character) throw new Error("No local player.");
        const view = render(
            <WorldProvider world={night.world}>
                <DayTrack />
                {extra}
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(() => night.step(1 / 60));
        standAt(night, character, standAtX);
        act(() => {
            setTrait(writer, siege, SiegeTrait, {
                ...siege.get(SiegeTrait)!,
                stage: SiegeStage.Lost,
                lostTo: SiegeLoss.Flame,
                //  Its column has drawn back, so the room frees the bell.
                endedAtSeconds:
                    readUnixSeconds(night.world) - columnLeaveSeconds,
                isSettled: true,
            });
            night.step(1 / 60);
        });
        return { night, writer, siege, character, view };
    }

    it(
        "stands the card in the engine's modal: the cursor free, Space owned by the card's own action, and the card yielding to a window and to the knockout screen",
        { timeout },
        async () => {
            const { night, writer, character, view } = await openLostCard(
                {},
                { extra: <CrouchProbe /> },
            );
            //  The page's key table binds the game's keys.
            onTestFinished(trackMovementKeys(window, night.world));
            const dialog = () =>
                view.queryByRole("dialog", { name: "The night's result" });
            expect(dialog()).not.toBeNull();
            expect(useCursor.getState().freed).toBe(true);
            //  The card's own action holds the focus.
            expect(document.activeElement?.textContent).toMatch(
                /Back to the lantern/,
            );
            //  The card holds the input: a game key reaches no binding.
            const key = (type: string, code: string) =>
                act(() => {
                    (document.activeElement ?? document.body).dispatchEvent(
                        new KeyboardEvent(type, { code, bubbles: true }),
                    );
                });
            const crouchKey = readFirstKey(characters.inputs.crouch);
            expect(crouchKey).not.toBe("");
            key("keydown", crouchKey);
            expect(isCrouchHeld).toBe(false);
            key("keyup", crouchKey);
            //  A window opened over it shows, and the card comes back.
            act(() => setCardOpen("lantern", OpenCardKind.Station));
            expect(dialog()).toBeNull();
            expect(document.documentElement.dataset.llCard).toBe("station");
            act(() => setCardOpen("lantern", null));
            expect(dialog()).not.toBeNull();
            //  So does the knockout screen.
            act(() => {
                addTrait(writer, character, DownedTrait);
                night.step(1 / 60);
            });
            expect(dialog()).toBeNull();
            act(() => {
                removeTrait(writer, character, DownedTrait);
                night.step(1 / 60);
            });
            expect(dialog()).not.toBeNull();
            //  The jump's key continues, wherever the player bound it, once
            //  the card has stood its moment, with the focus off its
            //  buttons, such as after a click on the dim world; on its
            //  focused button, Space is the button's own press.
            pageAheadMs += continueAfterMs;
            const jumpKey = readFirstKey(characters.inputs.jump);
            act(() => {
                (document.activeElement as HTMLElement | null)?.blur();
            });
            key("keydown", jumpKey);
            key("keyup", jumpKey);
            expect(dialog()).toBeNull();
            expect(useCursor.getState().freed).toBe(false);
            //  With the card gone, the game's keys reach it again.
            key("keydown", crouchKey);
            expect(isCrouchHeld).toBe(true);
            key("keyup", crouchKey);
        },
    );

    /** Ada's night at her lantern, held and settled with Ben beside her. */
    async function openHeldResult(
        isFightRunning = false,
        beforeHold?: (view: ReturnType<typeof render>) => void,
        isRise = false,
    ) {
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 60,
        });
        const writer = requireAuthority(night.world);
        const siege = spawnOwnNight(
            night.world,
            "ada",
            {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 3,
                waves: 3,
                night: ownNight,
            },
            2,
            [40, 0, 0],
        );
        const ada = readLocalPlayer(night.world);
        const character = ada && findCharacter(night.world, ada);
        if (!ada || !character) throw new Error("No local player.");
        const view = render(
            <WorldProvider world={night.world}>
                <DayTrack />
                <CrouchProbe />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        //  The page's key table binds the game's keys.
        onTestFinished(trackMovementKeys(window, night.world));
        act(() => night.step(1 / 60));
        standAt(night, character, 42);
        const other = isFightRunning
            ? spawn(writer, {
                  traits: [
                      SiegeTrait({
                          stage: SiegeStage.Wave,
                          wave: 1,
                          waves: 2,
                          shadesLeft: 1,
                          spawnAtSeconds: readGameSecondsAfter(night.world, 30),
                          lantern: spawnTestLantern(night.world, {
                              leader: "bea",
                              position: [90, 0, 0],
                          }),
                          sealedRoster: spawnSealedRoster(writer, ["ada"]),
                      }),
                  ],
              })
            : null;
        beforeHold?.(view);
        act(() => {
            //  A held rise raises the group, and its plate names what the
            //  level opened.
            if (isRise) {
                recordNight(night.world, siege, {
                    isRise: true,
                    outcome: NightOutcome.Held,
                });
                const group = siege
                    .get(SiegeTrait)
                    ?.lantern?.get(LanternTrait)?.group;
                if (group) setGroupRecord(writer, group, { level: 2 });
            }
            const roster = siege.get(SiegeTrait)?.sealedRoster;
            if (!roster) throw new Error("No roster.");
            const listed = (account: string, name: string, damage: number) => ({
                account,
                name,
                role: NightRole.Member,
                creatures: damage / 30,
                damage,
                flame: 0,
                revives: 0,
                leads: [],
            });
            addTrait(writer, roster, NightResultTrait, {
                rows: [listed("ada", "ada", 810), listed("ben", "Ben", 1230)],
                wavesHeld: 3,
                waves: 3,
                kills: 68,
                lowestFlame: 0.41,
                seconds: 408,
                potEach: 57,
            });
            setTrait(writer, siege, SiegeTrait, {
                ...siege.get(SiegeTrait)!,
                stage: SiegeStage.Held,
                endedAtSeconds: readUnixSeconds(night.world),
                isSettled: true,
            });
            night.step(1 / 60);
        });
        const dialog = () =>
            view.queryByRole("dialog", { name: "The night's result" });
        return { night, writer, siege, other, dialog, view };
    }

    it.each(["keyboard", "mouse", "touch"])(
        "completes a held plate's reveal with one %s press and closes it with the next, and reopens it complete, only on G",
        { timeout },
        async (input) => {
            if (input === "touch") {
                vi.stubGlobal("matchMedia", (media: string) => ({
                    media,
                    matches: media === "(pointer: coarse)",
                    addEventListener: vi.fn(),
                    removeEventListener: vi.fn(),
                }));
                onTestFinished(() => {
                    vi.unstubAllGlobals();
                });
            }
            freezePageClock();
            const { night, writer, siege, dialog } = await openHeldResult();
            expect(dialog()).not.toBeNull();
            expect(isPlateComplete(dialog())).toBe(false);
            //  A pointer completes the reveal from anywhere on the plate,
            //  and closes it only on the action, once it shows.
            const press = (isAction: boolean) => {
                if (input === "keyboard") return pressSpace();
                const plate = dialog();
                if (!plate) throw new Error("No result plate.");
                const target = isAction
                    ? within(plate).getByRole("button", { name: /Continue/ })
                    : within(plate).getByRole("table", {
                          name: "The night's list",
                      });
                if (input === "touch") {
                    fireEvent.pointerDown(target, { pointerType: "touch" });
                    fireEvent.pointerUp(target, { pointerType: "touch" });
                }
                fireEvent.click(target);
            };
            press(false);
            expect(dialog()).not.toBeNull();
            expect(isPlateComplete(dialog())).toBe(true);
            press(true);
            expect(dialog()).toBeNull();
            act(() => {
                destroy(writer, siege);
                night.step(1 / 60);
            });
            expect(dialog()).toBeNull();
            act(() => night.step(1));
            pressResultKey();
            //  Reopened at its final plate, with no reveal to sit through.
            expect(isPlateComplete(dialog())).toBe(true);
            press(true);
            act(() => night.step(1 / 60));
            expect(dialog()).toBeNull();
        },
    );

    it(
        "offers the menu's row for a held result while G could reopen it, and the row reopens it complete",
        { timeout },
        async () => {
            onTestFinished(() => useMenu.setState({ open: false }));
            const { night, writer, siege, dialog } = await openHeldResult();
            expect(useResultReopen.getState().reopen).toBeNull();
            pressSpace();
            pressSpace();
            expect(dialog()).toBeNull();
            act(() => {
                destroy(writer, siege);
                night.step(1 / 60);
            });
            act(() => night.step(1));
            //  The row stands while the menu is open, where G does not.
            act(() => useMenu.setState({ open: true }));
            const reopen = useResultReopen.getState().reopen;
            if (!reopen) throw new Error("No reopen offered.");
            //  The menu's press: it closes, then the row's own press runs
            //  in the same click.
            act(() => {
                useMenu.getState().closeMenu();
                reopen();
            });
            expect(isPlateComplete(dialog())).toBe(true);
            //  While the result shows, the menu offers no row for it.
            expect(useResultReopen.getState().reopen).toBeNull();
            pressSpace();
            act(() => night.step(1 / 60));
            expect(dialog()).toBeNull();
            expect(useResultReopen.getState().reopen).not.toBeNull();
            //  The player's next own night withdraws it, as it does G.
            act(() => {
                spawnOwnNight(
                    night.world,
                    "ada",
                    {
                        stage: SiegeStage.Wave,
                        level: 2,
                        wave: 1,
                        waves: 3,
                        night: ownNight + 1,
                    },
                    2,
                    [40, 0, 0],
                );
                night.step(1 / 60);
            });
            expect(useResultReopen.getState().reopen).toBeNull();
        },
    );

    it(
        "opens the lantern levels from the ladder's key on a held rise's plate, which its Unlocked row names, while the plate holds the input",
        { timeout },
        async () => {
            useLadderScreen.setState({ isOpen: false });
            onTestFinished(() => useLadderScreen.setState({ isOpen: false }));
            const { dialog } = await openHeldResult(false, undefined, true);
            pressSpace();
            const plate = dialog();
            if (!plate) throw new Error("No result plate.");
            expect(isPlateComplete(plate)).toBe(true);
            expect(
                within(plate).getByRole("button", { name: /Lantern levels/ }),
            ).not.toBeNull();
            //  The dialog's own action holds the focus, as on the page.
            const focused = document.activeElement;
            if (!focused) throw new Error("Nothing focused.");
            act(() => {
                focused.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        code: "KeyU",
                        bubbles: true,
                        cancelable: true,
                    }),
                );
            });
            expect(useLadderScreen.getState().isOpen).toBe(true);
        },
    );

    it(
        "lands a plate that missed frames where its clock stands: each count at its own point, no backlog of knocks, and the level rung once",
        { timeout },
        async () => {
            freezePageClock();
            const { dialog } = await openHeldResult();
            const plate = () => {
                const shown = dialog();
                if (!shown) throw new Error("No result plate.");
                return shown;
            };
            const sounds = () =>
                vi.mocked(playSound).mock.calls.map(([url]) => url);
            vi.mocked(playSound).mockClear();
            const pay = () =>
                within(plate()).getByRole("group", { name: "You win" })
                    .textContent;
            //  One frame lands past the second and last row: the page was
            //  away for all of it.
            const { firstMs, rowStepMs, groupGapMs, totalStepMs } =
                plateBeatTimes;
            await advancePageClock(
                firstMs +
                    plateBeatTimes.levelGapMs +
                    3 * totalStepMs +
                    groupGapMs +
                    groupGapMs +
                    rowStepMs +
                    plateSoundLateMs +
                    50,
            );
            expect(sounds()).toEqual([resultLevelSound]);
            const landedPay = pay();
            await advancePageClock(plateBeatTimes.actionGapMs + 1_000);
            expect(isPlateComplete(dialog())).toBe(true);
            //  The pay stood at its value from that frame: its count had
            //  ended by its own time, so nothing counted again from zero.
            expect(pay()).toBe(landedPay);
            expect(sounds()).toEqual([resultLevelSound]);
        },
    );

    it(
        "lands a held plate a beat at a time, each with its sound, from the top down: the title alone, the level, the totals, the pay, each row and Continue",
        { timeout },
        async () => {
            freezePageClock();
            const { dialog } = await openHeldResult();
            const plate = () => {
                const shown = dialog();
                if (!shown) throw new Error("No result plate.");
                return shown;
            };
            const parts = () => ({
                title: isShown(
                    within(plate()).getByRole("heading", { level: 2 }),
                ),
                first: isShown(
                    within(plate()).getByRole("row", { name: "Ben" }),
                ),
                second: isShown(
                    within(plate()).getByRole("row", { name: "You" }),
                ),
                totals: isShown(
                    within(plate()).getByRole("list", {
                        name: "The night's totals",
                    }),
                ),
                pay: isShown(
                    within(plate()).getByRole("group", { name: "You win" }),
                ),
                level: isShown(plate().querySelector(".ll-plate-hero")!),
                action: isShown(
                    within(plate()).getByRole("button", { name: /Continue/ }),
                ),
            });
            const sounds = () =>
                vi.mocked(playSound).mock.calls.map(([url]) => url);
            vi.mocked(playSound).mockClear();
            expect(parts()).toEqual({
                title: true,
                first: false,
                second: false,
                totals: false,
                pay: false,
                level: false,
                action: false,
            });
            //  The level, four totals, the pay, two rows and Continue, at
            //  the times src/hud/plateBeats.ts sets.
            const { firstMs, levelGapMs, rowStepMs, groupGapMs, totalStepMs } =
                plateBeatTimes;
            await advancePageClock(firstMs + 1);
            expect(parts()).toMatchObject({ level: true, totals: false });
            expect(sounds()).toEqual([resultLevelSound]);
            await advancePageClock(levelGapMs);
            expect(parts()).toMatchObject({ totals: true, pay: false });
            //  A frame for each total, as a page draws them: a frame that
            //  lands several at once sounds only those still on time.
            for (let total = 1; total < 4; total++)
                await advancePageClock(totalStepMs);
            await advancePageClock(groupGapMs);
            expect(parts()).toMatchObject({ pay: true, first: false });
            await advancePageClock(groupGapMs);
            expect(parts()).toMatchObject({ first: true, second: false });
            await advancePageClock(rowStepMs);
            expect(parts()).toMatchObject({ second: true, action: false });
            expect(
                sounds().filter((url) => url === resultLevelSound),
            ).toHaveLength(1);
            await advancePageClock(plateBeatTimes.actionGapMs);
            expect(parts().action).toBe(true);
            expect(isPlateComplete(dialog())).toBe(true);
            //  A row and a total knock, the pay and the level each sound.
            expect(
                sounds().filter((url) => url === resultRowSound),
            ).toHaveLength(2 + 4 + 1);
        },
    );

    it(
        "shows a held plate whole on the first press, its numbers at their values, and rings the level it skipped to once",
        { timeout },
        async () => {
            freezePageClock();
            const { dialog } = await openHeldResult();
            vi.mocked(playSound).mockClear();
            pressSpace();
            const plate = dialog();
            if (!plate) throw new Error("No result plate.");
            expect(isPlateComplete(plate)).toBe(true);
            expect(
                within(plate).getByRole("listitem", { name: "Time: 6:48" })
                    .textContent,
            ).toContain("6:48");
            const levels = () =>
                vi
                    .mocked(playSound)
                    .mock.calls.filter(([url]) => url === resultLevelSound);
            expect(levels()).toHaveLength(1);
            //  The clock running on past the reveal sounds nothing more.
            await advancePageClock(10_000);
            expect(levels()).toHaveLength(1);
        },
    );

    it(
        "lets neither a Space held into the plate nor its repeats complete or close it, and completes it on the next fresh press",
        { timeout },
        async () => {
            freezePageClock();
            const { dialog } = await openHeldResult();
            const focused = document.activeElement;
            if (!(focused instanceof HTMLButtonElement))
                throw new Error("No focus on the plate's action.");
            for (let repeat = 0; repeat < 3; repeat++) {
                const held = new KeyboardEvent("keydown", {
                    code: "Space",
                    key: " ",
                    repeat: true,
                    bubbles: true,
                    cancelable: true,
                });
                act(() => {
                    focused.dispatchEvent(held);
                });
                //  The browser presses no button for a key the page took.
                expect(held.defaultPrevented).toBe(true);
            }
            expect(dialog()).not.toBeNull();
            expect(isPlateComplete(dialog())).toBe(false);
            pressSpace();
            expect(isPlateComplete(dialog())).toBe(true);
            pressSpace();
            expect(dialog()).toBeNull();
        },
    );

    it.each(["Enter", "NumpadEnter"])(
        "lets the repeats of a held %s, which the chat's binding leaves to the page, press nothing on the plate",
        { timeout },
        async (code) => {
            freezePageClock();
            const { dialog } = await openHeldResult();
            const focused = document.activeElement;
            if (!(focused instanceof HTMLButtonElement))
                throw new Error("No focus on the plate's action.");
            const held = new KeyboardEvent("keydown", {
                code,
                key: "Enter",
                repeat: true,
                bubbles: true,
                cancelable: true,
            });
            act(() => {
                focused.dispatchEvent(held);
            });
            //  The browser presses a button on each Enter it keeps.
            expect(held.defaultPrevented).toBe(true);
            expect(isPlateComplete(dialog())).toBe(false);
        },
    );

    it(
        "shows the finished plate at once under reduced motion, which one press closes",
        { timeout },
        async () => {
            useSettings.setState({ reducedMotion: true });
            onTestFinished(() => {
                useSettings.setState({ reducedMotion: null });
            });
            freezePageClock();
            const { dialog } = await openHeldResult();
            expect(isPlateComplete(dialog())).toBe(true);
            pressSpace();
            expect(dialog()).toBeNull();
        },
    );

    it(
        "resumes a lesson interrupted by the held plate",
        { timeout },
        async () => {
            let lesson: string | null = null;
            const { dialog, view } = await openHeldResult(false, (view) => {
                lesson = view.queryByLabelText("Lesson")?.textContent ?? null;
                expect(lesson).not.toBeNull();
            });
            expect(dialog()).not.toBeNull();
            expect(view.queryByLabelText("Lesson")).toBeNull();
            pageAheadMs += 6_000;
            pressSpace();
            pressSpace();
            expect(dialog()).toBeNull();
            expect(view.queryByLabelText("Lesson")?.textContent).toBe(lesson);
        },
    );

    it(
        "reopens the newest held plate after closing an older waiting result",
        { timeout },
        async () => {
            const { night, writer, dialog } = await openHeldResult();
            const namesOnPlate = () => {
                const plate = dialog();
                if (!plate) throw new Error("No result plate.");
                return within(plate)
                    .getAllByRole("row")
                    .map((row) => row.getAttribute("aria-label"));
            };
            expect(namesOnPlate()).toContain("Ben");
            act(() => {
                const lantern = spawnTestLantern(night.world, {
                    leader: "cy",
                    position: [90, 0, 0],
                });
                const roster = spawnSealedRoster(writer, ["ada", "cy"]);
                addTrait(writer, roster, NightResultTrait, {
                    rows: [
                        {
                            account: "cy",
                            name: "Cy",
                            role: NightRole.Member,
                            creatures: 4,
                            damage: 20,
                            flame: 0,
                            revives: 0,
                            leads: [],
                        },
                        {
                            account: "ada",
                            name: "Ada",
                            role: NightRole.Helper,
                            creatures: 2,
                            damage: 10,
                            flame: 0,
                            revives: 0,
                            leads: [],
                        },
                    ],
                    wavesHeld: 2,
                    waves: 2,
                    kills: 6,
                    lowestFlame: 0.7,
                    seconds: 120,
                    potEach: 10,
                });
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            lantern,
                            sealedRoster: roster,
                            level: 2,
                            wave: 2,
                            waves: 2,
                            stage: SiegeStage.Held,
                            isSettled: true,
                            endedAtSeconds: readUnixSeconds(night.world) - 1,
                        }),
                    ],
                });
                night.step(1 / 60);
            });
            expect(namesOnPlate()).toContain("Ben");
            //  Each plate's first press shows it whole, the next continues.
            pressSpace();
            pressSpace();
            expect(namesOnPlate()).toContain("Cy");
            pressSpace();
            pressSpace();
            expect(dialog()).toBeNull();
            pressResultKey();
            expect(namesOnPlate()).toContain("Ben");
        },
    );

    it(
        "waits to show the held plate until another fight ends",
        { timeout },
        async () => {
            const { night, writer, other, dialog } = await openHeldResult(true);
            expect(dialog()).toBeNull();
            if (!other) throw new Error("No second fight.");
            act(() => {
                destroy(writer, other);
                night.step(1 / 60);
            });
            expect(dialog()).not.toBeNull();
        },
    );

    it(
        "yields to the game's menu and to the loading cover, so Space takes no card down unseen, and leaves the day's track its line meanwhile",
        { timeout },
        async () => {
            const { night, view } = await openLostCard();
            onTestFinished(trackMovementKeys(window, night.world));
            const dialog = () =>
                view.queryByRole("dialog", { name: "The night's result" });
            //  The bar's time, the countdown or the phase alone, which
            //  stands under the card too.
            const trackLine = () =>
                view.queryByRole("timer") ??
                view.queryByRole("status", { name: /^The day's phase/ });
            expect(dialog()).not.toBeNull();
            expect(trackLine()).not.toBeNull();
            const covers = [
                {
                    raise: () => useMenu.getState().openMenu(),
                    lift: () => useMenu.getState().closeMenu(),
                },
                {
                    raise: () => useLoading.setState({ covered: true }),
                    lift: () => useLoading.setState({ covered: false }),
                },
            ];
            for (const { raise, lift } of covers) {
                onTestFinished(lift);
                act(raise);
                expect(dialog()).toBeNull();
                expect(trackLine()).not.toBeNull();
                //  Space, the card's moment long past, reaches no card.
                pageAheadMs += continueAfterMs;
                act(() => {
                    for (const type of ["keydown", "keyup"])
                        document.body.dispatchEvent(
                            new KeyboardEvent(type, {
                                code: "Space",
                                bubbles: true,
                            }),
                        );
                });
                act(lift);
                expect(dialog()).not.toBeNull();
            }
        },
    );

    it(
        "names the player's own home on the card of a night whose lantern went while it ran",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 2,
                waves: 3,
                night: ownNight,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                const record = siege.get(SiegeTrait)!;
                if (record.lantern) destroy(writer, record.lantern);
                setTrait(writer, siege, SiegeTrait, {
                    ...record,
                    stage: SiegeStage.Lost,
                    lostTo: SiegeLoss.None,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            expect(view.queryByText(/Their lantern/)).toBeNull();
            expect(view.queryByText(/Home lantern/)).not.toBeNull();
        },
    );

    it(
        "reads the level a night left its lantern at from the room's pay, on a page that first sees it settled after a later rise",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            //  A replay of level 2, its group's own level as it rang.
            const siege = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 3,
                waves: 3,
                night: ownNight,
            });
            recordNight(night.world, siege, {
                pot: 34,
                outcome: NightOutcome.Held,
            });
            //  It settles, and a later rise the page never saw raises the
            //  group to 3, before the page first reads either.
            setTrait(writer, siege, SiegeTrait, {
                ...siege.get(SiegeTrait)!,
                stage: SiegeStage.Held,
                isSettled: true,
                endedAtSeconds: readUnixSeconds(night.world),
            });
            const group = siege
                .get(SiegeTrait)
                ?.lantern?.get(LanternTrait)?.group;
            if (!group) throw new Error("No group.");
            setGroupRecord(writer, group, { level: 3 });
            night.step(1 / 60);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText("Night defended")).not.toBeNull();
            expect(document.body.textContent).toContain(
                "Home lantern keeps level 2",
            );
            expect(document.body.textContent).not.toContain("level 3");
        },
    );

    it(
        "names a lost unstaked night's pot as its record keeps it",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            //  A replay of the night to 2 at its lantern's own level: the
            //  card promised half its authored 34.
            const siege = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 3,
                waves: 3,
                night: ownNight,
            });
            recordNight(night.world, siege, {
                pot: 34,
                outcome: NightOutcome.Lost,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    lostTo: SiegeLoss.None,
                    isSettled: true,
                    endedAtSeconds: readUnixSeconds(night.world),
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            expect(
                view.queryByText("The night's pot of 17 embers is lost."),
            ).not.toBeNull();
        },
    );

    it(
        "keeps the card with its own night until the player continues, while the line shows another, and never opens it again",
        { timeout },
        async () => {
            const { night, writer, character, view } = await openLostCard();
            expect(view.queryByText("Night lost")).not.toBeNull();
            //  The Pine's night runs, and Ada walks into its dark.
            spawn(writer, {
                traits: [
                    SiegeTrait({ stage: SiegeStage.Wave, waves: 3 }),
                    PineEventTrait({}),
                ],
            });
            standAt(night, character, gameValley.pine.x, gameValley.pine.z);
            expect(view.queryByText("Night lost")).not.toBeNull();
            continuePast();
            expect(view.queryByText("Night lost")).toBeNull();
            standAt(night, character, 42);
            expect(view.queryByText("Night lost")).toBeNull();
        },
    );

    it(
        "takes the card down from its Back to the lantern button while the card holds the input",
        { timeout },
        async () => {
            const { night, view } = await openLostCard();
            onTestFinished(trackMovementKeys(window, night.world));
            const back = view.getByRole("button", {
                name: /Back to the lantern/,
            });
            //  Past the card's moment, so the click continues.
            pageAheadMs += continueAfterMs;
            act(() => back.click());
            expect(
                view.queryByRole("dialog", { name: "The night's result" }),
            ).toBeNull();
        },
    );

    it(
        "goes back to the lantern's window from a lost card at its lantern, and only closes the card away from it",
        { timeout },
        async () => {
            const away = await openLostCard();
            pageAheadMs += continueAfterMs;
            act(() =>
                away.view
                    .getByRole("button", { name: /Back to the lantern/ })
                    .click(),
            );
            expect(useLanternPanel.getState().lantern).toBeNull();
            away.view.unmount();
            pageAheadMs = 0;
            const at = await openLostCard();
            const lantern = at.siege.get(SiegeTrait)?.lantern ?? null;
            expect(lantern).not.toBeNull();
            act(() => useLanternPanel.setState({ inReach: lantern }));
            pageAheadMs += continueAfterMs;
            act(() =>
                at.view
                    .getByRole("button", { name: /Back to the lantern/ })
                    .click(),
            );
            expect(useLanternPanel.getState().lantern).toBe(lantern);
        },
    );

    it(
        "shows the group's newest night where an older one still stands at its lantern, so a night started after a lost one shows its own wave and its own card, which the next night's spawn in its lead takes down",
        { timeout },
        async () => {
            const { night, writer, siege, view } = await openLostCard();
            continuePast();
            expect(view.queryByText("Night lost")).toBeNull();
            //  The lost night stands through its bell's rest, and a night
            //  started on a later night at the same lantern runs beside it.
            const lost = siege.get(SiegeTrait)!;
            let next = siege;
            act(() => {
                next = spawn(writer, {
                    traits: [
                        SiegeTrait({
                            lantern: lost.lantern,
                            sealedRoster: spawnSealedRoster(writer, ["ada"]),
                            stage: SiegeStage.Wave,
                            level: 2,
                            wave: 1,
                            waves: 3,
                            night: ownNight + 1,
                        }),
                    ],
                });
                night.step(1 / 60);
            });
            expect(document.body.textContent).toContain("Wave 1 / 3");
            act(() => {
                setTrait(writer, next, SiegeTrait, {
                    ...next.get(SiegeTrait)!,
                    stage: SiegeStage.Held,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).not.toBeNull();
            //  A member of the group starts the next night: its spawn in
            //  its lead takes the card down.
            act(() => {
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            lantern: lost.lantern,
                            sealedRoster: spawnSealedRoster(writer, ["ada"]),
                            stage: SiegeStage.Ready,
                            level: 2,
                            waves: 3,
                            night: ownNight + 2,
                        }),
                    ],
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).toBeNull();
        },
    );

    it(
        "shows the neighbour's night a player helps over an older night of the player's own home, and its card",
        { timeout },
        async () => {
            const { night, writer, view } = await openLostCard();
            continuePast();
            //  Ada helps Ben's night at his home, on its sealed roster.
            const helped = spawnOwnNight(
                night.world,
                "ben",
                { stage: SiegeStage.Wave, level: 2, wave: 1, waves: 3 },
                2,
                [-80, 0, 0],
            );
            act(() => {
                setTrait(writer, helped, SiegeTrait, {
                    ...helped.get(SiegeTrait)!,
                    sealedRoster: spawnSealedRoster(writer, ["ben", "ada"]),
                });
                night.step(1 / 60);
            });
            expect(document.body.textContent).toContain("Wave 1 / 3");
            act(() => {
                setTrait(writer, helped, SiegeTrait, {
                    ...helped.get(SiegeTrait)!,
                    stage: SiegeStage.Held,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).not.toBeNull();
        },
    );

    it.each([
        {
            who: "a groupmate left off the night's list",
            isListed: false,
            isAtPine: false,
            isShown: false,
        },
        {
            who: "a listed defender whose track shows the Pine",
            isListed: true,
            isAtPine: true,
            isShown: true,
        },
    ])(
        'stands "Night defended" by the sealed list, not the track, for $who',
        { timeout },
        async ({ isListed, isAtPine, isShown }) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const own = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Gap,
                level: 2,
                wave: 4,
                waves: 4,
                stageEndAtSeconds: readGameSecondsAfter(night.world, 1),
            });
            if (!isListed)
                setTrait(writer, own, SiegeTrait, {
                    ...own.get(SiegeTrait)!,
                    sealedRoster: spawnSealedRoster(writer, ["cy"]),
                });
            if (isAtPine)
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            stage: SiegeStage.Wave,
                            wave: 1,
                            waves: 3,
                            flame: 100,
                            fullFlame: 100,
                        }),
                        PineEventTrait({}),
                    ],
                });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const player = readLocalPlayer(night.world);
            const character = player
                ? findCharacter(night.world, player)
                : null;
            if (isAtPine && character)
                standAt(night, character, gameValley.pine.x, gameValley.pine.z);
            act(() => night.step(1 / 60));
            if (isAtPine)
                expect(view.queryByText("Wave 1 of 3")).not.toBeNull();
            expect(view.queryByText("Night defended") !== null).toBe(isShown);
        },
    );

    it(
        "says a helped night's result waits at its lantern while the player's own night runs, and until its card is continued past",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const own = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 1,
                waves: 3,
                night: ownNight,
            });
            const helped = spawnOwnNight(
                night.world,
                "ben",
                { stage: SiegeStage.Wave, level: 2, wave: 1, waves: 3 },
                2,
                [-80, 0, 0],
            );
            setTrait(writer, helped, SiegeTrait, {
                ...helped.get(SiegeTrait)!,
                sealedRoster: spawnSealedRoster(writer, ["ben", "ada"]),
            });
            const lanterns = [own, helped].map(
                (siege) => siege.get(SiegeTrait)!.lantern!,
            );
            const readWaiting = () =>
                lanterns.map((each) => isResultWaiting(night.world, each));
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(readWaiting()).toEqual([false, false]);
            act(() => {
                setTrait(writer, helped, SiegeTrait, {
                    ...helped.get(SiegeTrait)!,
                    stage: SiegeStage.Held,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).toBeNull();
            expect(readWaiting()).toEqual([false, true]);
            //  Ada's own night goes, and Ben's card opens.
            act(() => {
                destroy(writer, own);
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).not.toBeNull();
            expect(readWaiting()).toEqual([false, true]);
            continuePast();
            act(() => night.step(1 / 60));
            expect(view.queryByText("Night defended")).toBeNull();
            expect(readWaiting()).toEqual([false, false]);
            view.unmount();
        },
    );

    it(
        "opens the card of a neighbour's night the player helped on a page that joins as it ends, while the player's own group's night runs on without them",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            //  Ada's group's night runs with Cy on its roster, while Ada
            //  helped Ben's night, held a moment ago.
            const own = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 1,
                waves: 3,
            });
            setTrait(writer, own, SiegeTrait, {
                ...own.get(SiegeTrait)!,
                sealedRoster: spawnSealedRoster(writer, ["cy"]),
            });
            const helped = spawnOwnNight(
                night.world,
                "ben",
                {
                    stage: SiegeStage.Held,
                    level: 2,
                    wave: 3,
                    waves: 3,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                },
                2,
                [-80, 0, 0],
            );
            setTrait(writer, helped, SiegeTrait, {
                ...helped.get(SiegeTrait)!,
                sealedRoster: spawnSealedRoster(writer, ["ben", "ada"]),
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText("Night defended")).not.toBeNull();
            //  The group's next wave seals Ada on: the card stays.
            act(() => {
                setTrait(writer, own, SiegeTrait, {
                    ...own.get(SiegeTrait)!,
                    wave: 2,
                    sealedRoster: spawnSealedRoster(writer, ["cy", "ada"]),
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).not.toBeNull();
            //  Ben rings his lantern again: its new night takes it down,
            //  though the strip shows Ada's group's.
            act(() => {
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            lantern: helped.get(SiegeTrait)!.lantern,
                            stage: SiegeStage.Ready,
                            level: 2,
                            waves: 3,
                            night: ownNight + 1,
                        }),
                    ],
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).toBeNull();
        },
    );

    it.each([{ isNewerFirst: true }, { isNewerFirst: false }])(
        "opens the newest waiting card first, by each night's own end, with their records gone, the newer end seen first $isNewerFirst",
        { timeout },
        async ({ isNewerFirst }) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const wave = {
                stage: SiegeStage.Wave,
                wave: 1,
                waves: 3,
                night: ownNight,
            };
            const own = spawnOwnNight(night.world, "ada", {
                ...wave,
                level: 2,
            });
            const newer = spawnOwnNight(
                night.world,
                "ben",
                { ...wave, level: 2 },
                2,
                [-80, 0, 0],
            );
            const older = spawnOwnNight(
                night.world,
                "cy",
                { ...wave, level: 1 },
                1,
                [80, 0, 0],
            );
            for (const [siege, name] of [
                [newer, "ben"],
                [older, "cy"],
            ] as const)
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    sealedRoster: spawnSealedRoster(writer, [name, "ada"]),
                });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const now = readUnixSeconds(night.world);
            const end = (siege: Entity, fields: Partial<SiegeRecord>) =>
                act(() => {
                    setTrait(writer, siege, SiegeTrait, {
                        ...siege.get(SiegeTrait)!,
                        isSettled: true,
                        ...fields,
                    });
                    night.step(1 / 60);
                });
            //  Either order on the page, so only the room's end stamps put
            //  the newer night ahead.
            const ends = [
                [newer, now - 10],
                [older, now - 20],
            ] as const;
            for (const [siege, endedAtSeconds] of isNewerFirst
                ? ends
                : [...ends].reverse())
                end(siege, { stage: SiegeStage.Held, endedAtSeconds });
            act(() => {
                destroy(writer, older);
                destroy(writer, newer);
                night.step(1 / 60);
            });
            end(own, {
                stage: SiegeStage.Lost,
                lostTo: SiegeLoss.Flame,
                endedAtSeconds: now,
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            continuePast();
            act(() => night.step(1 / 60));
            expect(document.body.textContent).toContain("keeps level 2");
            //  The next card keeps its own moment, so the second tap of a
            //  double tap never skips it unread.
            pressSpace();
            act(() => night.step(1 / 60));
            expect(document.body.textContent).toContain("keeps level 2");
            continuePast();
            act(() => night.step(1 / 60));
            expect(document.body.textContent).toContain("keeps level 1");
            continuePast();
            act(() => night.step(1 / 60));
            expect(view.queryByText("Night defended")).toBeNull();
        },
    );

    it.each(
        [
            [false, false, false, false, false],
            [true, false, false, false, false],
            [true, true, false, false, false],
            [true, false, true, true, false],
            [true, false, true, true, true],
        ].map(([isRemoved, isResync, isNextGone, isKept, isRaisedLater]) => ({
            isRemoved,
            isResync,
            isNextGone,
            isKept,
            isRaisedLater,
        })),
    )(
        "the waiting card of a helped night, after the player's own: removed $isRemoved, its lantern's new night first seen ended $isResync, or never seen $isNextGone, shown $isKept, its group raised by a later night $isRaisedLater",
        { timeout },
        async ({ isRemoved, isResync, isNextGone, isKept, isRaisedLater }) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            //  Ada defends her group's night and helped Ben's.
            const own = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 1,
                waves: 3,
                night: ownNight,
            });
            const helped = spawnOwnNight(
                night.world,
                "ben",
                {
                    stage: SiegeStage.Wave,
                    level: isRaisedLater ? 3 : 2,
                    wave: 1,
                    waves: 3,
                    night: ownNight,
                },
                2,
                [-80, 0, 0],
            );
            setTrait(writer, helped, SiegeTrait, {
                ...helped.get(SiegeTrait)!,
                sealedRoster: spawnSealedRoster(writer, ["ben", "ada"]),
                rungAtSeconds: readUnixSeconds(night.world) - 600,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const write = (siege: Entity, fields: Partial<SiegeRecord>) =>
                act(() => {
                    setTrait(writer, siege, SiegeTrait, {
                        ...siege.get(SiegeTrait)!,
                        ...fields,
                    });
                    night.step(1 / 60);
                });
            act(() => night.step(1 / 60));
            //  Ben's night is held while Ada's own runs: its card waits.
            write(helped, {
                stage: SiegeStage.Held,
                endedAtSeconds: readUnixSeconds(night.world),
                isSettled: true,
            });
            expect(view.queryByText("Night defended")).toBeNull();
            //  Ben rings again, and his new night, Ada not on it, ends.
            const lantern = helped.get(SiegeTrait)!.lantern;
            //  A later night the page never saw raised Ben's group.
            if (isRaisedLater)
                act(() => {
                    const group = lantern?.get(LanternTrait)?.group;
                    if (!group) throw new Error("No group.");
                    setGroupRecord(writer, group, { level: 3 });
                    night.step(1 / 60);
                });
            if (isRemoved) act(() => destroy(writer, helped));
            //  A resync brings it already held, never seen running.
            const ended = {
                stage: SiegeStage.Held,
                endedAtSeconds: readUnixSeconds(night.world),
                isSettled: true,
            } satisfies Partial<SiegeRecord>;
            const next = isNextGone
                ? null
                : spawn(writer, {
                      traits: [
                          SiegeTrait({
                              lantern,
                              sealedRoster: spawnSealedRoster(writer, ["ben"]),
                              stage: SiegeStage.Wave,
                              level: 2,
                              wave: 1,
                              waves: 3,
                              night: ownNight + 1,
                              rungAtSeconds: readUnixSeconds(night.world),
                              ...(isResync && ended),
                          }),
                      ],
                  });
            act(() => night.step(1 / 60));
            if (next && !isResync) write(next, ended);
            //  Ada's own night is lost, and she continues past its card.
            write(own, {
                stage: SiegeStage.Lost,
                lostTo: SiegeLoss.Flame,
                endedAtSeconds: readUnixSeconds(night.world),
                isSettled: true,
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            continuePast();
            act(() => night.step(1 / 60));
            expect(view.queryByText("Night lost")).toBeNull();
            expect(view.queryByText("Night defended") !== null).toBe(isKept);
            //  The card keeps the level its own night settled at.
            if (isRaisedLater)
                expect(document.body.textContent).toContain("keeps level 2");
        },
    );

    it(
        "leaves the card's keys to another dialog over it, such as the engine's menu",
        { timeout },
        async () => {
            const { night, view } = await openLostCard();
            pageAheadMs += continueAfterMs;
            //  The menu's dialog, opened over the card, with its focus.
            const menu = document.createElement("dialog");
            menu.setAttribute("open", "");
            menu.tabIndex = -1;
            document.body.append(menu);
            onTestFinished(() => menu.remove());
            act(() => menu.focus());
            const jumpKey = readFirstKey(characters.inputs.jump);
            const press = (target: Element, code: string) =>
                act(() => {
                    target.dispatchEvent(
                        new KeyboardEvent("keydown", {
                            code,
                            bubbles: true,
                            cancelable: true,
                        }),
                    );
                });
            //  Pressed on the menu's dialog itself, no button's own press.
            press(menu, jumpKey);
            act(() => night.step(0.5));
            expect(view.queryByText("Night lost")).not.toBeNull();
            expect(
                night.world.query(SiegeTrait).filter((each) => isRunning(each)),
            ).toEqual([]);
            //  The menu closed, the card's own key works again.
            act(() => menu.remove());
            press(document.body, jumpKey);
            expect(view.queryByText("Night lost")).toBeNull();
        },
    );

    it(
        "opens a lost night's card on a night the creatures bit, copying the bites out of the world's record",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const siege = spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 1,
                waves: 3,
                bites: {
                    [BiteKind.Runner]: { count: 3, share: 1 },
                    [BiteKind.Hunter]: { count: 4, share: 0.04 },
                },
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    lostTo: SiegeLoss.Flame,
                    flame: 0,
                    endedAtSeconds: readUnixSeconds(night.world),
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            expect(
                view.queryByText(
                    "Runners reached it 3 times. Shoot them first.",
                ),
            ).not.toBeNull();
        },
    );

    it.each([
        { fixture: true, standAtX: 42, isTouch: false },
        { fixture: true, standAtX: 42, isTouch: true },
        { fixture: true, standAtX: 46, isTouch: false },
        { fixture: false, standAtX: 42, isTouch: false },
    ])(
        "names the lost post and no line after it, in reach or not (fixture: $fixture, x: $standAtX, touch: $isTouch)",
        { timeout },
        async ({ fixture, standAtX, isTouch }) => {
            if (isTouch) {
                vi.stubGlobal("matchMedia", (media: string) => ({
                    media,
                    matches: media === "(pointer: coarse)",
                    addEventListener: vi.fn(),
                    removeEventListener: vi.fn(),
                }));
                onTestFinished(() => {
                    vi.unstubAllGlobals();
                });
            }
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const { world } = night;
            const writer = requireAuthority(world);
            joinKeeper(world, { name: "ada" });
            const player = readLocalPlayer(world);
            const character = player && findCharacter(world, player);
            if (!character) throw new Error("No keeper.");
            const lantern = spawnTestLantern(world, {
                leader: fixture ? "" : "bea",
                planter: fixture ? "" : "bea",
                level: 2,
                position: [40, 0, 0],
            });
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        lantern,
                        stage: SiegeStage.Wave,
                        level: 2,
                        wave: 1,
                        waves: 2,
                        sealedRoster: sealPagePlayer(world),
                    }),
                ],
            });
            onTestFinished(() => useLanternPanel.setState({ inReach: null }));
            const view = render(
                <WorldProvider world={world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            standAt(night, character, standAtX);
            act(() => {
                // ReachWatch fills the page's nearest usable post from the canvas.
                useLanternPanel.setState({
                    inReach: fixture && standAtX === 42 ? lantern : null,
                });
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    lostTo: SiegeLoss.Flame,
                    endedAtSeconds: readUnixSeconds(world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            const dialog = view.getByRole("dialog", {
                name: "The night's result",
            });
            expect(
                within(dialog).getByText(
                    fixture
                        ? "Fixture lantern stays level 2"
                        : "Their lantern stays level 2",
                ),
            ).not.toBeNull();
            expect(
                within(dialog).queryByText(
                    "Open the lantern window after Continue",
                ),
            ).toBeNull();
            expect(within(dialog).queryByText("Lantern")).toBeNull();
            expect(within(dialog).queryByText("E")).toBeNull();
        },
    );

    it.each(["a home", "a fixture"])(
        "leads a lost card to level 3 at %s with its net, then what the stake kept and gave back, and no line after it",
        { timeout },
        async (at) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawnOwnNight(
                night.world,
                "ada",
                {
                    stage: SiegeStage.Wave,
                    level: 3,
                    wave: 2,
                    waves: 3,
                    //  A player's bell brings its own dusk.
                    night: ownNight,
                },
                2,
                [40, 0, 0],
                //  A player who rings a fixture's bell stakes the rise too.
                at === "a fixture" ? "" : "ada",
            );
            recordNight(night.world, siege, {
                isRise: true,
                stake: readRiseCost(3),
                outcome: NightOutcome.Lost,
            });
            const ada = readLocalPlayer(night.world);
            const character = ada && findCharacter(night.world, ada);
            if (!ada || !character) throw new Error("No local player.");
            giveMaterials(night.world, ada, readRiseCost(3));
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            standAt(night, character, 43);
            act(() => {
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(
                view.queryByText(
                    at === "a fixture"
                        ? "Fixture lantern stays level 2"
                        : "Home lantern stays level 2",
                ),
            ).not.toBeNull();
            expect(view.queryByText("Ring again")).toBeNull();
            expect(
                view.queryByText(
                    at === "a fixture" ? "Continue" : "Back to the lantern",
                ),
            ).not.toBeNull();
            //  What the stake lost leads, then the stake and what came
            //  back, words true for a defender who paid none of it.
            const rows = view.getAllByRole("row");
            expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
                "Stake lost",
                "The stake",
                "Stake back",
            ]);
            const amounts = (name: string) =>
                within(view.getByRole("row", { name }))
                    .getAllByLabelText(/\d/)
                    .map((each) => each.getAttribute("aria-label"));
            expect(amounts("Stake lost")).toEqual(["−4 ember", "−8 wood"]);
            expect(amounts("Stake back")).toEqual(["36 ember", "72 wood"]);
            expect(
                view.queryByText("A tenth of the stake is kept."),
            ).not.toBeNull();
            //  Once the card goes, nothing says the lantern is out.
            continuePast();
            expect(view.queryByText("Lantern out")).toBeNull();
            expect(view.queryByText("Bell rests")).toBeNull();
        },
    );

    it(
        "shows no stake lost to a member the room gave a split stake's whole part back",
        {
            timeout,
        },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const siege = spawnOwnNight(
                night.world,
                "ada",
                {
                    stage: SiegeStage.Wave,
                    level: 3,
                    wave: 2,
                    waves: 3,
                    night: ownNight,
                },
                2,
                [40, 0, 0],
                "ada",
            );
            //  Ada put in 1 ember and Bo the rest. The room gives back 22 of
            //  the 25 embers, shared as 1 and 21, so Ada lost nothing.
            recordNight(night.world, siege, {
                isRise: true,
                list: [
                    { account: "ada", role: NightRole.Member },
                    { account: "bo", role: NightRole.Member },
                ],
                stake: readRiseCost(3),
                deposits: [
                    { account: "ada", embers: 1 },
                    { account: "bo", embers: 24 },
                ],
                sources: [{ material: Material.Wood, count: 20, from: "bo" }],
                outcome: NightOutcome.Lost,
            });
            const ada = readLocalPlayer(night.world);
            const character = ada && findCharacter(night.world, ada);
            if (!ada || !character) throw new Error("No local player.");
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            standAt(night, character, 43);
            act(() => {
                setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            const rows = view.getAllByRole("row");
            expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
                "The stake",
                "Stake back",
            ]);
            const amounts = (name: string) =>
                within(view.getByRole("row", { name }))
                    .getAllByLabelText(/\d/)
                    .map((each) => each.getAttribute("aria-label"));
            expect(amounts("The stake")).toEqual(["1 ember"]);
            expect(amounts("Stake back")).toEqual(["1 ember"]);
        },
    );

    it(
        "names no stake on a fixture's rise the world's clock rang, which takes none",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawnOwnNight(
                night.world,
                "ada",
                {
                    stage: SiegeStage.Wave,
                    level: 3,
                    wave: 2,
                    waves: 3,
                    night: 7,
                },
                2,
                [40, 0, 0],
                "",
            );
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            expect(view.queryByRole("row", { name: "The stake" })).toBeNull();
            expect(view.queryByText(/of the stake is kept/)).toBeNull();
        },
    );

    it(
        "takes the lost card down the moment the night is rung again at its lantern",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawnOwnNight(
                night.world,
                "ada",
                { stage: SiegeStage.Wave, level: 3, wave: 2, waves: 3 },
                2,
                [40, 0, 0],
            );
            const lantern = siege.get(SiegeTrait)?.lantern;
            if (!lantern) throw new Error("No lantern.");
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).not.toBeNull();
            //  B rang it again: the room takes the lost night away for the
            //  night that replaces it.
            act(() => {
                destroy(writer, siege);
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            lantern,
                            stage: SiegeStage.Ready,
                            level: 3,
                            waves: 3,
                        }),
                    ],
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night lost")).toBeNull();
        },
    );

    it(
        "names a held rise on the card of a page that joins after it settled",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const now = readUnixSeconds(night.world);
            const siege = spawnOwnNight(
                night.world,
                "ada",
                {
                    stage: SiegeStage.Held,
                    level: 2,
                    waves: 3,
                    endedAtSeconds: now,
                    isSettled: true,
                },
                1,
            );
            recordNight(night.world, siege, {
                isRise: true,
                pot: 34,
                outcome: NightOutcome.Held,
            });
            //  Settled before the page saw it, and the day's rise stamped
            //  long before its end, as a restart leaves them.
            const group = siege
                .get(SiegeTrait)
                ?.lantern?.get(LanternTrait)?.group;
            if (!group) throw new Error("No group.");
            setGroupRecord(writer, group, {
                level: 2,
                riseHeldAtSeconds: now - 600,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText("Home lantern level 2")).not.toBeNull();
            expect(
                view
                    .getAllByRole("row")
                    .map((row) => row.getAttribute("aria-label")),
            ).toEqual(["The night's pot"]);
        },
    );

    it(
        "folds the find the room noted for a held rise into its card's pot, from the night's pay, and none of another night's",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const now = readUnixSeconds(night.world);
            const siege = spawnOwnNight(
                night.world,
                "ada",
                {
                    stage: SiegeStage.Held,
                    level: 2,
                    waves: 3,
                    endedAtSeconds: now,
                    isSettled: true,
                },
                1,
            );
            recordNight(night.world, siege, {
                isRise: true,
                pot: 34,
                outcome: NightOutcome.Held,
            });
            const group = siege
                .get(SiegeTrait)
                ?.lantern?.get(LanternTrait)?.group;
            const id = siege.get(NightRecordTrait)?.id;
            if (!group || !id) throw new Error("No group or record.");
            setGroupRecord(writer, group, {
                level: 2,
                riseHeldAtSeconds: now - 600,
            });
            noteFind(writer, night.world, "ada", "another night", {
                [Material.Ember]: 9,
            });
            noteFind(writer, night.world, "ada", id, {
                [Material.Ember]: 2,
                [Material.Sulfur]: 4,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            expect(view.queryByText("Home lantern level 2")).not.toBeNull();
            //  The find is part of what the night won, with no row of its
            //  own, and only this night's.
            expect(
                view.queryByRole("row", { name: "First hold's find" }),
            ).toBeNull();
            const won = view.getByRole("row", {
                name: "The night's pot and first hold's find",
            });
            expect(within(won).getByLabelText("+36 ember")).not.toBeNull();
            expect(within(won).getByLabelText("+4 sulfur")).not.toBeNull();
            expect(won.textContent).not.toMatch(/9/);
        },
    );

    it(
        "names a held first night's rise once it settles, and no next step",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const siege = spawnOwnNight(
                night.world,
                "ada",
                { stage: SiegeStage.Wave, level: 2, waves: 3 },
                1,
            );
            recordNight(night.world, siege, {
                isRise: true,
                outcome: NightOutcome.Held,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            act(() => {
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Held,
                });
                night.step(1 / 60);
            });
            //  Before the settlement sends what it paid, no card.
            expect(view.queryByText("Night defended")).toBeNull();
            act(() => {
                const group = siege
                    .get(SiegeTrait)
                    ?.lantern?.get(LanternTrait)?.group;
                if (group) setGroupRecord(writer, group, { level: 2 });
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    isSettled: true,
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Home lantern level 2")).not.toBeNull();
            expect(view.queryByText(/^Next:/)).toBeNull();
        },
    );

    it(
        "names a helper's quarter though the helper joined the host's group and the lantern went before the card was read",
        { timeout },
        async () => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            //  Ada's group holds the lantern now, as a held join leaves it.
            const siege = spawnOwnNight(
                night.world,
                "ada",
                {
                    stage: SiegeStage.Held,
                    level: 2,
                    waves: 3,
                    endedAtSeconds: readUnixSeconds(night.world),
                    isSettled: true,
                },
                2,
            );
            recordNight(night.world, siege, {
                list: [
                    { account: "bea", role: NightRole.Member },
                    { account: "ada", role: NightRole.Helper },
                ],
                staker: "bea",
                stake: readRiseCost(3),
                pot: 60,
                outcome: NightOutcome.Held,
            });
            const lantern = siege.get(SiegeTrait)?.lantern;
            if (lantern) destroy(writer, lantern);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            //  Half of 60 for the replay, and a quarter of it.
            const row = view.getByRole("row", {
                name: "Your quarter of the pot",
            });
            expect(within(row).getByLabelText("+7 ember")).not.toBeNull();
            expect(view.getAllByRole("row")).toHaveLength(1);
        },
    );

    it(
        "counts a lost night to level 4's rest on its card, then on the line till the bell rings again",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const siege = spawnOwnNight(
                night.world,
                "ada",
                {
                    stage: SiegeStage.Wave,
                    level: 4,
                    waves: 3,
                    duskAtSeconds: readUnixSeconds(night.world) - 100,
                },
                2,
            );
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => {
                const writer = requireAuthority(night.world);
                const now = readUnixSeconds(night.world);
                setTrait(writer, siege, SiegeTrait, {
                    ...siege.get(SiegeTrait)!,
                    stage: SiegeStage.Lost,
                    endedAtSeconds: now,
                });
                //  As the settlement rests the group's bell.
                const group = siege
                    .get(SiegeTrait)
                    ?.lantern?.get(LanternTrait)?.group;
                if (group)
                    setGroupRecord(writer, group, {
                        restEndsAtSeconds: now + 300,
                    });
                night.step(1 / 60);
            });
            expect(view.queryByText(/^Bell rests (4:59|5:00)$/)).not.toBeNull();
            expect(view.queryByText(/^Meanwhile:/)).toBeNull();
            act(() => night.step(5));
            continuePast();
            expect(view.queryByText("Bell rests")).not.toBeNull();
            expect(view.queryByText(/^4:5\d$/)).not.toBeNull();
        },
    );

    it(
        "shows the local player's night when another night comes first",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const other = spawnTestLantern(night.world, {
                leader: "bo",
                position: [40, 0, 0],
            });
            spawn(requireAuthority(night.world), {
                traits: [
                    SiegeTrait({
                        lantern: other,
                        stage: SiegeStage.Wave,
                        wave: 1,
                        waves: 3,
                    }),
                ],
            });
            spawnOwnNight(night.world, "ada", {
                stage: SiegeStage.Wave,
                wave: 2,
                waves: 5,
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const plate = view.getByLabelText("The lantern's night");
            expect(plate.textContent).toMatch(/Wave 2 \/ 5/);
            expect(plate.textContent).not.toMatch(/Wave 1/);
        },
    );

    it.each([
        { late: "the player", next: null },
        { late: "the roster", next: null },
        { late: "the roster before its first wave", next: null },
        { late: "the lantern", next: null },
        { late: "the lantern's group", next: null },
        { late: "the roster", next: SiegeStage.Wave },
        { late: "the roster", next: SiegeStage.Held },
    ])(
        "keeps a card undecided on a page that holds the ended night before $late, and shows it once that arrives, unless a later night, $next, stands at its lantern",
        { timeout },
        async ({ late, next }) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const lantern = spawnTestLantern(night.world, {
                leader: "ada",
                planter: "ada",
                level: 2,
                position: [40, 0, 0],
            });
            const isRosterLate = late.startsWith("the roster");
            if (late !== "the player") joinKeeper(night.world, { name: "ada" });
            const siege = spawn(writer, {
                traits: [
                    SiegeTrait({
                        lantern,
                        sealedRoster: isRosterLate
                            ? null
                            : spawnSealedRoster(writer, ["ada"]),
                        stage: SiegeStage.Held,
                        level: 2,
                        wave:
                            late === "the roster before its first wave" ? 0 : 3,
                        waves: 3,
                        night: ownNight,
                        isSettled: true,
                        endedAtSeconds: readUnixSeconds(night.world),
                    }),
                ],
            });
            //  The lantern's own record, which the room sends apart from
            //  the night's.
            const home = lantern.get(LanternTrait);
            if (late === "the lantern")
                removeTraitForTest(lantern, LanternTrait);
            //  The group's record, which the room sends apart from both.
            const group = home?.group ?? null;
            //  A plain copy, as the record holds only plain values.
            const held = group?.get(GroupTrait);
            const groupRecord: unknown =
                held && JSON.parse(JSON.stringify(held));
            if (late === "the lantern's group" && group)
                removeTraitForTest(group, GroupTrait);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const isWaiting = () => isResultWaiting(night.world, lantern);
            act(() => night.step(1 / 60));
            expect(view.queryByText("Night defended")).toBeNull();
            expect(isWaiting()).toBe(true);
            //  It arrives after the late seconds, as a slow join's can.
            act(() => night.step(lateCardSeconds + 1));
            expect(view.queryByText("Night defended")).toBeNull();
            expect(isWaiting()).toBe(true);
            //  A night rung at the same lantern meanwhile, running or
            //  already over, retires the older night's card, though it is
            //  gone again before the roster arrives.
            let later: Entity | null = null;
            if (next)
                act(() => {
                    later = spawn(writer, {
                        traits: [
                            SiegeTrait({
                                lantern,
                                stage: next,
                                level: 2,
                                night: ownNight,
                                rungAtSeconds: readUnixSeconds(night.world),
                                endedAtSeconds:
                                    next === SiegeStage.Held
                                        ? readUnixSeconds(night.world)
                                        : -1,
                            }),
                        ],
                    });
                    night.step(1 / 60);
                });
            act(() => {
                if (later) destroy(writer, later);
                if (late === "the player")
                    joinKeeper(night.world, { name: "ada" });
                else if (late === "the lantern" && home)
                    addTraitForTest(lantern, LanternTrait, home);
                else if (late === "the lantern's group" && group)
                    addTraitForTest(
                        group,
                        GroupTrait,
                        groupRecord as Parameters<typeof GroupTrait>[0],
                    );
                else
                    setTrait(writer, siege, SiegeTrait, {
                        ...siege.get(SiegeTrait)!,
                        sealedRoster: spawnSealedRoster(writer, ["ada"]),
                    });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended") !== null).toBe(
                next === null,
            );
            //  The card names the player's own home once its lantern
            //  arrived.
            if (next === null)
                expect(view.queryByText(/Home lantern/)).not.toBeNull();
            expect(isWaiting()).toBe(next === null);
            if (next === null) {
                continuePast();
                act(() => night.step(1 / 60));
                expect(isWaiting()).toBe(false);
            }
        },
    );

    it.each([
        { at: "home" },
        { at: "an old ended Pine night" },
        { at: "a Pine night that ends there" },
        { at: "a Pine night that ends there behind the menu" },
    ])(
        "holds a waiting card back through the lead of a night a groupmate rang, with the player at $at",
        { timeout },
        async ({ at }) => {
            const night = await openNight({
                second: cycleSeconds - nightSeconds + 60,
            });
            const writer = requireAuthority(night.world);
            const wave = {
                stage: SiegeStage.Wave,
                level: 2,
                wave: 1,
                waves: 3,
                night: ownNight,
            } as const;
            const own = spawnOwnNight(night.world, "ada", wave);
            const helped = spawnOwnNight(
                night.world,
                "ben",
                wave,
                2,
                [-80, 0, 0],
            );
            setTrait(writer, helped, SiegeTrait, {
                ...helped.get(SiegeTrait)!,
                sealedRoster: spawnSealedRoster(writer, ["ben", "ada"]),
            });
            //  A Pine night ended long ago lingers, and the track shows it
            //  while Ada stands in its dark.
            if (at === "an old ended Pine night")
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            stage: SiegeStage.Lost,
                            waves: 3,
                            endedAtSeconds:
                                readUnixSeconds(night.world) -
                                lateCardSeconds -
                                1,
                        }),
                        PineEventTrait({ end: PineEnd.Lost }),
                    ],
                });
            settlePineEnds(night.world);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const ada = readLocalPlayer(night.world);
            const character = ada && findCharacter(night.world, ada);
            if (!character) throw new Error("No local character.");
            //  The Pine's night runs, and the track shows it while Ada
            //  stands in its dark.
            const pine = at.startsWith("a Pine night that ends")
                ? spawn(writer, {
                      traits: [
                          SiegeTrait({ stage: SiegeStage.Wave, waves: 3 }),
                          PineEventTrait({}),
                      ],
                  })
                : null;
            if (at !== "home")
                standAt(night, character, gameValley.pine.x, gameValley.pine.z);
            //  A Pine night Ada fought in its dark ends while her own runs:
            //  its card, unseen, waits.
            //  It falls while her own runs: its card, unseen, waits, and
            //  stays unseen behind the menu and once the menu goes.
            const isBehindMenu = at.endsWith("behind the menu");
            if (isBehindMenu) {
                onTestFinished(() => useMenu.getState().closeMenu());
                act(() => useMenu.getState().openMenu());
            }
            if (pine)
                act(() => {
                    setTrait(writer, pine, SiegeTrait, {
                        ...pine.get(SiegeTrait)!,
                        stage: SiegeStage.Lost,
                        endedAtSeconds: readUnixSeconds(night.world),
                    });
                    setTrait(writer, pine, PineEventTrait, {
                        ...pine.get(PineEventTrait)!,
                        end: PineEnd.Lost,
                    });
                    settlePineEnds(night.world);
                    night.step(1 / 60);
                });
            if (isBehindMenu) act(() => useMenu.getState().closeMenu());
            act(() => night.step(1 / 60));
            expect(view.queryByText("The Pine's flame fell")).toBeNull();
            //  Ben's night is held while Ada's own runs: its card waits.
            act(() => {
                setTrait(writer, helped, SiegeTrait, {
                    ...helped.get(SiegeTrait)!,
                    stage: SiegeStage.Held,
                    isSettled: true,
                    endedAtSeconds: readUnixSeconds(night.world),
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).toBeNull();
            //  A groupmate's ring at Ada's lantern: its roster seals at the
            //  first wave, so through the lead Ada is on none.
            const lantern = own.get(SiegeTrait)!.lantern;
            act(() => {
                destroy(writer, own);
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            lantern,
                            stage: SiegeStage.Ready,
                            level: 2,
                            night: ownNight,
                            rungAtSeconds: readUnixSeconds(night.world),
                        }),
                    ],
                });
                night.step(1 / 60);
            });
            expect(view.queryByText("Night defended")).toBeNull();
            expect(view.queryByText("The Pine's flame fell")).toBeNull();
        },
    );
});

describe("the Pine's award cue on the card", () => {
    it.each([
        { tier: PayTier.Floor, ink: "var(--hud-ink-muted)", sound: pickup },
        { tier: PayTier.Draw, ink: "var(--hud-ink)", sound: holdfastCoin },
        { tier: PayTier.Hoard, ink: "var(--hud-accent)", sound: sledCoin },
    ])(
        "plays the $tier's own sound and colours its pay in its ink",
        { timeout },
        async ({ tier, ink, sound }) => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            //  The card shows the Pine's end to a player in its dark.
            joinAtPine(night.world);
            const player = readLocalPlayer(night.world);
            if (!player) throw new Error("No local player.");
            const at = readUnixSeconds(night.world);
            spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Held,
                        waves: 3,
                        endedAtSeconds: at,
                    }),
                    PineEventTrait({ end: PineEnd.Held }),
                ],
            });
            settlePineEnds(night.world);
            addOrSetTrait(writer, player, PineReceiptTrait, {
                embers: 45,
                roll: [{ item: Material.Sulfur, count: 5 }],
                waiting: [],
                rollTier: tier,
                endedAtSeconds: at,
            });
            vi.mocked(playSound).mockClear();
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => night.step(1 / 60));
            const pay = view.getByLabelText("+45 ember");
            expect(pay.style.color).toBe(ink);
            expect(vi.mocked(playSound).mock.calls).toEqual([
                [sound, { bus: AudioBusName.Interface }],
            ]);
        },
    );

    it(
        "names what still waits for room as the pack takes it, behind the menu",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            //  The card shows the Pine's end to a player in its dark.
            joinAtPine(night.world);
            const player = readLocalPlayer(night.world);
            if (!player) throw new Error("No local player.");
            const at = readUnixSeconds(night.world);
            spawn(writer, {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Held,
                        waves: 3,
                        endedAtSeconds: at,
                    }),
                    PineEventTrait({ end: PineEnd.Held }),
                ],
            });
            settlePineEnds(night.world);
            const payWaiting = (count: number) =>
                addOrSetTrait(writer, player, PineReceiptTrait, {
                    embers: 45,
                    roll: [{ item: Material.Sulfur, count: 5 }],
                    waiting:
                        count > 0 ? [{ item: Material.Sulfur, count }] : [],
                    rollTier: PayTier.Draw,
                    endedAtSeconds: at,
                });
            //  The sulfur is owed, as the room owes what the pack cannot
            //  take, and the board names it as waiting.
            setOwed(writer, player, { [Material.Sulfur]: 5 });
            payWaiting(5);
            const view = render(
                <WorldProvider world={night.world}>
                    <DayTrack />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const waiting = () =>
                view.queryByText(/Waiting for room in your pack/)?.textContent;
            expect(waiting()).toMatch(/5 sulfur/);
            onTestFinished(() => useMenu.getState().closeMenu());
            act(() => useMenu.getState().openMenu());
            //  The pack has room: the room delivers the sulfur and trims
            //  the receipt's waiting line.
            act(() => night.step(1 / 60));
            expect(readOwed(player)).toEqual({});
            act(() => useMenu.getState().closeMenu());
            expect(view.queryByLabelText("+45 ember")).not.toBeNull();
            expect(waiting()).toBeUndefined();
        },
    );

    it(
        "sounds the roll's tier once the pay reaches the page, once a settlement, and keeps each card's own pay",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            //  The card shows the Pine's end to a player in its dark.
            joinAtPine(night.world);
            const player = readLocalPlayer(night.world);
            if (!player) throw new Error("No local player.");
            const endPineAt = (atSeconds: number) =>
                spawn(writer, {
                    traits: [
                        SiegeTrait({
                            stage: SiegeStage.Held,
                            waves: 3,
                            endedAtSeconds: atSeconds,
                        }),
                        PineEventTrait({ end: PineEnd.Held }),
                    ],
                });
            const payAt = (atSeconds: number, embers = 45) => {
                addOrSetTrait(writer, player, PineReceiptTrait, {
                    embers,
                    roll: [{ item: Material.Ember, count: 90 }],
                    waiting: [],
                    rollTier: PayTier.Hoard,
                    endedAtSeconds: atSeconds,
                });
                settlePineEnds(night.world);
            };
            //  Every tier's sound counts, so a wrong cue is a sound too.
            const cueSounds = Object.values(tierCues).map(({ sound }) => sound);
            const sounded = () =>
                vi
                    .mocked(playSound)
                    .mock.calls.filter(
                        ([sound]) =>
                            typeof sound === "string" &&
                            cueSounds.includes(sound),
                    ).length;
            const before = sounded();
            const first = readUnixSeconds(night.world);
            const siege = endPineAt(first);
            const mount = () => {
                const view = render(
                    <WorldProvider world={night.world}>
                        <DayTrack />
                    </WorldProvider>,
                );
                onTestFinished(view.unmount);
                return view;
            };
            const view = mount();
            act(() => night.step(1 / 60));
            //  The plate folds the roll's 90 embers into the pay.
            //  The settlement has not reached the page: the card waits for
            //  it, so no press can pass its pay, and no cue sounds yet.
            expect(view.queryByText("The Pine held")).toBeNull();
            expect(sounded()).toBe(before);
            act(() => {
                payAt(first);
                night.step(1 / 60);
            });
            expect(view.queryByLabelText("+135 ember")).not.toBeNull();
            expect(sounded()).toBe(before + 1);
            //  The card mounted again stays quiet.
            view.unmount();
            const again = mount();
            act(() => night.step(1 / 60));
            expect(again.queryByLabelText("+135 ember")).not.toBeNull();
            expect(sounded()).toBe(before + 1);
            //  A later win's pay waits for its own card, while this one
            //  keeps its own and stays quiet.
            act(() => {
                destroy(writer, siege);
                night.step(1);
            });
            const later = readUnixSeconds(night.world);
            act(() => {
                endPineAt(later);
                payAt(later, 60);
                night.step(1 / 60);
            });
            expect(again.queryByLabelText("+135 ember")).not.toBeNull();
            expect(again.queryByLabelText("+150 ember")).toBeNull();
            expect(sounded()).toBe(before + 1);
            pressSpace();
            continuePast();
            act(() => night.step(1 / 60));
            expect(again.queryByLabelText("+150 ember")).not.toBeNull();
            expect(again.queryByLabelText("+135 ember")).toBeNull();
            expect(sounded()).toBe(before + 2);
        },
    );
});

describe("the Pine's board on its card", () => {
    /** The Pine's end at `atSeconds`, held after three waves. */
    const endPineAt = (world: WritableWorld, atSeconds: number) =>
        spawn(requireAuthority(world), {
            traits: [
                SiegeTrait({
                    stage: SiegeStage.Held,
                    waves: 3,
                    endedAtSeconds: atSeconds,
                }),
                PineEventTrait({ end: PineEnd.Held }),
            ],
        });

    /** What the Pine's settlement writes for the end at `atSeconds`: the
     *  page's player's receipt and ranking, with `damage` alone on its
     *  board, and the siege marked settled. */
    function settleAt(world: WritableWorld, atSeconds: number, damage: number) {
        settlePineEnds(world);
        const writer = requireAuthority(world);
        const player = readLocalPlayer(world);
        if (!player) throw new Error("No local player.");
        addOrSetTrait(writer, player, PineReceiptTrait, {
            embers: 45,
            roll: [],
            waiting: [],
            rollTier: PayTier.Draw,
            endedAtSeconds: atSeconds,
        });
        addOrSetTrait(writer, player, BoardRankingTrait, {
            results: {
                fight: BoardFight.Pine,
                end: PineEnd.Held,
                seconds: 300,
                counted: 1,
                columns: [
                    BoardColumn.Damage,
                    BoardColumn.Embers,
                    BoardColumn.Revives,
                ].map((column) => ({
                    column,
                    lines:
                        column === BoardColumn.Damage
                            ? [{ name: "ada", value: damage }]
                            : [],
                })),
            },
            own: [{ column: BoardColumn.Damage, rank: 1, value: damage }],
            embers: 45,
            share: CacheShare.Full,
            roll: [],
            stashed: [],
            waiting: [],
            rollTier: PayTier.Draw,
            endedAtSeconds: atSeconds,
            owedFromSeconds: -1,
        });
    }

    function mount(world: WritableWorld) {
        const view = render(
            <WorldProvider world={world}>
                <DayTrack />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        return view;
    }

    it(
        "keeps each card's own board, and a later end's waits for its own card",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            joinAtPine(night.world);
            const first = readUnixSeconds(night.world);
            const siege = endPineAt(night.world, first);
            const view = mount(night.world);
            act(() => night.step(1 / 60));
            //  The card waits for its settlement, a reap's few steps.
            act(() => night.step(0.5));
            expect(view.queryByText("The Pine held")).toBeNull();
            act(() => {
                settleAt(night.world, first, 300);
                night.step(1 / 60);
            });
            expect(view.queryByLabelText("Damage: 300")).not.toBeNull();
            act(() => {
                destroy(writer, siege);
                night.step(1);
            });
            const later = readUnixSeconds(night.world);
            act(() => {
                endPineAt(night.world, later);
                settleAt(night.world, later, 900);
                night.step(1 / 60);
            });
            expect(view.queryByLabelText("Damage: 300")).not.toBeNull();
            expect(view.queryByLabelText("Damage: 900")).toBeNull();
            pressSpace();
            continuePast();
            act(() => night.step(1 / 60));
            expect(view.queryByLabelText("Damage: 900")).not.toBeNull();
        },
    );

    it(
        "stamps the Pine's win count on its plate once the post's mark reaches the page, a step after the pay",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            joinAtPine(night.world);
            const at = readUnixSeconds(night.world);
            endPineAt(night.world, at);
            const view = mount(night.world);
            act(() => night.step(1 / 60));
            act(() => {
                settleAt(night.world, at, 300);
                night.step(1 / 60);
            });
            expect(view.queryByText(/win in this world/)).toBeNull();
            act(() => {
                //  The post's board, which the test world stands alone.
                spawn(writer, {
                    traits: [
                        PineBoardTrait({
                            results: null,
                            mark: {
                                wins: 2,
                                lastWinAtSeconds: at,
                                leaders: [],
                            },
                        }),
                    ],
                });
                night.step(1 / 60);
            });
            expect(
                view.queryByText("Its 2nd win in this world"),
            ).not.toBeNull();
        },
    );

    it(
        "waits for a second event's own settlement after a first with the same outcome",
        { timeout },
        async () => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const writer = requireAuthority(night.world);
            joinAtPine(night.world);
            const first = readUnixSeconds(night.world);
            const siege = endPineAt(night.world, first);
            const view = mount(night.world);
            act(() => {
                settleAt(night.world, first, 300);
                night.step(1 / 60);
            });
            pressSpace();
            continuePast();
            act(() => {
                destroy(writer, siege);
                night.step(1);
            });
            const later = readUnixSeconds(night.world);
            act(() => {
                endPineAt(night.world, later);
                night.step(1 / 60);
            });
            //  The first's receipt and board stand, and name the same
            //  outcome: the second waits for its own.
            act(() => night.step(lateCardSeconds + 1));
            expect(view.queryByText("The Pine held")).toBeNull();
            act(() => {
                settleAt(night.world, later, 900);
                night.step(1 / 60);
            });
            expect(view.queryByLabelText("Damage: 900")).not.toBeNull();
        },
    );

    it.each([
        { isCounted: true, shows: "the card with its board" },
        { isCounted: false, shows: "no card" },
    ])(
        "shows a player beyond the dark at the end, whom it counted $isCounted, $shows",
        { timeout },
        async ({ isCounted }) => {
            const night = await openNight({ second: dawnSeconds + 60 });
            const { x, z } = gameValley.pine;
            addPlayer(night.world, {
                name: "ada",
                account: "ada",
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(x + pineDarkRadius + 40, 0, z),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
            const at = readUnixSeconds(night.world);
            endPineAt(night.world, at);
            const view = mount(night.world);
            act(() => night.step(1 / 60));
            //  A long reap holds the settlement past the late card's seconds,
            //  and a player it counted still gets the card.
            act(() => night.step(lateCardSeconds + 1));
            act(() => {
                if (isCounted) settleAt(night.world, at, 300);
                else settlePineEnds(night.world);
                night.step(1 / 60);
            });
            act(() => night.step(1 / 60));
            expect(view.queryByText("The Pine held") !== null).toBe(isCounted);
            expect(view.queryByLabelText("Damage: 300") !== null).toBe(
                isCounted,
            );
        },
    );
});

describe("the next night's one line between holds", () => {
    const rests: BellState = {
        bell: "Bell rests",
        seconds: 90,
        isResting: true,
    };
    const ready: BellState = {
        bell: "Night 3 ready",
        seconds: 0,
        isResting: false,
    };
    const next: BellState = {
        bell: "Next night at nightfall",
        seconds: 0,
        isResting: false,
    };
    //  Ready to start, in the lantern's light but out of its reach.
    const setup: AwayStripState = {
        kind: "setup",
        missing: [],
        isIn: true,
    };
    const waiting: AwayStripState = { kind: "waiting", line: "Next in line" };

    it.each([
        ["a resting bell over the setup", rests, setup, "bell"],
        ["the setup over the night ready", ready, setup, "away"],
        ["the wait over the next night's clock", next, waiting, "away"],
        ["the next night's clock alone", next, null, "bell"],
        ["the wait alone", undefined, waiting, "away"],
        ["nothing", undefined, null, null],
    ] as const)("shows exactly one: %s", (_, bell, away, kind) => {
        expect(pickQuietNightLine(bell, away)?.kind ?? null).toBe(kind);
    });
});
