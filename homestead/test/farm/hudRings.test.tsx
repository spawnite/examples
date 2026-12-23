// @vitest-environment jsdom
import { act, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, onTestFinished } from "vitest";
import { holdInput, WorldProvider } from "@spawnite/engine";
import {
    readTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    type World,
} from "@spawnite/engine/core";
import { dashCut, dashTuning, DashTrait } from "../../src/combat/dashCut";
import { markEnemyFallen } from "../../src/combat/enemyGroups";
import { FarmArea, farmAreas } from "../../src/farm/areas";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { lessonCardLeaveSeconds } from "../../src/farm/FightLessonCoach";
import {
    HudRing,
    HudRings,
    minimapHighlightSeconds,
    minimapLessonFalls,
    pickHudRing,
} from "../../src/farm/HudRings";
import { MomentsTrait } from "../../src/farm/momentState";
import { GuideMoment, isMomentDone } from "../../src/farm/moments";
import {
    closeWorldMap,
    openWorldMap,
} from "../../src/farm/worldMap/hud/worldMapOpen";
import { Farm } from "../../src/scenes/Farm";
import { it, loadFarmWorld, openFarm } from "./farmyard";

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 60_000;

/** Draws `view` over `world`. */
function draw(world: World, view: ReactNode) {
    const drawn = render(<WorldProvider world={world}>{view}</WorldProvider>);
    onTestFinished(drawn.unmount);
    return drawn;
}

/** Whether a ring stands on the page. jsdom lays nothing out, so the
 *  ring's own place says nothing. */
const isRingShown = () => document.querySelector("[data-highlight]") !== null;

type Farmyard = Awaited<ReturnType<typeof openFarm>>;

/** A new farm, its enemies standing from the lane on. */
const openLane = (scene: Parameters<typeof openFarm>[0]) =>
    openFarm(scene, Farm, { heldFrom: FarmArea.Lane });

/** Fells the lane's enemies at `indexes` in one step, as one swing can,
 *  then steps the farm a frame. */
async function fell({ farm }: Pick<Farmyard, "farm">, ...indexes: number[]) {
    for (const index of indexes)
        markEnemyFallen(requireAuthority(farm.world), farm.world, {
            group: FarmArea.Lane,
            id: farmAreas[FarmArea.Lane].enemies[index].id,
        });
    stepSeconds(farm, 1 / 60);
    await act(async () => undefined);
}

/** Steps `farm` by `seconds` of game time and lets the page draw. */
async function wait({ farm }: Pick<Farmyard, "farm">, seconds: number) {
    stepSeconds(farm, seconds);
    await act(async () => undefined);
}

/** A lane farm with the sword, its dodge lesson's card due. */
async function openLaneInLesson(scene: Parameters<typeof openFarm>[0]) {
    const yard = await openLane(scene);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, SwordCraftedTrait, { crafts: 1 });
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [GuideMoment.Dodge],
    });
    return yard;
}

/** Ends the dodge lesson, as the first dash does. */
function endDodgeLesson({ farm }: Pick<Farmyard, "farm">) {
    const done = farm.world.get(MomentsTrait)?.done ?? [];
    setTrait(requireAuthority(farm.world), farm.world, MomentsTrait, {
        done: [...done, GuideMoment.Dodge],
    });
}

it(
    "rings the minimap at the second fall on the farm, once, until a press opens the map",
    { timeout },
    async ({ scene }) => {
        onTestFinished(closeWorldMap);
        const yard = await openLane(scene);
        draw(yard.farm.world, <HudRings />);

        await fell(yard, 0);
        const isShownAtOne = isRingShown();
        await fell(yard, 1);
        const isShownAtTwo = isRingShown();
        act(openWorldMap);
        await waitFor(() => expect(isRingShown()).toBe(false));
        act(closeWorldMap);
        await fell(yard, 2);

        expect(minimapLessonFalls).toBe(2);
        expect(isShownAtOne).toBe(false);
        expect(isShownAtTwo).toBe(true);
        expect(isRingShown()).toBe(false);
    },
);

it(
    "holds the minimap's ring for its seconds of game time, not the wall clock's",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        draw(yard.farm.world, <HudRings />);
        await fell(yard, 0);
        await fell(yard, 1);

        stepSeconds(yard.farm, minimapHighlightSeconds - 0.5);
        await act(async () => undefined);
        const isShownBefore = isRingShown();
        stepSeconds(yard.farm, 1);
        await waitFor(() => expect(isRingShown()).toBe(false));

        expect(isShownBefore).toBe(true);
    },
);

it(
    "rings nothing on a farm that loads past the second fall",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        await fell(yard, 0);
        await fell(yard, 1);
        draw(yard.farm.world, <HudRings />);

        await fell(yard, 2);

        expect(isRingShown()).toBe(false);
    },
);

it(
    "rings the dash's button on the farm until the first dash, and no more",
    { timeout },
    async ({ scene }) => {
        const { world, session } = loadFarmWorld(null);
        setTrait(requireAuthority(world), world, SwordCraftedTrait, {
            crafts: 1,
        });
        const yard = await openFarm(scene, Farm, {
            world,
            afterPlayerJoin: (player) =>
                session.attachPlayer(player, requireAuthority(world)),
        });
        draw(yard.farm.world, <HudRings />);
        await act(async () => undefined);
        const isShownFirst = isRingShown();

        holdInput(yard.farm, dashCut.inputs.dash, true);
        stepSeconds(yard.farm, 1 / 60);
        holdInput(yard.farm, dashCut.inputs.dash, false);
        stepSeconds(yard.farm, dashTuning.cooldownSeconds + 0.1);
        await act(async () => undefined);

        expect(isShownFirst).toBe(true);
        expect(readTrait(yard.character, DashTrait)?.count).toBe(1);
        expect(isMomentDone(yard.farm.world, GuideMoment.Dodge)).toBe(true);
        await waitFor(() => expect(isRingShown()).toBe(false));
    },
);

it("shows one ring at a time, and none while a lesson's card stands", () => {
    const due = { isMinimapDue: true, isDashDue: true, isGoalPlateDue: true };
    const none = {
        isCardUp: false,
        isMinimapDue: false,
        isDashDue: false,
        isGoalPlateDue: false,
    };
    expect(pickHudRing({ ...due, isCardUp: true })).toBe(null);
    expect(pickHudRing({ ...due, isCardUp: false })).toBe(HudRing.Minimap);
    expect(
        pickHudRing({ ...none, isDashDue: true, isGoalPlateDue: true }),
    ).toBe(HudRing.Dash);
    expect(pickHudRing({ ...none, isGoalPlateDue: true })).toBe(
        HudRing.GoalPlate,
    );
});

it(
    "rings the minimap when one swing fells the first two at once",
    { timeout },
    async ({ scene }) => {
        const yard = await openLane(scene);
        draw(yard.farm.world, <HudRings />);

        await fell(yard, 0, 1);

        expect(isRingShown()).toBe(true);
    },
);

it(
    "holds the minimap's ring while the dodge's card stands, then gives it its whole seconds",
    { timeout },
    async ({ scene }) => {
        const yard = await openLaneInLesson(scene);
        draw(yard.farm.world, <HudRings />);
        await fell(yard, 0);
        await fell(yard, 1);
        await wait(yard, minimapHighlightSeconds + 1);
        const isShownUnderCard = isRingShown();

        endDodgeLesson(yard);
        await wait(yard, lessonCardLeaveSeconds + 0.1);
        const isShownAfterCard = isRingShown();
        await wait(yard, minimapHighlightSeconds - 1);
        const isShownLater = isRingShown();

        expect(isShownUnderCard).toBe(false);
        expect(isShownAfterCard).toBe(true);
        expect(isShownLater).toBe(true);
    },
);

it(
    "waits for the card to leave when the first dash lands on the second fall's step",
    { timeout },
    async ({ scene }) => {
        const yard = await openLaneInLesson(scene);
        draw(yard.farm.world, <HudRings />);
        await fell(yard, 0);

        endDodgeLesson(yard);
        await fell(yard, 1);
        const isShownAsCardLeaves = isRingShown();
        await wait(yard, lessonCardLeaveSeconds);

        expect(isShownAsCardLeaves).toBe(false);
        expect(isRingShown()).toBe(true);
    },
);
