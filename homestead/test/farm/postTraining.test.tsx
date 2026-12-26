import { act } from "react";
import { create } from "@react-three/test-renderer";
import { render, screen } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import {
    InputType,
    readTrait,
    WorldProvider,
    type InputPromptProps,
    type PanelProps,
} from "@spawnite/engine";
import {
    findCharacter,
    holdInput,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
} from "@spawnite/engine/core";
import { addPlayer, drainEvents, type Scene } from "@spawnite/engine/testing";
import type { Position } from "@spawnite/engine";
import { create as createStore } from "zustand";
import { holdKey, releaseKey } from "@spawnite/engine/testing/page";
import {
    ComboTrait,
    readComboLevel,
    readDamageBonus,
} from "../../src/combat/combo";
import { DashTrait, dashCut } from "../../src/combat/dashCut";
import { skillWheel } from "../../src/combat/skillWheel";
import { TripleSlashTrait, tripleSlash } from "../../src/combat/tripleSlash";
import {
    SwingName,
    swings,
    swordplay,
    SwordTrait,
    skillsSwitch,
} from "../../src/combat/swordplay";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { AxePulledTrait, FelledOaksTrait } from "../../src/farm/gladeGoals";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { farmCombat } from "../../src/farm/combat";
import { GuideStep, readGuideStep } from "../../src/farm/guide";
import {
    isPostTrained,
    postChain,
    postRestSeconds,
    postSkills,
    PostTrainingTrait,
    readChainCuts,
    readPostTraining,
} from "../../src/farm/postTraining";
import {
    PostPrompt,
    LessonReward,
    postRewardColour,
} from "../../src/farm/PostGoal";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld, openResumedFarm, readRecord } from "./farmyard";
import { OnPage } from "./onPage";
import { untilCommitted } from "../runInAct";

//  The post's call stands in the world; on the test's own page it draws
//  in place, and the scene's own copy stays in its canvas.
//  Each particle burst a view spawns, by its options, so a test reads the
//  post's reward without a GPU.
const spawned = vi.hoisted(() => vi.fn<(options: unknown) => void>());

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { use } = await import("react");
    const { OnPage } = await import("./onPage");
    return {
        ...engine,
        usePreferredInput: () => usePreferredStore((state) => state.inputType),
        InputPrompt: ({ input }: InputPromptProps) => <kbd>[{input.name}]</kbd>,
        useParticles: () => ({
            spawn: (_effect: unknown, options: unknown) => spawned(options),
            follow: () => ({ stop: () => undefined }),
        }),
        Panel: (props: PanelProps) =>
            use(OnPage) ? (
                <section>{props.children}</section>
            ) : (
                <engine.Panel {...props} />
            ),
    };
});

//  ponytail: a game's test cannot set the engine's preferred input, so
//  the hook the call reads is stood in for, as the move coach's test
//  does, and the engine's prompt names the input whose glyph it draws.
/** The input the test puts in the player's hand. */
const usePreferredStore = createStore<{ inputType: InputType }>(() => ({
    inputType: InputType.KeyboardAndMouse,
}));

/** Puts `inputType` in the player's hand, as a press of it would. */
async function pickUp(inputType: InputType) {
    await act(async () => {
        usePreferredStore.setState({ inputType });
    });
}

const [postX, postY, postZ] = gladePlaces.trainingPost;
/** A stand south of the post, within the opening cut's reach. */
const southOfPost: Position = [postX, postY, postZ + 1.4];
/** A stand close in west of the post. */
const westOfPost: Position = [postX - 0.9, postY, postZ];
/** The aim north, up the screen, and east, each toward the post. */
const aimNorth = { x: 0, y: 1 };
const aimEast = { x: 1, y: 0 };

/** A new glade with the axe pulled, its oaks felled and the sword made,
 *  the character standing south of the post. */
async function openGladeAtPost(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    setTrait(authority, world, AxePulledTrait, { isPulled: true });
    setTrait(authority, world, FelledOaksTrait, { count: 3 });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    stepSeconds(farm, 1);
    const character =
        findCharacter(world, player) ?? expect.unreachable("no character");
    const yard = { farm, character, session };
    await standAt(yard, southOfPost);
    return yard;
}

type Yard = Awaited<ReturnType<typeof openGladeAtPost>>;

/** Puts the character at `position` and lets it settle. */
async function standAt({ farm, character }: Yard, [x, y, z]: Position) {
    teleport(requireAuthority(farm.world), character, {
        position: { x, y, z },
        keepVelocity: false,
    });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
}

/** One press of the left button aimed at the post, north unless `aim`
 *  says, as the combat's fight tests click, then the seconds to the next. */
function swing({ farm }: Yard, seconds: number, aim = aimNorth) {
    //  The aim's y runs up the screen, against z.
    holdInput(farm, swordplay.inputs.aim, aim);
    holdInput(farm, swordplay.inputs.attack, true);
    stepSeconds(farm, 0.05);
    holdInput(farm, swordplay.inputs.attack, false);
    stepSeconds(farm, seconds);
}

/** Seconds between presses: inside the chain's window, and past it. */
const fastGap = 0.2;
const slowGap = 0.9;

it("walks the string's place from the cut that lands, and starts it over on any other cut", () => {
    expect(postChain).toEqual([
        SwingName.Diagonal,
        SwingName.RisingDiagonal,
        SwingName.Sweep,
    ]);
    expect(readChainCuts(0, SwingName.Diagonal)).toBe(1);
    expect(readChainCuts(1, SwingName.RisingDiagonal)).toBe(2);
    expect(readChainCuts(2, SwingName.Sweep)).toBe(3);
    //  A slow press opens the string again.
    expect(readChainCuts(2, SwingName.Diagonal)).toBe(1);
    expect(readChainCuts(0, SwingName.RunningCut)).toBe(1);
    expect(readChainCuts(2, SwingName.Spin)).toBe(2);
    expect(readChainCuts(2, undefined)).toBe(2);
});

it("binds the dash to Shift and the other skills off it, and refuses each press on the glade without a word", async ({
    scene,
}) => {
    const listed = farmCombat();
    for (const [plugin, input] of [
        ["triple-slash", "slash"],
        ["dash-cut", "dash"],
        ["swordplay", "spin"],
        ["skill-wheel", "open"],
    ] as const) {
        const inputs = listed.find((each) => each.name === plugin)?.inputs;
        const handle = new Map(Object.entries(inputs ?? {})).get(input);
        expect(handle, `${plugin}.${input}`).toHaveProperty("gamepad");
        const shift = expect.arrayContaining(["ShiftLeft", "ShiftRight"]);
        if (plugin === "dash-cut") expect(handle).toHaveProperty("keys", shift);
        else
            expect(handle, `${plugin}.${input}`).not.toHaveProperty(
                "keys",
                expect.arrayContaining(["ShiftLeft"]),
            );
    }

    const { farm, character } = await openGladeAtPost(scene);
    const before = {
        slash: readTrait(character, TripleSlashTrait),
        dash: readTrait(character, DashTrait),
    };
    for (const handle of [
        tripleSlash.inputs.slash,
        dashCut.inputs.dash,
        swordplay.inputs.spin,
        skillWheel.inputs.open,
    ]) {
        holdInput(farm, handle, true);
        stepSeconds(farm, 0.05);
        holdInput(farm, handle, false);
        stepSeconds(farm, 0.5);
    }
    await act(async () => undefined);
    expect(readTrait(character, SwordTrait)?.swing).toBeFalsy();
    expect(readTrait(character, TripleSlashTrait)).toEqual(before.slash);
    expect(readTrait(character, DashTrait)).toEqual(before.dash);
    //  No bar, no wheel, no prompt and no refusal notice drawn.
    expect(document.querySelector(".skill-bar")).toBeNull();
    expect(document.querySelector(".wheel-slot")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
}, 60_000);

it("dashes on Shift where the skills are on, and not on the glade", async ({
    scene,
}) => {
    const { farm, character } = await openGladeAtPost(scene);
    const before = readTrait(character, DashTrait);
    holdKey(farm, "ShiftLeft");
    releaseKey(farm, "ShiftLeft");
    stepSeconds(farm, 0.5);
    const onGlade = readTrait(character, DashTrait);
    const glades = skillsSwitch.isOn;
    skillsSwitch.isOn = () => true;
    onTestFinished(() => {
        skillsSwitch.isOn = glades;
    });
    holdKey(farm, "ShiftLeft");
    releaseKey(farm, "ShiftLeft");
    stepSeconds(farm, 0.1);

    expect(onGlade).toEqual(before);
    expect(readTrait(character, DashTrait)?.act).not.toBe(before?.act);
}, 60_000);

it("counts a cut on the post from any side and distance in reach, with no spot to stand on", async ({
    scene,
}) => {
    const yard = await openGladeAtPost(scene);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.TrainPost);
    expect(postSkills).toEqual([]);

    swing(yard, slowGap);

    expect(readPostTraining(yard.farm.world).chainCuts).toBe(1);
    expect(readPostTraining(yard.farm.world).isComboLanded).toBe(false);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.TrainPost);

    await standAt(yard, westOfPost);
    for (let press = 0; press < postChain.length; press += 1)
        swing(yard, fastGap, aimEast);

    expect(readPostTraining(yard.farm.world).isComboLanded).toBe(true);
}, 60_000);

it("counts no string from presses slower than the chain's window", async ({
    scene,
}) => {
    const yard = await openGladeAtPost(scene);

    for (let press = 0; press < postChain.length * 2; press += 1)
        swing(yard, slowGap);

    expect(readPostTraining(yard.farm.world).chainCuts).toBe(1);
    expect(readPostTraining(yard.farm.world).isComboLanded).toBe(false);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.TrainPost);
}, 60_000);

it("chains all six cuts on the post with the count held at white", async ({
    scene,
}) => {
    const yard = await openGladeAtPost(scene);
    const moves: (SwingName | undefined)[] = [];
    const stacks: number[] = [];
    const readStacks = () => readTrait(yard.character, ComboTrait)?.stacks ?? 0;
    //  The chop outlasts a press's gap, so a cut still playing counts once.
    for (let press = 0; press < 8; press += 1) {
        swing(yard, fastGap);
        const sword = readTrait(yard.character, SwordTrait);
        const move = swings[(sword?.swing || sword?.lastSwing || 0) - 1]?.name;
        if (move !== moves.at(-1)) moves.push(move);
        stacks.push(readStacks());
    }
    expect(moves).toEqual([
        SwingName.Diagonal,
        SwingName.RisingDiagonal,
        SwingName.Sweep,
        SwingName.Thrust,
        SwingName.Chop,
        SwingName.CrossCut,
        SwingName.Diagonal,
    ]);
    expect(Math.max(...stacks)).toBe(4);
    expect(readStacks()).toBe(4);
    expect(readComboLevel(readStacks())).toBe(0);
    expect(readDamageBonus(readStacks())).toBeCloseTo(0.08);
}, 60_000);

it("lands the three-cut string pressed fast and moves the guide on to the dummy", async ({
    scene,
}) => {
    const yard = await openGladeAtPost(scene);
    const { farm } = yard;
    const reached: number[] = [];
    for (let press = 0; press < postChain.length; press += 1) {
        swing(yard, fastGap);
        reached.push(readPostTraining(farm.world).chainCuts);
    }
    stepSeconds(farm, pastRest);

    expect(reached).toEqual([1, 2, 3]);
    expect(readPostTraining(farm.world).isComboLanded).toBe(true);
    expect(readGuideStep(farm.world)).toBe(GuideStep.DodgeDummy);
}, 60_000);

/** Seconds past the string's rest, its last cut landing as the last
 *  press's gap ends. */
const pastRest = postRestSeconds + 0.1;

/** Lands the post's string with three fast presses. */
function landString(yard: Yard) {
    for (let press = 0; press < postChain.length; press += 1)
        swing(yard, fastGap);
}

/** Mounts the post's reward on `yard`'s world, as the page's views do:
 *  the scene fixture runs headless, where `<Views>` draws nothing. The
 *  first drain has the world keep its events for the views from then on,
 *  as a page's first frame does. */
async function hearRewards({ farm }: Yard) {
    const view = await create(
        <WorldProvider world={farm.world}>
            <LessonReward />
        </WorldProvider>,
    );
    onTestFinished(() => view.unmount());
    await act(async () => {
        drainEvents(farm.world);
    });
}

/** The reward's straw bursts spawned since the test began, once the
 *  views have heard the steps' events, as a page's frame hands them on. */
const readRewards = async ({ farm }: Yard) => {
    await untilCommitted(farm);
    await act(async () => {
        drainEvents(farm.world);
    });
    return spawned.mock.calls.filter(
        ([options]) =>
            (options as { color?: string } | undefined)?.color ===
            postRewardColour,
    ).length;
};

it("rewards the string once, at its third cut on the post", async ({
    scene,
}) => {
    const yard = await openGladeAtPost(scene);
    await hearRewards(yard);
    spawned.mockClear();

    swing(yard, fastGap);
    swing(yard, fastGap);
    expect(await readRewards(yard)).toBe(0);

    swing(yard, fastGap);
    stepSeconds(yard.farm, 0.1);
    expect(await readRewards(yard)).toBe(1);

    landString(yard);
    swing(yard, slowGap);
    expect(await readRewards(yard)).toBe(1);
}, 60_000);

it("holds the post's step through the string's rest, with no call, then leads on", async ({
    scene,
}) => {
    const yard = await openGladeAtPost(scene);
    const { farm } = yard;
    renderPrompt(yard);
    landString(yard);
    await act(async () => undefined);

    expect(readPostTraining(farm.world).isComboLanded).toBe(true);
    expect(isPostTrained(farm.world)).toBe(false);
    expect(readGuideStep(farm.world)).toBe(GuideStep.TrainPost);
    expect(screen.queryByText("Click fast")).toBeNull();

    stepSeconds(farm, pastRest);

    expect(isPostTrained(farm.world)).toBe(true);
    expect(readGuideStep(farm.world)).toBe(GuideStep.DodgeDummy);
}, 60_000);

it("resumes the string's step after a reload mid-lesson", async ({ scene }) => {
    const yard = await openGladeAtPost(scene);
    setTrait(
        requireAuthority(yard.farm.world),
        yard.farm.world,
        PostTrainingTrait,
        { chainCuts: 1 },
    );
    stepSeconds(yard.farm, 0.5);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const back = await openResumedFarm(scene, record);

    expect(readPostTraining(back.farm.world).chainCuts).toBe(1);
    expect(readGuideStep(back.farm.world)).toBe(GuideStep.TrainPost);
}, 60_000);

/** The post's call drawn on the test's page over `yard`'s world. */
function renderPrompt(yard: Yard) {
    const view = render(
        <OnPage value>
            <WorldProvider world={yard.farm.world}>
                <PostPrompt position={gladePlaces.trainingPost} />
            </WorldProvider>
        </OnPage>,
    );
    onTestFinished(view.unmount);
}

/** The call's words as drawn, its prompt's face among them. */
const readCall = () =>
    screen.getByText(/strike|fast/).parentElement?.textContent;

/** The page's main pointer, a finger's where `isCoarse`, which jsdom has
 *  no media query for. */
function pointAs(isCoarse: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: isCoarse && query === "(pointer: coarse)",
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
}

it("calls a strike, then fast strikes once a cut lands", async ({ scene }) => {
    const yard = await openGladeAtPost(scene);
    renderPrompt(yard);
    expect(screen.getByText("Click to strike")).toBeDefined();

    swing(yard, slowGap);
    await act(async () => undefined);

    expect(screen.queryByText("Click to strike")).toBeNull();
    expect(screen.getByText("Click fast")).toBeDefined();
}, 60_000);

it("calls a tap to strike under a finger", async ({ scene }) => {
    pointAs(true);
    onTestFinished(() => pickUp(InputType.KeyboardAndMouse));
    await pickUp(InputType.Touch);
    const yard = await openGladeAtPost(scene);

    renderPrompt(yard);

    expect(screen.getByText("Tap to strike")).toBeDefined();
    expect(screen.queryByText("Click to strike")).toBeNull();
    //  A tap on the dummy itself swings nothing: the call shows the button.
    expect(screen.getByRole("img", { name: "Attack" })).toBeDefined();
}, 60_000);

it("shows no Attack button's picture to a mouse", async ({ scene }) => {
    const yard = await openGladeAtPost(scene);

    renderPrompt(yard);

    expect(screen.queryByRole("img", { name: "Attack" })).toBeNull();
}, 60_000);

it.for([
    {
        hand: "a mouse",
        isCoarse: false,
        other: InputType.KeyboardAndMouse,
        strike: "Click to strike",
        fast: "Click fast",
    },
    {
        hand: "a mouse on a tablet",
        isCoarse: true,
        other: InputType.KeyboardAndMouse,
        strike: "Click to strike",
        fast: "Click fast",
    },
    {
        hand: "a finger",
        isCoarse: true,
        other: InputType.Touch,
        strike: "Tap to strike",
        fast: "Tap fast",
    },
])(
    "names the pad's attack button while a pad is in hand, and $hand's words again after it",
    { timeout: 60_000 },
    async ({ isCoarse, other, strike, fast }, { scene }) => {
        pointAs(isCoarse);
        onTestFinished(() => pickUp(InputType.KeyboardAndMouse));
        const yard = await openGladeAtPost(scene);
        await pickUp(other);
        renderPrompt(yard);
        const before = readCall();
        await pickUp(InputType.Gamepad);
        const onPad = readCall();

        swing(yard, slowGap);
        await act(async () => undefined);
        const fastOnPad = readCall();
        await pickUp(other);

        expect([before, onPad, fastOnPad, readCall()]).toEqual([
            strike,
            `[${swordplay.inputs.attack.name}]to strike`,
            `[${swordplay.inputs.attack.name}]fast`,
            fast,
        ]);
    },
);
