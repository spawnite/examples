// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { frameData, frameSteps, MotionGlobalConfig } from "motion/react";
import { beforeEach, expect, onTestFinished, vi } from "vitest";
import { create } from "zustand";
import {
    holdInput,
    InputType,
    trackMovementKeys,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import {
    readTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addPlayer, readHeldInput } from "@spawnite/engine/testing";
import { dashCut } from "../../src/combat/dashCut";
import { EnemyTrait } from "../../src/combat/enemyGroups";
import { HayknotTrait, hayknotVariants } from "../../src/combat/hayknots";
import { SkillName } from "../../src/combat/skillHits";
import { skillsSwitch, swordplay } from "../../src/combat/swordplay";
import { dashSlotClass, slashSlotClass } from "../../src/combat/views/SkillBar";
import { useBook } from "../../src/farm/bookStore";
import { tripleSlash, TripleSlashTrait } from "../../src/combat/tripleSlash";
import { FarmArea } from "../../src/farm/areas";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { FightLessonCoach } from "../../src/farm/FightLessonCoach";
import { dodgeLesson } from "../../src/farm/dodgeLesson";
import {
    findPlayersCharacter,
    GuideStep,
    GuideTrait,
} from "../../src/farm/guide";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import {
    GuideMoment,
    isMomentDone,
    isMomentWaiting,
    MomentsTrait,
} from "../../src/farm/moments";
import { skillLesson, skillMaps } from "../../src/farm/skillLesson";
import { Farm } from "../../src/scenes/Farm";
import { Glade } from "../../src/scenes/Glade";
import {
    holdSkillsOnFarm,
    it,
    loadFarmWorld,
    openFarm,
    openResumedFarm,
    readRecord,
} from "./farmyard";
import { OnPage } from "./onPage";
import { connectPad, holdPad, padButton, releasePad, takeUpPad } from "./pad";

//  The bench card's sword skills on a map `skillMaps` holds, the farm
//  here, as no map holds them yet: the multi slash and the spin on their
//  keys, the dash still the dodge, and the slash's lesson once the
//  dodge's is done, as the next enemy notices the player.

beforeEach(holdSkillsOnFarm);

//  ponytail: a game's test cannot set the engine's preferred input, as
//  dodgeCoach.test.tsx says, so the hook the coach reads is stood in for.
const pointer = vi.hoisted(() => ({ isCoarse: false }));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { use } = await import("react");
    const { OnPage } = await import("./onPage");
    return {
        ...engine,
        useCoarsePointer: () => pointer.isCoarse,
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

//  The ring as the coach mounts it, named by the class of the slot it
//  rings: jsdom lays nothing out, so the ring's own place says nothing.
vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    HudMarker: ({ target }: { target: { current: Element | null } }) => (
        <i data-ring={target.current?.className ?? ""} />
    ),
}));

/** The input the test puts in the player's hand. */
const usePreferredStore = create<{ inputType: InputType }>(() => ({
    inputType: InputType.KeyboardAndMouse,
}));

/** Puts `inputType` in the player's hand, as a press of it would. */
async function pickUp(inputType: InputType) {
    await act(async () => {
        usePreferredStore.setState({ inputType });
    });
    onTestFinished(() =>
        usePreferredStore.setState({ inputType: InputType.KeyboardAndMouse }),
    );
}

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 60_000;

type Farmyard = Awaited<ReturnType<typeof openFarm>>;

/** Steps `farm` `seconds` of game time and lets the views draw. */
async function wait(farm: Farmyard["farm"], seconds: number) {
    stepSeconds(farm, seconds);
    await act(async () => undefined);
}

//  Motion runs its frames on the page's animation frames and times a
//  card's leave on the real clock, so a case that waited for a frame or
//  a leave would race a deadline on a loaded machine. Motion's manual
//  timing holds its clock, and the case runs the frames itself.
/** Holds motion's clock from now to the case's end: its animations move
 *  only in the frames `runMotionFrames` runs. */
function holdMotionClock() {
    MotionGlobalConfig.useManualTiming = true;
    onTestFinished(() => {
        MotionGlobalConfig.useManualTiming = false;
    });
}

/** Milliseconds each of `runMotionFrames`'s frames moves motion's clock. */
const motionFrameMilliseconds = 50;

/** Runs `seconds` of motion's frames on its held clock, each step of a
 *  frame in motion's order, and lets the views draw after each. */
async function runMotionFrames(seconds: number) {
    for (let elapsed = 0; elapsed < seconds * 1000;) {
        elapsed += motionFrameMilliseconds;
        act(() => {
            frameData.delta = motionFrameMilliseconds;
            frameData.timestamp += motionFrameMilliseconds;
            frameData.isProcessing = true;
            for (const step of Object.values(frameSteps))
                step.process(frameData);
            frameData.isProcessing = false;
        });
        await act(async () => undefined);
    }
}

/** A new farm with the sword made, the dodge's lesson done unless
 *  `isDodgeDue`, and the slash's lesson drawn over it. */
async function openLane(
    scene: Parameters<typeof openFarm>[0],
    isDodgeDue = false,
) {
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, SwordCraftedTrait, { crafts: 1 });
    const yard = await openFarm(scene, Farm, {
        world,
        heldFrom: FarmArea.Lane,
        afterPlayerJoin: (player) =>
            session.attachPlayer(player, requireAuthority(world)),
    });
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, MomentsTrait, {
        due: [],
        done: isDodgeDue ? [] : [GuideMoment.Dodge],
    });
    draw(yard.farm.world);
    return { ...yard, session };
}

/** Draws the lesson over `world`. */
function draw(world: World) {
    const view = render(
        <OnPage value>
            <WorldProvider world={world}>
                <FightLessonCoach />
            </WorldProvider>
        </OnPage>,
    );
    onTestFinished(view.unmount);
}

/** The lane's first enemy. */
function findLaneEnemy(world: World) {
    for (const enemy of world.query(EnemyTrait))
        if (readTrait(enemy, EnemyTrait)?.group === FarmArea.Lane) return enemy;
    return expect.unreachable("no enemy in the lane");
}

/** Stands `character` `metres` south of `anchor`, at rest. */
function standSouthOf(
    { farm, character }: Pick<Farmyard, "farm" | "character">,
    anchor: Entity,
    metres: number,
) {
    const at =
        anchor.get(TransformTrait)?.position ?? expect.unreachable("no place");
    teleport(requireAuthority(farm.world), character, {
        position: { x: at.x, y: at.y + 0.2, z: at.z + metres },
        keepVelocity: false,
    });
}

/** One press of the multi slash, then the slash's run. */
async function slash({ farm }: Pick<Farmyard, "farm">) {
    holdInput(farm, tripleSlash.inputs.slash, true);
    stepSeconds(farm, 1 / 60);
    holdInput(farm, tripleSlash.inputs.slash, false);
    await wait(farm, 2);
}

/** One press of the dash, then the dash's run. */
async function dash({ farm }: Pick<Farmyard, "farm">) {
    holdInput(farm, dashCut.inputs.dash, true);
    stepSeconds(farm, 1 / 60);
    holdInput(farm, dashCut.inputs.dash, false);
    await wait(farm, 0.5);
}

/** The enemy, a training dummy aside, standing farthest from `from`. */
function findFarthestEnemy(world: World, from: Entity) {
    const at =
        from.get(TransformTrait)?.position ?? expect.unreachable("no place");
    let farthest: { enemy: Entity; distance: number } | undefined;
    for (const enemy of world.query(EnemyTrait, HayknotTrait)) {
        const knot = readTrait(enemy, HayknotTrait);
        const place = enemy.get(TransformTrait)?.position;
        if (!knot || !place || hayknotVariants[knot.variant].isDummy) continue;
        const distance = Math.hypot(place.x - at.x, place.z - at.z);
        if (!farthest || distance > farthest.distance)
            farthest = { enemy, distance };
    }
    return farthest ?? expect.unreachable("no other enemy");
}

const readSlashes = (character: Entity) =>
    readTrait(character, TripleSlashTrait)?.count ?? 0;

/** The farm's own key cap on the lesson, which the engine's pad prompt,
 *  marked with its key code, is not. */
const farmCap = "[data-lesson] kbd:not([data-key-code])";

/** The bar's dash and slash slots, stood on the page for the ring to
 *  find, as the scene's bar stands them. */
function standSlots() {
    const slots = [dashSlotClass, slashSlotClass].map((slotClass) => {
        const slot = document.createElement("div");
        slot.className = slotClass;
        document.body.append(slot);
        return slot;
    });
    onTestFinished(() => {
        for (const slot of slots) slot.remove();
    });
}

/** The slots the lesson's rings name. */
const readRings = () =>
    [...document.querySelectorAll<HTMLElement>("[data-ring]")].map(
        (ring) => ring.dataset.ring,
    );

const isLineShown = () => screen.queryByText(skillLesson.line) !== null;

/** Whether the line's block wraps in balance, so a phone's narrow card
 *  leaves no word alone on its second row. */
const isLineBalanced = () =>
    screen.getByText(skillLesson.line).closest(".text-balance") !== null;

/** The skills the switch lets each map press. */
function readSkillsByMap() {
    const { world } = loadFarmWorld(null);
    onTestFinished(() => world.destroy());
    const authority = requireAuthority(world);
    const skills = [SkillName.TripleSlash, SkillName.Spin, SkillName.DashCut];
    const isOnByMap = Object.values(FarmMap).map((map) => {
        setTrait(authority, world, FarmMapTrait, { map });
        return [map, skills.filter((skill) => skillsSwitch.isOn(world, skill))];
    });
    return Object.fromEntries(isOnByMap);
}

it("keeps every skill off on every map while no map holds them", () => {
    skillMaps.clear();

    expect(readSkillsByMap()).toEqual({
        [FarmMap.Farm]: [],
        [FarmMap.Village]: [],
        [FarmMap.Harbour]: [],
        [FarmMap.Mine]: [],
        [FarmMap.MineInside]: [],
        [FarmMap.Glade]: [],
    });
});

it(
    "slashes nothing on its press on the farm, and brings no lesson, while no map holds the skills",
    { timeout },
    async ({ scene }) => {
        skillMaps.clear();
        const yard = await openLane(scene);
        standSouthOf(yard, findLaneEnemy(yard.farm.world), 4);
        await slash(yard);

        expect(readSlashes(yard.character)).toBe(0);
        expect(isLineShown()).toBe(false);
        expect(isMomentWaiting(yard.farm.world, GuideMoment.Skills)).toBe(
            false,
        );
    },
);

it("switches the slash and the spin on, on the maps the list holds alone, and keeps the dash a dodge", () => {
    expect(readSkillsByMap()).toEqual({
        [FarmMap.Farm]: [SkillName.TripleSlash, SkillName.Spin],
        [FarmMap.Village]: [],
        [FarmMap.Harbour]: [],
        [FarmMap.Mine]: [],
        [FarmMap.MineInside]: [],
        [FarmMap.Glade]: [],
    });
});

it(
    "slashes on its press on the farm, and not on the glade",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        await slash(yard);
        const farmSlashes = readSlashes(yard.character);
        await yard.farm.unmount();

        const { world, session } = loadFarmWorld(null);
        const authority = requireAuthority(world);
        setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
        setTrait(authority, world, GuideTrait, { step: GuideStep.TrainPost });
        setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
        session.attachPlayer(addPlayer(world, { name: "Ada" }), authority);
        const farm = await scene(Glade, world, { name: FarmMap.Glade });
        stepSeconds(farm, 0.5);
        const character =
            findPlayersCharacter(farm.world) ??
            expect.unreachable("no character on the glade");
        await slash({ farm });

        expect(farmSlashes).toBe(1);
        expect(readSlashes(character)).toBe(0);
    },
);

it(
    "shows the lesson as an enemy notices the player once the dodge's is done, ends it at the first slash, and shows it no more, a reload included",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        const enemy = findLaneEnemy(yard.farm.world);
        standSouthOf(yard, enemy, 40);
        await wait(yard.farm, 0.3);
        const isEarly = isLineShown();

        standSouthOf(yard, enemy, 4);
        await wait(yard.farm, 0.3);
        const isShownNear = isLineShown();
        const isBalanced = isLineBalanced();

        standSouthOf(yard, enemy, 40);
        holdMotionClock();
        await slash(yard);
        const isDoneAtSlash = isMomentDone(yard.farm.world, GuideMoment.Skills);
        await runMotionFrames(1);
        const isShownAfterLeave = isLineShown();
        standSouthOf(yard, enemy, 4);
        await wait(yard.farm, 0.5);
        const isShownAgain = isLineShown();
        const record = readRecord(yard.session);
        await yard.farm.unmount();

        expect(isEarly).toBe(false);
        expect(isShownNear).toBe(true);
        expect(isBalanced).toBe(true);
        expect(isDoneAtSlash).toBe(true);
        expect(isShownAfterLeave).toBe(false);
        expect(isShownAgain).toBe(false);
        const back = await openResumedFarm(scene, record);
        expect(isMomentDone(back.farm.world, GuideMoment.Skills)).toBe(true);
    },
);

it(
    "waits for the dodge's lesson to be done",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene, true);
        standSouthOf(yard, findLaneEnemy(yard.farm.world), 4);
        await wait(yard.farm, 0.5);

        expect(isMomentWaiting(yard.farm.world, GuideMoment.Dodge)).toBe(true);
        expect(isMomentWaiting(yard.farm.world, GuideMoment.Skills)).toBe(
            false,
        );
        expect(isLineShown()).toBe(false);
    },
);

it(
    "names F on a keyboard, the right bumper with a pad in hand, and the tap on a phone",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        standSouthOf(yard, findLaneEnemy(yard.farm.world), 4);
        await wait(yard.farm, 0.3);
        const keyCall = document.querySelector(farmCap)?.textContent;

        onTestFinished(trackMovementKeys(window, yard.farm.world));
        await takeUpPad();
        await pickUp(InputType.Gamepad);
        const padCaps = [
            ...document.querySelectorAll(
                `[data-lesson="${GuideMoment.Skills}"] kbd`,
            ),
        ].map((cap) => cap.textContent);
        const padGlyphs = [
            ...document.querySelectorAll(
                `[data-lesson="${GuideMoment.Skills}"] [data-gamepad-glyph]`,
            ),
        ].map((glyph) => glyph.getAttribute("aria-label"));

        pointer.isCoarse = true;
        onTestFinished(() => {
            pointer.isCoarse = false;
        });
        await pickUp(InputType.Touch);
        const touchCall = screen.queryByText(skillLesson.calls.touch);

        expect(keyCall).toBe("F");
        expect(padCaps).not.toContain("F");
        expect(padGlyphs).toEqual(["Right bumper"]);
        expect(touchCall).not.toBeNull();
    },
);

it(
    "takes the slash from the pad's right bumper, as the page's pad reader reads it, and the spin not",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        const { world } = yard.farm;
        const stopKeys = trackMovementKeys(window, world, () => undefined);
        onTestFinished(() => {
            stopKeys();
            //  Lets go of every press the page holds, for the next test.
            window.dispatchEvent(new Event("blur"));
        });
        await wait(yard.farm, 0.1);
        const readHeld = () => ({
            slash: !!readHeldInput(world, tripleSlash.inputs.slash),
            spin: !!readHeldInput(world, swordplay.inputs.spin),
        });

        const pad = await connectPad();
        await holdPad(pad, padButton.RightBumper);
        const onBumper = readHeld();
        await releasePad(pad, padButton.RightBumper);

        expect(onBumper).toEqual({ slash: true, spin: false });
    },
);

it(
    "shows the slash's lesson at the first fight after a dash made before any",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene, true);
        const enemy = findLaneEnemy(yard.farm.world);
        standSouthOf(yard, enemy, 40);
        await dash(yard);
        const isDodgeDone = isMomentDone(yard.farm.world, GuideMoment.Dodge);

        standSouthOf(yard, enemy, 4);
        await wait(yard.farm, 0.3);

        expect(isDodgeDone).toBe(true);
        expect(isMomentWaiting(yard.farm.world, GuideMoment.Skills)).toBe(true);
        expect(isLineShown()).toBe(true);
    },
);

it(
    "waits, once the dodge's lesson ends, for an enemy that notices the player afresh, never the one still on the player",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene, true);
        const { world } = yard.farm;
        const enemy = findLaneEnemy(world);
        standSouthOf(yard, enemy, 4);
        await wait(yard.farm, 0.3);
        const isDodgeDue = isMomentWaiting(world, GuideMoment.Dodge);
        //  The dash, the player kept in the enemy's reach throughout.
        holdInput(yard.farm, dashCut.inputs.dash, true);
        stepSeconds(yard.farm, 1 / 60);
        holdInput(yard.farm, dashCut.inputs.dash, false);
        const noticedSteps: boolean[] = [];
        for (let tick = 0; tick < 10; tick += 1) {
            standSouthOf(yard, enemy, 4);
            await wait(yard.farm, 0.05);
            noticedSteps.push(!!readTrait(enemy, HayknotTrait)?.isNoticing);
        }
        const isDueUnderSameEnemy = isMomentWaiting(world, GuideMoment.Skills);

        standSouthOf(yard, enemy, 40);
        await wait(yard.farm, 0.5);
        standSouthOf(yard, enemy, 4);
        await wait(yard.farm, 0.3);

        expect(isDodgeDue).toBe(true);
        expect(isMomentDone(world, GuideMoment.Dodge)).toBe(true);
        expect(noticedSteps.every(Boolean)).toBe(true);
        expect(isDueUnderSameEnemy).toBe(false);
        expect(isMomentWaiting(world, GuideMoment.Skills)).toBe(true);
    },
);

it(
    "takes a second enemy that notices the player as the dodge's lesson ends as a fresh notice",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene, true);
        const { world } = yard.farm;
        const first = findLaneEnemy(world);
        const second = findFarthestEnemy(world, first);
        standSouthOf(yard, first, 4);
        await wait(yard.farm, 0.3);
        await dash(yard);

        standSouthOf(yard, second.enemy, 4);
        await wait(yard.farm, 0.3);

        //  Well past any enemy's notice reach, so the first lets go.
        expect(second.distance).toBeGreaterThan(20);
        expect(isMomentDone(world, GuideMoment.Dodge)).toBe(true);
        expect(isMomentWaiting(world, GuideMoment.Skills)).toBe(true);
    },
);

it(
    "shows one lesson's card and ring at a time: the slash's wait for the dodge's to leave",
    { timeout },
    async ({ scene }) => {
        standSlots();
        const yard = await openLane(scene, true);
        const { world } = yard.farm;
        standSouthOf(yard, findLaneEnemy(world), 4);
        await wait(yard.farm, 0.3);
        const isDodgeShown = screen.queryByText(dodgeLesson.line) !== null;
        const ringsBefore = readRings();
        holdMotionClock();

        //  A synchronous act, with a step whose end tells the views at
        //  once, so the handoff is read before motion's next frame, which
        //  ends the dodge's leave. An async act's turns could reach it.
        act(() => {
            setTrait(requireAuthority(world), world, MomentsTrait, {
                due: [GuideMoment.Skills],
                done: [GuideMoment.Dodge],
            });
            stepSeconds(yard.farm, 0.05);
        });
        const cardsAtHandoff =
            document.querySelectorAll("[data-lesson]").length;
        const isSlashShownAtHandoff = isLineShown();
        const ringsAtHandoff = readRings();

        await runMotionFrames(1);

        expect(isDodgeShown).toBe(true);
        expect(ringsBefore).toEqual([dashSlotClass]);
        expect(ringsAtHandoff).toEqual([]);
        expect(readRings()).toEqual([slashSlotClass]);
        expect(cardsAtHandoff).toBe(1);
        expect(isSlashShownAtHandoff).toBe(false);
        expect(isLineShown()).toBe(true);
        expect(screen.queryByText(dodgeLesson.line)).toBeNull();
    },
);

it(
    "takes the ring away with the card as a panel opens",
    { timeout },
    async ({ scene }) => {
        standSlots();
        const yard = await openLane(scene);
        standSouthOf(yard, findLaneEnemy(yard.farm.world), 4);
        await wait(yard.farm, 0.3);
        const ringsBefore = readRings();

        act(() => useBook.setState({ isOpen: true }));
        onTestFinished(() => useBook.setState({ isOpen: false }));
        const ringsOpen = readRings();

        expect(ringsBefore).toEqual([slashSlotClass]);
        expect(ringsOpen).toEqual([]);
    },
);

/** The slash's lesson on an upright phone, 390 px across, with a finger
 *  in hand and the root font at `fontSize`: its line and its call. */
async function readPhoneCard(
    scene: Parameters<typeof openFarm>[0],
    fontSize: string,
) {
    //  jsdom answers no query, so the farm's width queries are answered
    //  here.
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: /max-width:\s*639px/.test(query),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
    pointer.isCoarse = true;
    document.documentElement.style.fontSize = fontSize;
    onTestFinished(() => {
        vi.unstubAllGlobals();
        pointer.isCoarse = false;
        document.documentElement.style.fontSize = "";
    });
    await pickUp(InputType.Touch);
    const yard = await openLane(scene);
    standSouthOf(yard, findLaneEnemy(yard.farm.world), 4);
    await wait(yard.farm, 0.3);
    return {
        line: screen.queryByText(skillLesson.line),
        call: screen.queryByText(skillLesson.calls.touch),
    };
}

it(
    "keeps the tap's call under the line on an upright phone at the default text size",
    { timeout },
    async ({ scene }) => {
        const card = await readPhoneCard(scene, "16px");

        expect(card.line).not.toBeNull();
        expect(card.call).not.toBeNull();
    },
);

it(
    "drops the call where the card takes the whole row on an upright phone at large text, as the ring marks the slot",
    { timeout },
    async ({ scene }) => {
        const card = await readPhoneCard(scene, "32px");

        expect(card.line).not.toBeNull();
        expect(card.call).toBeNull();
    },
);
