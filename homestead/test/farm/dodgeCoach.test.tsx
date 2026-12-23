// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { create } from "zustand";
import {
    holdInput,
    InputType,
    Slot,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import {
    HealthTrait,
    readTrait,
    requireAuthority,
    sendCommand,
    setTrait,
    stepSeconds,
    teleport,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { addPlayer } from "@spawnite/engine/testing";
import { dashCut, dashTuning, DashTrait } from "../../src/combat/dashCut";
import { EnemyTrait } from "../../src/combat/enemyGroups";
import { readMarks } from "../../src/combat/worldDamage";
import { FarmArea } from "../../src/farm/areas";
import { topLeftOrder } from "../../src/farm/prompt";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { FightLessonCoach } from "../../src/farm/FightLessonCoach";
import { dodgeLesson, isDodgeOn } from "../../src/farm/dodgeLesson";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import {
    findPlayersCharacter,
    GuideStep,
    GuideTrait,
} from "../../src/farm/guide";
import { FarmMap, FarmMapTrait, requireRoad } from "../../src/farm/maps";
import {
    GuideMoment,
    guideMoments,
    isMomentDone,
    isMomentWaiting,
    MomentsTrait,
} from "../../src/farm/moments";
import { Farm } from "../../src/scenes/Farm";
import { Glade } from "../../src/scenes/Glade";
import { Village } from "../../src/scenes/Village";
import {
    it,
    loadFarmWorld,
    openFarm,
    openResumedFarm,
    readRecord,
} from "./farmyard";
import { OnPage } from "./onPage";

//  The dash's lesson on the farm: up as the first enemy notices the
//  player, for the device in hand, and gone at the first dash, for good.

//  ponytail: a game's test cannot set the engine's preferred input, as
//  moveCoach.test.tsx says, so the hook the coach reads is stood in for
//  here, with the coarse pointer jsdom has no query for.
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
                <section data-slot={props.slot} data-order={props.order}>
                    {props.children}
                </section>
            ) : (
                <engine.Panel {...props} />
            ),
    };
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

/** A new farm with its lane's enemies standing and, unless `isUnarmed`,
 *  the sword made, with the lesson drawn over it. */
async function openLane(
    scene: Parameters<typeof openFarm>[0],
    isUnarmed = false,
) {
    const { world, session } = loadFarmWorld(null);
    if (!isUnarmed)
        setTrait(requireAuthority(world), world, SwordCraftedTrait, {
            crafts: 1,
        });
    const yard = await openFarm(scene, Farm, {
        world,
        heldFrom: FarmArea.Lane,
        afterPlayerJoin: (player) =>
            session.attachPlayer(player, requireAuthority(world)),
    });
    draw(yard.farm.world);
    return { ...yard, session };
}

/** A new farm standing on `map`, drawn by `component`, with the sword
 *  made, at the guide's `step`. */
async function openArmed(
    scene: Parameters<typeof openFarm>[0],
    map: FarmMap,
    component: typeof Glade,
    step: GuideStep,
) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map });
    setTrait(authority, world, GuideTrait, { step });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    const farm = await scene(component, world, { name: map });
    stepSeconds(farm, 0.5);
    const character = findPlayersCharacter(farm.world);
    if (!character) return expect.unreachable(`no character on the ${map}`);
    return { farm, character };
}

/** A new farm's glade with the sword made, at the post's step. */
const openArmedGlade = (scene: Parameters<typeof openFarm>[0]) =>
    openArmed(scene, FarmMap.Glade, Glade, GuideStep.TrainPost);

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

/** Stands `character` where the glade's road brings a player onto the
 *  farm, with no lesson due from the scene's own spawn, which stands in
 *  the yard's snap pea's sight. */
function arriveFromGlade({
    farm,
    character,
}: Pick<Farmyard, "farm" | "character">) {
    const road = requireRoad(FarmMap.Farm, FarmMap.Glade);
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, MomentsTrait, { due: [] });
    teleport(authority, character, {
        position: {
            x: road.end.position[0],
            y: road.position[1] + 0.2,
            z: road.end.position[2],
        },
        keepVelocity: false,
    });
}

/** One dash along screen `move`, the press on one step and the release on
 *  the next, then the dash's run and its cooldown. */
async function dash({ farm }: Pick<Farmyard, "farm">, move = { x: 1, y: 0 }) {
    holdInput(farm, characters.inputs.move, move);
    holdInput(farm, dashCut.inputs.dash, true);
    stepSeconds(farm, 1 / 60);
    holdInput(farm, dashCut.inputs.dash, false);
    holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
    await wait(farm, dashTuning.cooldownSeconds + 0.1);
}

const readDashes = (character: Entity) =>
    readTrait(character, DashTrait)?.count ?? 0;

const isLineShown = () => screen.queryByText(dodgeLesson.line) !== null;

/** Whether the line's block wraps in balance, as the slash's card does on
 *  the same card, so a narrow card leaves no word alone on a row. */
const isLineBalanced = () =>
    screen.getByText(dodgeLesson.line).closest(".text-balance") !== null;

it(
    "dashes on its press on the farm, and not on the glade",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        await dash(yard);
        const farmDashes = readDashes(yard.character);

        await yard.farm.unmount();
        const glade = await openArmedGlade(scene);
        await dash(glade);

        expect(farmDashes).toBe(1);
        expect(readDashes(glade.character)).toBe(0);
    },
);

it(
    "dashes on its press on the village, a map after the glade with no fight",
    { timeout },
    async ({ scene }) => {
        const village = await openArmed(
            scene,
            FarmMap.Village,
            Village,
            GuideStep.MeetElder,
        );
        await dash(village);

        expect(readDashes(village.character)).toBe(1);
    },
);

it(
    "dodges into an enemy on the farm and hits nothing: no damage, no cut, no mark",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        const enemy = findLaneEnemy(yard.farm.world);
        standSouthOf(yard, enemy, 2);
        await wait(yard.farm, 1 / 60);
        const health = readTrait(enemy, HealthTrait)?.current;
        const marks = readMarks(yard.farm.world).length;
        await dash(yard, { x: 0, y: 1 });

        expect(readDashes(yard.character)).toBe(1);
        expect(readTrait(enemy, HealthTrait)?.current).toBe(health);
        expect(readTrait(yard.character, DashTrait)?.cuts).toBe(0);
        expect(readMarks(yard.farm.world)).toHaveLength(marks);
    },
);

it("keeps the dash off on the glade and in the mine, and on on every other map", () => {
    const { world } = loadFarmWorld(null);
    onTestFinished(() => world.destroy());
    const authority = requireAuthority(world);
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    const isOnByMap = Object.values(FarmMap).map((map) => {
        setTrait(authority, world, FarmMapTrait, { map });
        return [map, isDodgeOn(world)];
    });

    expect(Object.fromEntries(isOnByMap)).toEqual({
        [FarmMap.Farm]: true,
        [FarmMap.Village]: true,
        [FarmMap.Harbour]: true,
        [FarmMap.Mine]: true,
        [FarmMap.MineInside]: false,
        [FarmMap.Glade]: false,
    });
});

it(
    "shows the lesson as the first enemy notices the player, ends it at the first dash, and shows it no more, a reload included",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        const enemy = findLaneEnemy(yard.farm.world);
        arriveFromGlade(yard);
        await wait(yard.farm, 0.3);
        const isEarly = isLineShown();

        standSouthOf(yard, enemy, 4);
        await wait(yard.farm, 0.3);
        const isShownNear = isLineShown();
        const isBalanced = isLineBalanced();
        //  It stands until the dash, the enemy left behind or not.
        standSouthOf(yard, enemy, 20);
        await wait(yard.farm, 1);
        const isShownAway = isLineShown();

        await dash(yard);
        const isDoneAtDash = isMomentDone(yard.farm.world, GuideMoment.Dodge);
        await waitFor(() => expect(isLineShown()).toBe(false));
        standSouthOf(yard, enemy, 4);
        await wait(yard.farm, 0.5);
        const isShownAgain = isLineShown();
        const record = readRecord(yard.session);
        await yard.farm.unmount();

        expect(isEarly).toBe(false);
        expect(isShownNear).toBe(true);
        expect(isBalanced).toBe(true);
        expect(isShownAway).toBe(true);
        expect(isDoneAtDash).toBe(true);
        expect(isShownAgain).toBe(false);
        const back = await openResumedFarm(scene, record);
        expect(isMomentDone(back.farm.world, GuideMoment.Dodge)).toBe(true);
    },
);

/** Whether a `matchMedia` query holds on a screen `width` by `height`
 *  px, for the width and aspect-ratio features the farm's queries use:
 *  jsdom answers none. */
function isQueryMet(query: string, width: number, height: number) {
    return query.split(",").some((part) => {
        const maxWidth = /max-width:\s*([\d.]+)px/.exec(part);
        const maxAspect = /max-aspect-ratio:\s*(\d+)\s*\/\s*(\d+)/.exec(part);
        if (maxWidth) return width <= Number(maxWidth[1]);
        if (maxAspect)
            return (
                width * Number(maxAspect[2]) <= height * Number(maxAspect[1])
            );
        return false;
    });
}

it(
    "stands the line at the top, as the arrival card: the top middle where the top row has room, or under the goal plate",
    { timeout },
    async ({ scene }) => {
        const viewport = { width: 1366, height: 643 };
        const changes: (() => void)[] = [];
        vi.stubGlobal("matchMedia", (query: string) => ({
            get matches() {
                return isQueryMet(query, viewport.width, viewport.height);
            },
            addEventListener: (_type: string, onChange: () => void) =>
                changes.push(onChange),
            removeEventListener: () => undefined,
        }));
        onTestFinished(() => void vi.unstubAllGlobals());
        const yard = await openLane(scene);
        standSouthOf(yard, findLaneEnemy(yard.farm.world), 4);
        await wait(yard.farm, 0.3);
        const readPlaceAt = (width: number, height: number) => {
            Object.assign(viewport, { width, height });
            act(() => {
                for (const change of changes) change();
            });
            const panel = screen
                .getByText(dodgeLesson.line)
                .closest<HTMLElement>("[data-slot]");
            return { slot: panel?.dataset.slot, order: panel?.dataset.order };
        };
        const underPlate = {
            slot: Slot.TopLeft,
            order: String(topLeftOrder.lesson),
        };

        expect(readPlaceAt(1366, 643)).toEqual({
            slot: Slot.Top,
            order: undefined,
        });
        //  An upright tablet: the map and the dial take the top row's right
        //  half, so a centred line would run into them.
        expect(readPlaceAt(768, 1024)).toEqual(underPlate);
        expect(readPlaceAt(390, 844)).toEqual(underPlate);
    },
);

it(
    "keeps the lesson off a map with no dash, still waiting for the farm",
    { timeout },
    async ({ scene }) => {
        const glade = await openArmedGlade(scene);
        const { world } = glade.farm;
        const authority = requireAuthority(world);
        setTrait(authority, world, MomentsTrait, {
            due: [GuideMoment.Dodge],
            done: guideMoments.filter((moment) => moment !== GuideMoment.Dodge),
        });
        draw(world);
        await wait(glade.farm, 0.3);

        expect(isDodgeOn(world)).toBe(false);
        expect(isLineShown()).toBe(false);
        expect(isMomentWaiting(world, GuideMoment.Dodge)).toBe(true);
    },
);

it(
    "waits for the sword, and for another tip still standing",
    { timeout },
    async ({ scene }) => {
        const unarmed = await openLane(scene, true);
        standSouthOf(unarmed, findLaneEnemy(unarmed.farm.world), 4);
        await wait(unarmed.farm, 0.5);
        const isDueUnarmed = isMomentWaiting(
            unarmed.farm.world,
            GuideMoment.Dodge,
        );
        await unarmed.farm.unmount();

        const yard = await openLane(scene);
        const { world } = yard.farm;
        setTrait(requireAuthority(world), world, MomentsTrait, {
            due: [GuideMoment.Run],
        });
        standSouthOf(yard, findLaneEnemy(world), 4);
        await wait(yard.farm, 0.5);
        const isDueUnderTip = isMomentWaiting(world, GuideMoment.Dodge);
        await act(async () => {
            void sendCommand(world, farmPlugin.commands.endCue, {
                moment: GuideMoment.Run,
            });
        });
        await wait(yard.farm, 0.5);

        expect(isDueUnarmed).toBe(false);
        expect(isDueUnderTip).toBe(false);
        expect(isLineShown()).toBe(true);
    },
);

it(
    "names Shift on a keyboard, the pad's button with a pad in hand, and the tap on a phone",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        standSouthOf(yard, findLaneEnemy(yard.farm.world), 4);
        await wait(yard.farm, 0.3);
        const keyCall = screen.queryByText("Shift");

        await pickUp(InputType.Gamepad);
        const padKey = screen.queryByText("Shift");
        //  The engine's prompt, which draws the pad's button from the input
        //  it reads itself: the stand-in above cannot reach that read, so
        //  here it draws its key face.
        const padPrompt = document.querySelector(
            "[data-lesson] [data-key-code], [data-lesson] [data-slot^='input-prompt']",
        );

        pointer.isCoarse = true;
        onTestFinished(() => {
            pointer.isCoarse = false;
        });
        await pickUp(InputType.Touch);
        const touchCall = screen.queryByText(dodgeLesson.calls.touch);

        expect(keyCall).not.toBeNull();
        expect(padKey).toBeNull();
        expect(padPrompt).not.toBeNull();
        expect(screen.queryByText(dodgeLesson.line)).not.toBeNull();
        expect(touchCall).not.toBeNull();
    },
);
