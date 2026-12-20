// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    onTestFinished,
    vi,
} from "vitest";
import { CommandStatus, WorldProvider } from "@spawnite/engine";
import {
    addTrait,
    createGameWorld,
    HealthTrait,
    destroy,
    removeTrait,
    requireAuthority,
    spawn,
    stepWorld,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { CastingTrait } from "@spawnite/engine/abilities";
import {
    it,
    setTraitForTest,
    type CreateTestWorldResult,
    type WritableWorld,
} from "@spawnite/engine/testing";
import {
    lessonLines,
    lessonPace,
    countLineWords,
    changeLessons,
    findHotbarGun,
    LessonLine,
    readDrawShootLine,
    readEndedLessons,
    readNextLesson,
    readLessonSeconds,
    type LessonsChange,
    type LessonsState,
} from "../../src/hud/LessonLine";
import { hotbarSlotActions } from "../../src/gathering/hotbarKeys";
import { noBiterNight, readBiterNight } from "../../src/hud/biterNight";
import {
    InventoryTrait,
    readHotbarLayout,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { arms } from "../../src/weapons/arms.plugin";
import { Lesson } from "../../src/hud/lessons";
import { useShownLesson } from "../../src/hud/shownLesson";
import { NewsRank, useTopSlots } from "../../src/hud/topSlots";
import { quickUse } from "../../src/quickUse/quickUse.plugin";
import { game } from "../../src/game";
import { EmberDropTrait } from "../../src/night/embers";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { readRoundItem, RoundKind, WeaponId } from "../../src/weapons/arms";
import { useGunPage } from "../../src/weapons/gunStore";

//  The lessons' line: one at a time, for as long as its words take to read,
//  each the first time its moment comes, and a moment that comes and goes while another line shows waits
//  for that line to end. The page's character and the player's marks are
//  stand-ins, since these cases seat no player.

const page = vi.hoisted(() => ({
    character: null as unknown,
    seen: [] as string[],
    /** The lessons the page told the room it showed. */
    sent: [] as { lesson: string }[],
    /** Whether the room answers, and keeps the mark. */
    isLinked: true,
    /** The heal lesson's line for the character, null where its moment
     *  does not stand. */
    healLine: null as string | null,
}));
vi.mock("../../src/quickUse/healLesson", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/quickUse/healLesson")>()),
    readCharacterLesson: () => page.healLine,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => page.character,
    sendCommand: async (
        _world: unknown,
        _command: unknown,
        payload: { lesson: string },
    ) => {
        page.sent.push(payload);
        if (!page.isLinked) return { status: CommandStatus.Unknown };
        page.seen = [...page.seen, payload.lesson];
        return { status: CommandStatus.Accepted };
    },
    InputPrompt: ({ input }: { input: { name: string } }) => (
        <kbd>{input.name}</kbd>
    ),
}));
vi.mock("../../src/hud/lessons", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/lessons")>()),
    readLessonsSeen: () => page.seen,
}));

/** A lesson's words as the page draws them, its keys among them. */
const readWords = (lesson: Lesson) =>
    lessonLines[lesson]
        .map((part) =>
            typeof part === "string"
                ? part
                : (part.mouse ?? (part.input as { name: string }).name),
        )
        .join("");

beforeEach(() => {
    //  The page's steady clock too, which the lines' ends read.
    vi.useFakeTimers({
        toFake: ["setTimeout", "clearTimeout", "Date", "performance"],
    });
});
afterEach(() => {
    page.healLine = null;
    vi.useRealTimers();
    page.character = null;
    page.seen = [];
    page.sent = [];
    page.isLinked = true;
});

/** A night to level 2 between two waves, so the bell's lesson stays out of
 *  the cases that do not ask for it. */
function spawnNight(world: WritableWorld) {
    return spawn(requireAuthority(world), {
        traits: [SiegeTrait({ level: 2, stage: SiegeStage.Gap })],
    });
}

/** The world, a night on it, the page's character at the middle, and the
 *  lessons drawn for that night. */
function mount({ world, step }: CreateTestWorldResult) {
    const siege = spawnNight(world);
    //  A hunter in the tell's reach closes in too.
    page.seen = [Lesson.TakeDown, Lesson.Shoot];
    page.character = spawn(requireAuthority(world), { position: [0, 0, 0] });
    const view = render(
        <WorldProvider world={world}>
            <LessonLine siege={siege} isHeld={false} />
        </WorldProvider>,
    );
    /** The line on the page, or null. */
    const readLine = () => view.queryByLabelText("Lesson")?.textContent ?? null;
    /** Steps the world once, as a frame does after a write. */
    const settle = () => act(() => step());
    /** Lets `seconds` of the page's clock pass. */
    const wait = (seconds: number) =>
        act(() => {
            vi.advanceTimersByTime(seconds * 1000);
        });
    return { siege, view, readLine, settle, wait };
}

function spawnRunner(world: WritableWorld, siege: Entity) {
    return spawn(requireAuthority(world), {
        position: [12, 0, 0],
        traits: [
            ShadeTrait({ kind: ShadeKind.Shade }),
            SiegeShadeTrait({ siege, isRunner: true }),
        ],
    });
}

/** A creature of `kind` at the rim, 12 m from the page's character. */
function spawnKind(world: WritableWorld, siege: Entity, kind: ShadeKind) {
    return spawn(requireAuthority(world), {
        position: [12, 0, 0],
        traits: [ShadeTrait({ kind }), SiegeShadeTrait({ siege })],
    });
}

/** A hunter 2 m from the page's character, inside the tell's reach. */
function spawnHunter(world: WritableWorld, siege: Entity) {
    return spawn(requireAuthority(world), {
        position: [2, 0, 0],
        traits: [
            ShadeTrait({ kind: ShadeKind.Shade }),
            SiegeShadeTrait({ siege }),
        ],
    });
}

/** `hunter`'s wind-up at the player, which lasts about a second. */
function tellOnce(
    world: WritableWorld,
    hunter: Entity,
    settle: () => void,
    wait: (seconds: number) => void,
) {
    addTrait(requireAuthority(world), hunter, CastingTrait);
    settle();
    wait(1);
    removeTrait(requireAuthority(world), hunter, CastingTrait);
    settle();
}

function spawnEmber(world: WritableWorld, siege: Entity) {
    return spawn(requireAuthority(world), {
        position: [3, 0, 0],
        traits: [EmberDropTrait({ siege })],
    });
}

describe("the lessons of a night", () => {
    it.for([SiegeStage.Wave, SiegeStage.Ready])(
        "keeps the night the flame-biter's line shows on for their marks, in its %s too",
        (stage, { createTestWorld }) => {
            const made = createTestWorld({ plugins: [] });
            const { siege, view, readLine, settle } = mount(made);
            setTraitForTest(siege, SiegeTrait, { stage });
            spawn(requireAuthority(made.world), {
                position: [12, 0, 0],
                traits: [
                    ShadeTrait({ kind: ShadeKind.Shade }),
                    SiegeShadeTrait({ siege, isFlameBiter: true }),
                ],
            });
            expect(readBiterNight(made.world).night).toBeUndefined();
            settle();
            expect(readLine()).toBe(
                "Shoot the biter in the green coat before it reaches the lantern.",
            );
            expect(readBiterNight(made.world)).toEqual({
                night: siege,
                isShown: true,
            });
            view.unmount();
        },
    );

    it("forgets the flame-biters' night when the record's mark comes off, as a play check's start over does", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { siege, view, readLine, settle } = mount(made);
        const biter = spawn(requireAuthority(made.world), {
            position: [12, 0, 0],
            traits: [
                ShadeTrait({ kind: ShadeKind.Shade }),
                SiegeShadeTrait({ siege, isFlameBiter: true }),
            ],
        });
        settle();
        expect(readLine()).toBe(readWords(Lesson.FlameBiter));
        settle();
        expect(page.seen).toContain(Lesson.FlameBiter);
        expect(readBiterNight(made.world).isShown).toBe(true);
        //  A window holds the line as the start over takes the mark off and
        //  the night with it.
        const holdLine = (isHeld: boolean) =>
            view.rerender(
                <WorldProvider world={made.world}>
                    <LessonLine siege={siege} isHeld={isHeld} />
                </WorldProvider>,
            );
        holdLine(true);
        page.seen = [Lesson.TakeDown, Lesson.Shoot];
        destroy(requireAuthority(made.world), biter);
        settle();
        expect(readBiterNight(made.world)).toEqual(noBiterNight);
        //  The window closes: the old line does not come back to mark the
        //  page taught, so the next night's flame-biters are marked.
        holdLine(false);
        settle();
        expect(readLine()).toBeNull();
        expect(readBiterNight(made.world)).toEqual(noBiterNight);
        view.unmount();
    });

    it("shows no line through the lead or as the first wave opens once the aim's is seen, since the lead's own line says the task", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { siege, view, readLine, settle, wait } = mount(made);
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Ready,
        }));
        settle();
        expect(readLine()).toBeNull();
        wait(1);
        settle();
        expect(readLine()).toBeNull();
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Wave,
        }));
        settle();
        expect(readLine()).toBeNull();
        view.unmount();
    });

    it("shows the runner and ember in order when both first appear in a wave", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        const authority = requireAuthority(world);
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Wave,
        }));
        settle();
        expect(readLine()).toBeNull();
        const runner = spawnRunner(world, siege);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Runner));
        wait(1);
        destroy(authority, runner);
        const ember = spawnEmber(world, siege);
        settle();
        destroy(authority, ember);
        settle();
        wait(readLessonSeconds(Lesson.Runner) - 1);
        expect(readLine()).toBe(readWords(Lesson.Ember));
        settle();
        wait(readLessonSeconds(Lesson.Ember));
        expect(readLine()).toBeNull();
        expect(page.sent).toEqual([
            { lesson: Lesson.Runner },
            { lesson: Lesson.Ember },
        ]);
        view.unmount();
    });

    it("lets a hunter's tell that starts and ends under the runner's line lapse, since its glow has passed", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        spawnRunner(world, siege);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Runner));
        wait(1);
        const hunter = spawnHunter(world, siege);
        tellOnce(world, hunter, settle, wait);
        //  The runner's line keeps its own time.
        expect(readLine()).toBe(readWords(Lesson.Runner));
        wait(readLessonSeconds(Lesson.Runner) - 2 + 0.1);
        expect(readLine()).toBeNull();
        //  The next glow, with the line free, shows it.
        tellOnce(world, hunter, settle, wait);
        expect(readLine()).toBe(readWords(Lesson.Tell));
        view.unmount();
    });

    it.for([
        { end: "its own time, with the player still hurt", isStanding: true },
        { end: "the moment's passing", isStanding: false },
    ])(
        "gives the heal's line, which the card draws, a turn that ends with $end, then the next",
        ({ isStanding }, { createTestWorld }) => {
            const made = createTestWorld({ plugins: [] });
            const { world } = made;
            const { siege, view, readLine, settle, wait } = mount(made);
            page.healLine = "Press";
            addTrait(
                requireAuthority(world),
                page.character as Entity,
                HealthTrait,
                {
                    current: 50,
                    maximum: 100,
                },
            );
            settle();
            expect(useShownLesson.getState().lesson).toBe(Lesson.Heal);
            //  On the card alone.
            expect(readLine()).toBeNull();
            spawnRunner(world, siege);
            settle();
            wait(1);
            expect(useShownLesson.getState().lesson).toBe(Lesson.Heal);
            if (!isStanding) {
                page.healLine = null;
                settle();
            } else wait(readLessonSeconds(Lesson.Heal) - 1);
            expect(readLine()).toBe(readWords(Lesson.Runner));
            expect(useShownLesson.getState().lesson).toBe(Lesson.Runner);
            expect(page.sent).toContainEqual({ lesson: Lesson.Heal });
            view.unmount();
            expect(useShownLesson.getState().lesson).toBeNull();
        },
    );

    it("lets the heal's prompt through a higher line of the news row, which holds the line drawn there, and shows that line after", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, readLine, settle, wait } = mount(made);
        onTestFinished(() => useTopSlots.setState({ nodes: {}, news: [] }));
        spawnRunner(world, siege);
        settle();
        wait(1);
        expect(readLine()).toBe(readWords(Lesson.Runner));
        //  A wave cleared takes the news row.
        act(() =>
            useTopSlots.setState(({ news }) => ({
                news: [...news, { id: "cleared", rank: NewsRank.Cleared }],
            })),
        );
        expect(readLine()).toBeNull();
        page.healLine = "Press";
        addTrait(
            requireAuthority(world),
            page.character as Entity,
            HealthTrait,
            {
                current: 50,
                maximum: 100,
            },
        );
        settle();
        expect(useShownLesson.getState().lesson).toBe(Lesson.Heal);
        page.healLine = null;
        settle();
        expect(readLine()).toBeNull();
        act(() =>
            useTopSlots.setState(({ news }) => ({
                news: news.filter(({ id }) => id !== "cleared"),
            })),
        );
        expect(readLine()).toBe(readWords(Lesson.Runner));
    });

    it("draws the heal's line itself on a touch screen, which has no quick item's card, from a pointer's change on", ({
        createTestWorld,
    }) => {
        const pointer = { matches: false, heard: new Set<() => void>() };
        vi.stubGlobal("matchMedia", () => ({
            get matches() {
                return pointer.matches;
            },
            addEventListener: (_: string, heard: () => void) =>
                pointer.heard.add(heard),
            removeEventListener: (_: string, heard: () => void) =>
                pointer.heard.delete(heard),
        }));
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        const made = createTestWorld({ plugins: [] });
        const { view, readLine, settle } = mount(made);
        page.healLine = "Press";
        addTrait(
            requireAuthority(made.world),
            page.character as Entity,
            HealthTrait,
            { current: 50, maximum: 100 },
        );
        settle();
        //  With a mouse, the card's.
        expect(readLine()).toBeNull();
        act(() => {
            pointer.matches = true;
            for (const heard of pointer.heard) heard();
        });
        const [item, use] = [quickUse.actions.item, quickUse.actions.use].map(
            (input) => (input as unknown as { name: string }).name,
        );
        expect(readLine()).toBe(`Tap ${item}, then hold ${use} to heal`);
        expect(page.sent).toContainEqual({ lesson: Lesson.Heal });
        //  The card shows another item: a hold opens the wheel.
        page.healLine = "Hold";
        settle();
        expect(readLine()).toBe(
            `Hold ${item} to choose a heal, then hold ${use}`,
        );
        view.unmount();
    });

    it("teaches an ember picked up under another line after that line", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        spawnRunner(world, siege);
        settle();
        const ember = spawnEmber(world, siege);
        settle();
        wait(0.5);
        destroy(requireAuthority(world), ember);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Runner));
        wait(readLessonSeconds(Lesson.Runner));
        expect(readLine()).toBe(readWords(Lesson.Ember));
        wait(readLessonSeconds(Lesson.Ember));
        expect(readLine()).toBeNull();
        view.unmount();
    });

    it("shows each lesson once, however often its event comes, in the order the events came", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        const runner = spawnRunner(world, siege);
        settle();
        //  Under the runner's line an ember comes, then two tells.
        const ember = spawnEmber(world, siege);
        settle();
        destroy(requireAuthority(world), ember);
        settle();
        const hunter = spawnHunter(world, siege);
        tellOnce(world, hunter, settle, wait);
        tellOnce(world, hunter, settle, wait);
        const shown: (string | null)[] = [readLine()];
        for (const lesson of [Lesson.Runner, Lesson.Ember]) {
            wait(readLessonSeconds(lesson));
            shown.push(readLine());
            settle();
        }
        //  The tells came and went under the lines, so they lapsed.
        expect(shown).toEqual([
            readWords(Lesson.Runner),
            readWords(Lesson.Ember),
            null,
        ]);
        //  Each told to the room once, as it showed.
        expect(page.sent).toEqual([
            { lesson: Lesson.Runner },
            { lesson: Lesson.Ember },
        ]);
        //  Each event again, once its line is taught: nothing shows.
        destroy(requireAuthority(world), runner);
        spawnRunner(world, siege);
        spawnEmber(world, siege);
        settle();
        expect(readLine()).toBeNull();
        wait(readLessonSeconds(Lesson.Runner));
        expect(readLine()).toBeNull();
        view.unmount();
    });

    it.for([
        {
            away: 1,
            back: [readWords(Lesson.Runner), readWords(Lesson.Ember)],
        },
        //  A fractional millisecond, which a timer cannot take.
        {
            away: 1.0005,
            back: [readWords(Lesson.Runner), readWords(Lesson.Ember)],
        },
        {
            away: readLessonSeconds(Lesson.Runner) + 1,
            back: [readWords(Lesson.Ember)],
        },
    ])(
        "keeps a night's lessons and the line's end while the view is away $away s, so a return repeats none and loses none waiting",
        ({ away, back }, { createTestWorld }) => {
            const made = createTestWorld({ plugins: [] });
            const { world } = made;
            const { siege, view, readLine, settle, wait } = mount(made);
            spawnRunner(world, siege);
            settle();
            const ember = spawnEmber(world, siege);
            settle();
            destroy(requireAuthority(world), ember);
            settle();
            expect(readLine()).toBe(readWords(Lesson.Runner));
            //  The HUD shows another night for a while, as at the Pine.
            view.unmount();
            wait(away);
            const again = render(
                <WorldProvider world={world}>
                    <LessonLine siege={siege} isHeld={false} />
                </WorldProvider>,
            );
            settle();
            const readAgain = () =>
                again.queryByLabelText("Lesson")?.textContent ?? null;
            //  Each line read just before its end, the runner's at its own
            //  time from the start.
            const shown: (string | null)[] = [];
            if (away < readLessonSeconds(Lesson.Runner)) {
                wait(readLessonSeconds(Lesson.Runner) - away - 0.1);
                shown.push(readAgain());
                wait(0.2);
            }
            shown.push(readAgain());
            wait(readLessonSeconds(Lesson.Ember));
            expect(shown).toEqual(back);
            expect(readAgain()).toBeNull();
            again.unmount();
        },
    );

    it("ends each line on time when the wall clock is set back or on under it", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        spawnRunner(world, siege);
        settle();
        const ember = spawnEmber(world, siege);
        settle();
        destroy(requireAuthority(world), ember);
        settle();
        //  The runner's line from 0 s, then the ember's: each read
        //  0.1 s before and after its end, the wall clock set back a minute
        //  under the first and on an hour under the second.
        const shown: (string | null)[] = [];
        vi.setSystemTime(Date.now() - 60_000);
        wait(readLessonSeconds(Lesson.Runner) - 0.1);
        shown.push(readLine());
        wait(0.2);
        shown.push(readLine());
        vi.setSystemTime(Date.now() + 3_600_000);
        wait(readLessonSeconds(Lesson.Ember) - 0.2);
        shown.push(readLine());
        wait(0.2);
        shown.push(readLine());
        expect(shown).toEqual([
            readWords(Lesson.Runner),
            readWords(Lesson.Ember),
            readWords(Lesson.Ember),
            null,
        ]);
        view.unmount();
    });

    it("shows nothing on a return after the last line's end with none waiting", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        spawnRunner(world, siege);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Runner));
        view.unmount();
        wait(readLessonSeconds(Lesson.Runner) + 1);
        const again = render(
            <WorldProvider world={world}>
                <LessonLine siege={siege} isHeld={false} />
            </WorldProvider>,
        );
        settle();
        expect(again.queryByLabelText("Lesson")).toBeNull();
        again.unmount();
    });

    it("teaches nothing twice on the next night, and keeps what waited for it", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        spawnRunner(world, siege);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Runner));
        wait(readLessonSeconds(Lesson.Runner));
        const next = spawnNight(world);
        view.rerender(
            <WorldProvider world={world}>
                <LessonLine siege={next} isHeld={false} />
            </WorldProvider>,
        );
        settle();
        spawnRunner(world, next);
        settle();
        expect(readLine()).toBeNull();
        spawnEmber(world, next);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Ember));
        view.unmount();
    });

    it("teaches nothing the player's record holds, on any page", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { siege, view, readLine, settle } = mount(made);
        page.seen = Object.values(Lesson);
        setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Wave });
        spawnRunner(made.world, siege);
        spawnEmber(made.world, siege);
        settle();
        expect(readLine()).toBeNull();
        view.unmount();
    });

    //  The words and the seconds as a player meets them, written out once here
    //  so a changed line or length fails; the cases above read the module's.
    it.for([
        {
            event: "a night's lead with the revolver in hand",
            line: "Hold RMB to aim, LMB to shoot.",
            seconds: 8,
            told: [Lesson.Crouch],
            stand: (_world: WritableWorld, siege: Entity) => {
                useGunPage.setState({ drawn: WeaponId.Revolver });
                onTestFinished(() => useGunPage.setState({ drawn: null }));
                setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Ready });
            },
        },
        {
            event: "a night's lead with a tool in hand and no gun on the hotbar",
            line: "Hold RMB to aim, LMB to shoot.",
            seconds: 8,
            told: [Lesson.Crouch],
            stand: (_world: WritableWorld, siege: Entity) =>
                setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Ready }),
        },
        {
            event: "a tell",
            line: "Sidestep when a hunter glows.",
            seconds: 6,
            stand: (world: WritableWorld, siege: Entity) =>
                addTrait(
                    requireAuthority(world),
                    spawnHunter(world, siege),
                    CastingTrait,
                ),
        },
        {
            event: "a runner",
            line: "Shoot runners before they reach the lantern.",
            seconds: 6,
            stand: spawnRunner,
        },
        {
            event: "a caster",
            line: "Dodge the fire, then shoot the thrower.",
            seconds: 6,
            stand: (world: WritableWorld, siege: Entity) =>
                spawnKind(world, siege, ShadeKind.Caster),
        },
        {
            event: "a heavy",
            line: "Keep your distance from the heavy.",
            seconds: 6,
            stand: (world: WritableWorld, siege: Entity) =>
                spawnKind(world, siege, ShadeKind.Breaker),
        },
        {
            event: "an ember",
            line: "Walk over embers to restore the lantern's flame.",
            seconds: 6,
            stand: spawnEmber,
        },
    ])(
        "shows $line for $seconds s on $event",
        ({ line, seconds, stand, told }, { createTestWorld }) => {
            const made = createTestWorld({ plugins: [] });
            const { siege, view, readLine, settle } = mount(made);
            page.seen = [...(told ?? page.seen)];
            stand(made.world, siege);
            settle();
            expect(readLine()).toBe(line);
            act(() => {
                vi.advanceTimersByTime(seconds * 1000 - 1);
            });
            expect(readLine()).toBe(line);
            act(() => {
                vi.advanceTimersByTime(1);
            });
            expect(readLine()).toBeNull();
            view.unmount();
        },
    );

    it("tells a kind met and gone under another line once that line ends", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { world } = made;
        const { siege, view, readLine, settle, wait } = mount(made);
        spawnEmber(world, siege);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Ember));
        //  A caster comes and falls in the ember's time.
        const caster = spawnKind(world, siege, ShadeKind.Caster);
        settle();
        wait(1);
        destroy(requireAuthority(world), caster);
        settle();
        wait(readLessonSeconds(Lesson.Ember) - 1);
        settle();
        expect(readLine()).toBe(readWords(Lesson.Caster));
        view.unmount();
    });

    it("sends a mark the link lost again until the room keeps it", async ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { siege, view, settle } = mount(made);
        const waitAnswered = (seconds: number) =>
            act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
        page.isLinked = false;
        spawnRunner(made.world, siege);
        settle();
        await waitAnswered(1);
        expect(page.sent).toEqual([{ lesson: Lesson.Runner }]);
        await waitAnswered(5);
        expect(page.sent).toHaveLength(2);
        page.isLinked = true;
        await waitAnswered(5);
        expect(page.sent).toHaveLength(3);
        settle();
        await waitAnswered(60);
        expect(page.sent).toHaveLength(3);
        view.unmount();
    });

    it("stops sending a mark whose answer the link lost once the player's record holds it", async ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { siege, view, settle } = mount(made);
        page.isLinked = false;
        spawnRunner(made.world, siege);
        settle();
        page.seen = [...page.seen, Lesson.Runner];
        settle();
        await act(() => vi.advanceTimersByTimeAsync(60_000));
        expect(page.sent).toEqual([{ lesson: Lesson.Runner }]);
        view.unmount();
    });

    it("hides its line under an open window, for the rest of its time after", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { siege, view, readLine, settle, wait } = mount(made);
        const draw = (isHeld: boolean) =>
            view.rerender(
                <WorldProvider world={made.world}>
                    <LessonLine siege={siege} isHeld={isHeld} />
                </WorldProvider>,
            );
        spawnRunner(made.world, siege);
        settle();
        wait(2);
        draw(true);
        expect(readLine()).toBeNull();
        wait(30);
        draw(false);
        expect(readLine()).toBe(readWords(Lesson.Runner));
        wait(readLessonSeconds(Lesson.Runner) - 2 - 0.1);
        expect(readLine()).toBe(readWords(Lesson.Runner));
        wait(0.2);
        expect(readLine()).toBeNull();
        view.unmount();
    });

    it("starts a world made after another with nothing taught or waiting, its night at the same number", () => {
        const first = createGameWorld(game);
        //  Freed before the second world is made, or as the case fails.
        let isFirstDestroyed = false;
        const destroyFirst = () => {
            if (isFirstDestroyed) return;
            isFirstDestroyed = true;
            first.destroy();
        };
        onTestFinished(destroyFirst);
        const siege = spawnNight(first);
        page.seen = [Lesson.TakeDown];
        page.character = spawn(requireAuthority(first), {
            position: [0, 0, 0],
        });
        const view = render(
            <WorldProvider world={first}>
                <LessonLine siege={siege} isHeld={false} />
            </WorldProvider>,
        );
        const readLine = () =>
            view.queryByLabelText("Lesson")?.textContent ?? null;
        spawnRunner(first, siege);
        act(() => stepWorld(first));
        const ember = spawnEmber(first, siege);
        act(() => stepWorld(first));
        destroy(requireAuthority(first), ember);
        act(() => stepWorld(first));
        expect(readLine()).toBe(readWords(Lesson.Runner));
        //  The page's world goes and another takes its place, as a hot
        //  update makes one, reusing the first's numbers.
        destroyFirst();
        const second = createGameWorld(game);
        page.seen = [Lesson.TakeDown];
        onTestFinished(() => second.destroy());
        const next = spawnNight(second);
        expect(next).toBe(siege);
        page.character = spawn(requireAuthority(second), {
            position: [0, 0, 0],
        });
        view.rerender(
            <WorldProvider world={second}>
                <LessonLine siege={next} isHeld={false} />
            </WorldProvider>,
        );
        act(() => stepWorld(second));
        expect(readLine()).toBeNull();
        spawnRunner(second, next);
        act(() => stepWorld(second));
        expect(readLine()).toBe(readWords(Lesson.Runner));
        act(() => {
            vi.advanceTimersByTime(readLessonSeconds(Lesson.Runner) * 1000);
        });
        expect(readLine()).toBeNull();
        view.unmount();
    });
});

/** A change on `world`, with nothing standing and no mark kept. */
const changeOn = (world: World, change: Partial<LessonsChange>) => ({
    world,
    moments: [],
    seen: [],
    isHeld: false,
    atMs: 0,
    ...change,
});

describe("the lessons' queue", () => {
    const world = {} as World;
    const start = {
        world,
        waiting: new Map(),
        told: new Set(),
        seen: [],
        shown: null,
        paused: [],
    } as LessonsState;

    const urgentFlameBiterMs = readLessonSeconds(Lesson.FlameBiter) * 1000;

    it("keeps the flame-biter's warning on screen 8.5 s, though its words take less", () => {
        expect(readLessonSeconds(Lesson.FlameBiter)).toBe(8.5);
    });

    it("gives every line more time than its words take to read, and the longer line more", () => {
        for (const lesson of Object.values(Lesson)) {
            const words = countLineWords(lessonLines[lesson]);
            const seconds = readLessonSeconds(lesson);
            expect(seconds, lesson).toBeGreaterThanOrEqual(lessonPace.least);
            expect(seconds, lesson).toBeLessThanOrEqual(lessonPace.most);
            //  A plain reading pace of about 4 words a second, twice over.
            if (seconds < lessonPace.most)
                expect(seconds, lesson).toBeGreaterThan(words / 2);
        }
        expect(readLessonSeconds(Lesson.Bank)).toBeGreaterThan(
            readLessonSeconds(Lesson.Tell),
        );
    });

    it("shows the flame-biter's warning long enough to read twice, at least 8 s", () => {
        const shown = changeLessons(
            start,
            changeOn(world, { moments: [Lesson.FlameBiter] }),
        );
        expect(shown.shown?.lesson).toBe(Lesson.FlameBiter);
        expect(shown.shown?.leftMs).toBeGreaterThanOrEqual(8_000);
    });

    const crouchMs = readLessonSeconds(Lesson.Crouch) * 1000;

    it("starts no line while the page holds them, and the one waiting after it", () => {
        const held = changeLessons(
            start,
            changeOn(world, { moments: [Lesson.Crouch], isHeld: true }),
        );
        expect(held.shown).toBeNull();
        const letGo = changeLessons(
            held,
            changeOn(world, { moments: [Lesson.Crouch], atMs: 9_000 }),
        );
        expect(letGo.shown).toEqual({
            lesson: Lesson.Crouch,
            leftMs: crouchMs,
            runsFromMs: 9_000,
        });
    });

    it("keeps the rest of a line's time while the page holds it, and runs on after", () => {
        const on = (change: Partial<LessonsChange>) =>
            changeOn(world, { moments: [Lesson.Crouch], ...change });
        const shown = changeLessons(start, on({}));
        const held = changeLessons(shown, on({ isHeld: true, atMs: 2_000 }));
        const still = changeLessons(held, on({ isHeld: true, atMs: 60_000 }));
        expect(still.shown).toEqual({
            lesson: Lesson.Crouch,
            leftMs: crouchMs - 2_000,
            runsFromMs: null,
        });
        const back = changeLessons(still, on({ moments: [], atMs: 70_000 }));
        expect(back.shown?.lesson).toBe(Lesson.Crouch);
        const readAt = (atMs: number) =>
            changeLessons(back, on({ moments: [], atMs })).shown;
        expect(readAt(68_000 + crouchMs - 100)).not.toBeNull();
        expect(readAt(68_000 + crouchMs)).toBeNull();
    });

    it("drops a held line whose mark the room took off, as a play check's start over does", () => {
        const on = (change: Partial<LessonsChange>) =>
            changeOn(world, { moments: [Lesson.FlameBiter], ...change });
        const shown = changeLessons(start, on({}));
        const kept = changeLessons(
            shown,
            on({ seen: [Lesson.FlameBiter], isHeld: true, atMs: 1_000 }),
        );
        expect(kept.shown?.lesson).toBe(Lesson.FlameBiter);
        const reset = changeLessons(
            kept,
            on({ moments: [], isHeld: true, atMs: 2_000 }),
        );
        expect(reset.shown).toBeNull();
        const back = changeLessons(reset, on({ moments: [], atMs: 3_000 }));
        expect(back.shown).toBeNull();
    });

    it("ends a line that ends with its moment once the moment passed, and no other", () => {
        const shownOf = (lesson: Lesson) =>
            changeLessons(start, changeOn(world, { moments: [lesson] }));
        const at = (state: LessonsState, ended: readonly Lesson[]) =>
            changeLessons(state, changeOn(world, { atMs: 1_000, ended })).shown
                ?.lesson ?? null;
        const heal = shownOf(Lesson.Heal);
        expect(at(heal, [])).toBe(Lesson.Heal);
        expect(at(heal, [Lesson.Heal])).toBeNull();
        expect(at(shownOf(Lesson.Crouch), [Lesson.Heal])).toBe(Lesson.Crouch);
    });

    const reloadMs = readLessonSeconds(Lesson.Ember) * 1000;

    /** A reload line shown at 0, the room's mark for it coming at
     *  `markAtMs`, broken into by the warning at 1 s. */
    const breakIn = (markAtMs: number) => {
        const seenAt = (atMs: number) =>
            atMs >= markAtMs ? [Lesson.Ember] : [];
        let state = changeLessons(
            start,
            changeOn(world, { moments: [Lesson.Ember] }),
        );
        state = changeLessons(
            state,
            changeOn(world, {
                moments: [Lesson.FlameBiter],
                seen: seenAt(1_000),
                atMs: 1_000,
            }),
        );
        state = changeLessons(
            state,
            changeOn(world, { seen: seenAt(1_500), atMs: 1_500 }),
        );
        return { state, seenAt };
    };

    it("breaks into the line on screen with the first flame-biter's warning, and shows that line again after it for the time it had left", () => {
        for (const markAtMs of [500, 1_500]) {
            const { state, seenAt } = breakIn(markAtMs);
            expect(state.shown?.lesson).toBe(Lesson.FlameBiter);
            const after = changeLessons(
                state,
                changeOn(world, {
                    seen: seenAt(9_000),
                    atMs: 1_000 + urgentFlameBiterMs,
                }),
            );
            expect(after.shown).toEqual({
                lesson: Lesson.Ember,
                leftMs: reloadMs - 1_000,
                runsFromMs: 1_000 + urgentFlameBiterMs,
            });
        }
    });

    it("keeps a line the warning broke into through a window held long past it", () => {
        const { state } = breakIn(500);
        const held = changeLessons(
            state,
            changeOn(world, {
                seen: [Lesson.Ember],
                isHeld: true,
                atMs: 2_000,
            }),
        );
        const late = 2_000 + 10 * 60_000;
        const back = changeLessons(
            held,
            changeOn(world, { seen: [Lesson.Ember], atMs: late }),
        );
        //  The warning's own rest runs first, then the reload's.
        expect(back.shown?.lesson).toBe(Lesson.FlameBiter);
        const after = changeLessons(
            back,
            changeOn(world, {
                seen: [Lesson.Ember],
                atMs: late + urgentFlameBiterMs,
            }),
        );
        expect(after.shown?.lesson).toBe(Lesson.Ember);
        expect(after.shown?.leftMs).toBe(reloadMs - 1_000);
    });

    it("keeps each line broken into when the warning breaks into a heal that stepped in for a held line, and shows them again latest first", () => {
        const healMs = readLessonSeconds(Lesson.Heal) * 1000;
        const fromMs = 3_000 + urgentFlameBiterMs;
        //  Each row: the change, then the line on screen with its time left,
        //  and the lines broken into, the latest last.
        const rows: [
            Partial<LessonsChange>,
            Lesson | null,
            number | null,
            Lesson[],
        ][] = [
            [{ moments: [Lesson.Ember] }, Lesson.Ember, reloadMs, []],
            [
                { seen: [Lesson.Ember], isNewsHeld: true, atMs: 1_000 },
                Lesson.Ember,
                reloadMs - 1_000,
                [],
            ],
            [
                {
                    moments: [Lesson.Heal],
                    seen: [Lesson.Ember],
                    isNewsHeld: true,
                    atMs: 2_000,
                },
                Lesson.Heal,
                healMs,
                [Lesson.Ember],
            ],
            [
                {
                    moments: [Lesson.Heal, Lesson.FlameBiter],
                    seen: [Lesson.Ember, Lesson.Heal],
                    isNewsHeld: true,
                    atMs: 3_000,
                },
                Lesson.FlameBiter,
                urgentFlameBiterMs,
                [Lesson.Ember, Lesson.Heal],
            ],
            [
                {
                    moments: [Lesson.Heal, Lesson.FlameBiter],
                    seen: [Lesson.Ember, Lesson.Heal, Lesson.FlameBiter],
                    isNewsHeld: true,
                    atMs: fromMs,
                },
                Lesson.Heal,
                healMs - 1_000,
                [Lesson.Ember],
            ],
            [
                {
                    seen: [Lesson.Ember, Lesson.Heal, Lesson.FlameBiter],
                    isNewsHeld: true,
                    ended: [Lesson.Heal],
                    atMs: fromMs + 500,
                },
                null,
                null,
                [Lesson.Ember],
            ],
            [
                {
                    seen: [Lesson.Ember, Lesson.Heal, Lesson.FlameBiter],
                    atMs: fromMs + 600,
                },
                Lesson.Ember,
                reloadMs - 1_000,
                [],
            ],
        ];
        let state = start;
        for (const [change, lesson, leftMs, paused] of rows) {
            state = changeLessons(state, changeOn(world, change));
            expect(state.shown?.lesson ?? null).toBe(lesson);
            expect(state.shown?.leftMs ?? null).toBe(leftMs);
            expect(state.paused.map((line) => line.lesson)).toEqual(paused);
        }
    });

    it("drops a line the warning broke into once a start over takes its mark off", () => {
        const { state } = breakIn(500);
        const reset = changeLessons(
            state,
            changeOn(world, { seen: [], atMs: 2_000 }),
        );
        expect(reset.paused).toEqual([]);
    });

    it("ends the flame-biter's warning once no biter comes or stands, on screen, held or waiting", () => {
        const on = (change: Partial<LessonsChange>) =>
            changeOn(world, { moments: [Lesson.FlameBiter], ...change });
        const shown = changeLessons(start, on({}));
        const gone = { moments: [], ended: [Lesson.FlameBiter], atMs: 1_000 };
        expect(changeLessons(shown, on(gone)).shown).toBeNull();
        const held = changeLessons(shown, on({ isHeld: true, atMs: 500 }));
        const closed = changeLessons(held, on({ ...gone, isHeld: true }));
        expect(
            changeLessons(closed, on({ moments: [], atMs: 2_000 })).shown,
        ).toBeNull();
        const waiting = changeLessons(start, on({ isHeld: true }));
        const passed = changeLessons(waiting, on({ ...gone, isHeld: true }));
        expect(passed.waiting.has(Lesson.FlameBiter)).toBe(false);
        //  A biter standing as the warning starts keeps it on screen.
        expect(
            changeLessons(shown, on({ atMs: 1_000, ended: [Lesson.Heal] }))
                .shown?.lesson,
        ).toBe(Lesson.FlameBiter);
    });

    it("ends the heal's line with its answer and the warning with its threat", () => {
        expect(
            readEndedLessons({ isHealAnswered: false, isBiterGone: false }),
        ).toEqual([]);
        expect(
            readEndedLessons({ isHealAnswered: true, isBiterGone: true }),
        ).toEqual([Lesson.Heal, Lesson.FlameBiter]);
        expect(
            readEndedLessons({ isHealAnswered: false, isBiterGone: true }),
        ).toEqual([Lesson.FlameBiter]);
    });

    it("drops a waiting flame-biter's warning once no biter is coming or standing", () => {
        const held = changeLessons(
            start,
            changeOn(world, { moments: [Lesson.FlameBiter], isHeld: true }),
        );
        expect(held.waiting.has(Lesson.FlameBiter)).toBe(true);
        const gone = changeLessons(
            held,
            changeOn(world, { moments: [], isHeld: true, atMs: 1_000 }),
        );
        expect(gone.waiting.has(Lesson.FlameBiter)).toBe(false);
        expect(
            changeLessons(gone, changeOn(world, { moments: [], atMs: 2_000 }))
                .shown,
        ).toBeNull();
    });

    it("tells the first ember next after the flame-biter's, ahead of every prompt met before it but a runner", () => {
        const fought = [Lesson.TakeDown, Lesson.Tell, Lesson.Ember];
        let state = changeLessons(
            start,
            changeOn(world, { moments: [Lesson.Shoot] }),
        );
        state = changeLessons(
            state,
            changeOn(world, { moments: fought, atMs: 1_000 }),
        );
        state = changeLessons(
            state,
            changeOn(world, {
                moments: fought,
                atMs: readLessonSeconds(Lesson.Shoot) * 1000,
            }),
        );
        expect(state.shown?.lesson).toBe(Lesson.Ember);
        expect(
            readNextLesson(
                new Map([
                    [Lesson.Runner, null],
                    [Lesson.Ember, null],
                    [Lesson.FlameBiter, null],
                ]),
            ),
        ).toBe(Lesson.FlameBiter);
        expect(
            readNextLesson(
                new Map([
                    [Lesson.TakeDown, null],
                    [Lesson.Runner, null],
                    [Lesson.Ember, null],
                ]),
            ),
        ).toBe(Lesson.Runner);
    });

    it("says what an ember does for the lantern", () => {
        const [words] = lessonLines[Lesson.Ember];
        expect(words).toMatch(
            /^Walk over embers to restore the lantern's flame\./,
        );
    });

    it("lets a key's lesson go with its moment under another line, to be told at its next", () => {
        let state = changeLessons(
            start,
            changeOn(world, { moments: [Lesson.Crouch] }),
        );
        state = changeLessons(
            state,
            changeOn(world, {
                moments: [Lesson.Crouch, Lesson.TakeDown],
                atMs: 1_000,
            }),
        );
        //  Clear of the creature under the bell's line.
        state = changeLessons(state, changeOn(world, { atMs: 2_000 }));
        state = changeLessons(state, changeOn(world, { atMs: 6_000 }));
        expect(state.shown).toBeNull();
        state = changeLessons(
            state,
            changeOn(world, { moments: [Lesson.TakeDown], atMs: 60_000 }),
        );
        expect(state.shown?.lesson).toBe(Lesson.TakeDown);
    });

    //  The gun refills by itself in a second or two, under another line or
    //  a held page, and the reload's words hold after it.
    it.for([
        {
            case: "under the bell's line",
            changes: [
                { moments: [Lesson.Crouch] },
                { moments: [Lesson.Crouch, Lesson.Ember], atMs: 1_000 },
                { moments: [Lesson.Crouch], atMs: 2_500 },
                { moments: [], atMs: 6_000 },
            ],
        },
        {
            case: "under a held page",
            changes: [
                { moments: [Lesson.Ember], isHeld: true },
                { moments: [], isHeld: true, atMs: 1_500 },
                { moments: [], atMs: 30_000 },
            ],
        },
    ] as { case: string; changes: Partial<LessonsChange>[] }[])(
        "keeps the reload's line past the gun's own refill $case",
        ({ changes }) => {
            let state = start;
            for (const change of changes)
                state = changeLessons(state, changeOn(world, change));
            expect(state.shown?.lesson).toBe(Lesson.Ember);
        },
    );

    //  An introduction, a kind's line or the mark's, is a fact of the game
    //  met once: kept from its moment until it shows, after every prompt
    //  to act waiting with it. Each case is the changes in order and the
    //  line on screen at the end.
    it.for([
        {
            case: "a caster met and gone under the bell's line, shown a minute on",
            changes: [
                { moments: [Lesson.Crouch] },
                { moments: [Lesson.Crouch, Lesson.Caster], atMs: 1_000 },
                { moments: [Lesson.Crouch], atMs: 2_000 },
                { moments: [], atMs: 60_000 },
            ],
            shown: Lesson.Caster,
        },
        {
            case: "a first mark met under the knockout and cleared at the respawn, shown once the page lets go",
            changes: [
                { moments: [Lesson.Mark], isHeld: true },
                { moments: [], isHeld: true, atMs: 20_000 },
                { moments: [], atMs: 90_000 },
            ],
            shown: Lesson.Mark,
        },
        {
            case: "a reload met after a caster, both waiting under the bell's line, shown first",
            changes: [
                { moments: [Lesson.Crouch] },
                { moments: [Lesson.Crouch, Lesson.Caster], atMs: 1_000 },
                {
                    moments: [Lesson.Crouch, Lesson.Caster, Lesson.Ember],
                    atMs: 4_000,
                },
                { moments: [Lesson.Caster, Lesson.Ember], atMs: 6_000 },
            ],
            shown: Lesson.Ember,
        },
        {
            case: "the caster after the reload's line",
            changes: [
                { moments: [Lesson.Crouch] },
                { moments: [Lesson.Crouch, Lesson.Caster], atMs: 1_000 },
                {
                    moments: [Lesson.Crouch, Lesson.Caster, Lesson.Ember],
                    atMs: 4_000,
                },
                { moments: [Lesson.Caster, Lesson.Ember], atMs: 6_000 },
                { moments: [], atMs: 14_000 },
            ],
            shown: Lesson.Caster,
        },
        {
            case: "a first mark met under the knockout whose seen mark the room's record held by the time the page let go",
            changes: [
                { moments: [Lesson.Mark], isHeld: true },
                {
                    moments: [Lesson.Mark],
                    seen: [Lesson.Mark],
                    isHeld: true,
                    atMs: 1_000,
                },
                { seen: [Lesson.Mark], atMs: 2_000 },
            ],
            shown: null,
        },
        {
            case: "a tell passed under the bell's line past its 18 s, never shown",
            changes: [
                { moments: [Lesson.Crouch] },
                { moments: [Lesson.Crouch, Lesson.Tell], atMs: 1_000 },
                { moments: [Lesson.Crouch], atMs: 2_000 },
                { moments: [], atMs: 60_000 },
            ],
            shown: null,
        },
    ] as {
        case: string;
        changes: Partial<LessonsChange>[];
        shown: Lesson | null;
    }[])("shows $shown at the end for $case", ({ changes, shown }) => {
        let state = start;
        for (const change of changes)
            state = changeLessons(state, changeOn(world, change));
        expect(state.shown?.lesson ?? null).toBe(shown);
    });

    it("tells a lesson again once the room takes its mark off, and not while the mark is on its way", () => {
        const told = changeLessons(
            start,
            changeOn(world, { moments: [Lesson.Crouch] }),
        );
        expect(
            changeLessons(told, changeOn(world, { atMs: 6_000 })).told.has(
                Lesson.Crouch,
            ),
        ).toBe(true);
        const marked = changeLessons(
            told,
            changeOn(world, { seen: [Lesson.Crouch], atMs: 6_000 }),
        );
        const reset = changeLessons(marked, changeOn(world, { atMs: 7_000 }));
        expect(reset.told.size).toBe(0);
    });
});

describe("the rounds line", () => {
    /** The rounds line with `kind`, as the page draws it. */
    const roundsLine = (kind: string) =>
        `Hold ${arms.actions.reload.name} to load your ${kind} rounds.`;

    it("names the round of the gun last in hand while it shows, after the gun goes away and when that gun's round changes", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { view, readLine, settle } = mount(made);
        page.seen = Object.values(Lesson).filter(
            (each) => each !== Lesson.Rounds,
        );
        /** Puts a bag on the page's character holding one of each `kinds`
         *  round for the revolver. */
        const fill = (kinds: RoundKind[]) =>
            setTraitForTest(page.character as Entity, InventoryTrait, {
                stacks: kinds.map((kind) => ({
                    item: readRoundItem(WeaponId.Revolver, kind) as string,
                    count: 1,
                })),
            });
        addTrait(
            requireAuthority(made.world),
            page.character as Entity,
            InventoryTrait,
        );
        fill([RoundKind.HeartCharcoal]);
        act(() => useGunPage.setState({ drawn: WeaponId.Revolver }));
        onTestFinished(() => useGunPage.setState({ drawn: null }));
        settle();
        expect(readLine()).toBe(roundsLine("heart-charcoal"));
        //  Put away, the gun names no round, and the line keeps its own
        //  rather than the charcoal the plain words name.
        act(() => useGunPage.setState({ drawn: null }));
        settle();
        expect(readLine()).toBe(roundsLine("heart-charcoal"));
        //  Drawn again with charcoal in the bag, it names what the reload
        //  key loads first, where a line that kept its first round would
        //  still read heart-charcoal.
        fill([RoundKind.Charcoal, RoundKind.HeartCharcoal]);
        act(() => useGunPage.setState({ drawn: WeaponId.Revolver }));
        settle();
        expect(readLine()).toBe(roundsLine("charcoal"));
        view.unmount();
    });
});

describe("the shoot line while a tool is in hand", () => {
    const aim = { input: arms.actions.aim, mouse: "RMB" };
    const fire = { input: arms.actions.fire, mouse: "LMB" };
    /** A bag whose hotbar shows bag slots 4, 5 and 6, holding `items`. */
    const read = (items: (string | null)[]) =>
        findHotbarGun(
            [null, null, null, null, ...items].map((item) =>
                item === null ? null : { item, count: 1 },
            ),
            [4, 5, 6],
        );

    it.for([
        {
            event: "the revolver in the second cell",
            items: ["axe", WeaponId.Revolver],
            found: { position: 1, gun: WeaponId.Revolver },
            name: "revolver",
        },
        {
            event: "a refit in the first cell",
            items: [WeaponId.DoubleActionRevolver, "axe"],
            found: { position: 0, gun: WeaponId.DoubleActionRevolver },
            name: "double-action revolver",
        },
        {
            event: "a rifle alone",
            items: ["axe", null, WeaponId.SingleShotRifle],
            found: { position: 2, gun: WeaponId.SingleShotRifle },
            name: "rifle",
        },
    ])(
        "names the key of the cell that holds $event",
        ({ items, found, name }) => {
            expect(read(items)).toEqual(found);
            expect(readDrawShootLine(found, false)).toEqual([
                "Press ",
                { input: hotbarSlotActions[found.position] },
                ` for your ${name}. Hold `,
                aim,
                " to aim, ",
                fire,
                " to shoot.",
            ]);
            //  A touch screen's hotbar takes a tap on the gun's own cell.
            expect(readDrawShootLine(found, true)).toEqual([
                `Tap your ${name} on the hotbar. Hold `,
                aim,
                " to aim, ",
                fire,
                " to shoot.",
            ]);
        },
    );

    it("leaves the plain line where the hotbar holds no gun, or no hotbar is laid out", () => {
        expect(read(["axe", null, "pick"])).toBeNull();
        expect(findHotbarGun(undefined, [4])).toBeNull();
        expect(
            findHotbarGun([{ item: WeaponId.Revolver, count: 1 }], undefined),
        ).toBeNull();
        expect(readDrawShootLine(null, false)).toBeUndefined();
    });
});

describe("the shoot line on the page while a tool is in hand", () => {
    it.for([
        {
            pointer: "a mouse",
            isCoarse: false,
            line: "Press inventory.slot2 for your revolver. Hold RMB to aim, LMB to shoot.",
        },
        {
            pointer: "a touch screen",
            isCoarse: true,
            line: "Tap your revolver on the hotbar. Hold arms.aim to aim, arms.fire to shoot.",
        },
    ])(
        "names the second cell's revolver with $pointer",
        ({ isCoarse, line }, { createTestWorld }) => {
            if (isCoarse) {
                vi.stubGlobal("matchMedia", (query: string) => ({
                    matches: query === "(pointer: coarse)",
                    addEventListener: vi.fn(),
                    removeEventListener: vi.fn(),
                }));
                onTestFinished(() => {
                    vi.unstubAllGlobals();
                });
            }
            const made = createTestWorld({ plugins: game.plugins });
            const { siege, view, readLine, settle } = mount(made);
            page.seen = [Lesson.Crouch];
            const slots = readHotbarLayout(made.world)?.slots ?? [];
            const stacks: (ItemStack | null)[] = Array.from(
                { length: Math.max(...slots) + 1 },
                () => null,
            );
            stacks[slots[1] ?? 0] = { item: WeaponId.Revolver, count: 1 };
            addTrait(
                requireAuthority(made.world),
                page.character as Entity,
                InventoryTrait,
                { stacks },
            );
            setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Ready });
            settle();
            expect(readLine()).toBe(line);
            view.unmount();
        },
    );
});

describe("the flame-biter warning callout", () => {
    it("draws every line on no plate, and the flame-biter's as the larger callout", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [] });
        const { siege, view, settle } = mount(made);
        setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Wave });
        spawnRunner(made.world, siege);
        settle();
        const runner = view.getByLabelText("Lesson");
        expect(runner.textContent).toBe(readWords(Lesson.Runner));
        expect(runner.classList.contains("hud-plate")).toBe(false);
        expect(runner.classList.contains("ll-lesson")).toBe(true);
        expect(runner.classList.contains("ll-biter-line")).toBe(false);

        //  Spawning a biter brings its warning ahead of the runner's line,
        //  as the larger callout.
        spawn(requireAuthority(made.world), {
            position: [12, 0, 0],
            traits: [
                ShadeTrait({ kind: ShadeKind.Shade }),
                SiegeShadeTrait({ siege, isFlameBiter: true }),
            ],
        });
        settle();
        const biter = view.getByLabelText("Lesson");
        expect(biter.textContent).toBe(readWords(Lesson.FlameBiter));
        expect(biter.classList.contains("hud-plate")).toBe(false);
        expect(biter.classList.contains("ll-biter-line")).toBe(true);
        view.unmount();
    });
});
