// @vitest-environment node
import { act } from "@react-three/test-renderer";
import { useThree, type RootState } from "@react-three/fiber";
import { requireAuthority, stepSeconds, teleport } from "@spawnite/engine/core";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { useLayoutEffect } from "react";
import { Vector3 } from "three";
import { expect, onTestFinished, vi } from "vitest";
import { GuideMarker, readGuideMarkerHeight } from "../../src/farm/FirstGuide";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { plateLayout } from "../../src/farm/plateBox";
import { PlotTrait, StallKeeperTrait, StallTrait } from "../../src/farm/plot";
import type { GoalMarkerProps } from "../../src/kits/diorama-village";
import {
    give,
    giveHoe,
    it,
    openFarm,
    readPosition,
    type Farmyard,
} from "./farmyard";
import { HayknotAct, HayknotTrait } from "../../src/combat/hayknots";
import { DodgeShowingTrait, ShowingAct } from "../../src/farm/dodgeShowing";
import {
    openGladeAtDummy,
    readWords,
    standBefore,
    stepUntilAct,
} from "./dummyYard";
import { setTrait } from "../writes";
import { untilCommitted } from "../runInAct";

//  The guide's marker stands where the player can see it: its picture
//  never rests against the goal plate in the corner, and the stall's
//  stands over its keeper, at the end a player on the path sees first.
//  Over the dodge dummy it shows no sword, since the lesson asks for no
//  strike.

const drawn = { marker: null as GoalMarkerProps | null };
const view = { state: null as RootState | null };

const recordMarker = vi.hoisted(
    () =>
        function MarkerRecord(props: GoalMarkerProps) {
            useLayoutEffect(() => {
                drawn.marker = props;
            });
            return null;
        },
);

vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    GoalMarker: recordMarker,
}));

vi.mock("../../src/farm/guideDog", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/farm/guideDog")>()),
    GuideDog: () => null,
}));

vi.mock("../../src/farm/GoalLead", () => ({ GoalLead: () => null }));

/** Keeps the canvas's state, for the camera and the canvas the test
 *  places. */
function ReadState() {
    view.state = useThree().get();
    return null;
}

//  The farm mounted headless takes some seconds on a cold worker.
const timeout = 120_000;
const tick = 1 / 60;

/** Mounts the guide's marker at `step` beside the canvas's reader, and
 *  returns a draw of one frame. */
async function mountMarker(
    { farm, plot }: Pick<Farmyard, "farm" | "plot">,
    step: GuideStep,
) {
    await untilCommitted(farm);
    const rendered = await renderViewForTest(farm.world, plot, () => (
        <>
            <GuideMarker step={step} harvest={FarmItem.Wheat} dogLine={null} />
            <ReadState />
        </>
    ));
    return async () => {
        await untilCommitted(farm);
        await act(() => rendered.advanceFrames(1, tick));
    };
}

/** Stands one goal plate on the page, measured at `left`, `right` and
 *  `bottom` in page pixels. */
//  A stand-in: the test renderer mounts no page for the HUD's Panel.
const showPlate = (left: number, right: number, bottom: number) => {
    plateLayout.boxes.clear();
    plateLayout.boxes.set({} as HTMLElement, { left, right, bottom });
};

it(
    "hides the dig step's picture while its point stands under the plate",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const authority = requireAuthority(yard.farm.world);
        giveHoe(yard);
        setTrait(authority, yard.plot, PlotTrait, { state: "fallow" });
        setTrait(authority, yard.farm.world, GuideTrait, {
            step: GuideStep.Till,
        });
        stepSeconds(yard.farm, 0.1);
        const draw = await mountMarker(yard, GuideStep.Till);
        await draw();
        const state = view.state ?? expect.unreachable("no canvas state");
        const position =
            drawn.marker?.position ?? expect.unreachable("no marker drawn");
        expect(position[0]).toBe(readPosition(yard.plot).x);
        state.camera.position.set(
            position[0],
            position[1] + 12,
            position[2] + 12,
        );
        state.camera.lookAt(position[0], position[1], position[2]);
        state.camera.updateMatrixWorld();
        const picture = new Vector3(
            position[0],
            position[1] + readGuideMarkerHeight(GuideStep.Till),
            position[2],
        ).project(state.camera);
        const x = ((picture.x + 1) / 2) * state.size.width;
        const y = ((1 - picture.y) / 2) * state.size.height;

        //  The canvas fills the page from its top left, as the game's does.
        expect([plateLayout.canvasLeft, plateLayout.canvasTop]).toEqual([0, 0]);
        onTestFinished(() => {
            plateLayout.boxes.clear();
            plateLayout.rootFontSize = 16;
        });

        //  The plate over the picture's point, and just above it.
        for (const bottom of [y + 20, y - 20]) {
            showPlate(x - 140, x + 140, bottom);
            await draw();
            expect(drawn.marker?.hidden).toBe(true);
        }
        //  A plate 40 px above the point is clear of it at the usual text
        //  size, and too near at twice that, where the picture is twice as
        //  large.
        showPlate(x - 140, x + 140, y - 40);
        await draw();
        expect(drawn.marker?.hidden).toBe(false);
        plateLayout.rootFontSize = 32;
        await draw();
        expect(drawn.marker?.hidden).toBe(true);
        plateLayout.rootFontSize = 16;

        //  The plate well clear of it.
        showPlate(x - 140, x + 140, y - 120);
        await draw();
        expect(drawn.marker?.hidden).toBe(false);
    },
);

it(
    "marks the stall over its keeper while she serves it, and over its counter while she is away",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        give(yard, { [FarmItem.Wheat]: 5 });
        setTrait(authority, world, GuideTrait, { step: GuideStep.Sell });
        stepSeconds(yard.farm, 0.1);
        const stall =
            world.queryFirst(StallTrait) ?? expect.unreachable("no stall");
        const keeper =
            world.queryFirst(StallKeeperTrait) ??
            expect.unreachable("no keeper");
        const draw = await mountMarker(yard, GuideStep.Sell);
        await draw();
        const keeperAt = readPosition(keeper);
        expect(drawn.marker?.position).toEqual([
            keeperAt.x,
            keeperAt.y,
            keeperAt.z,
        ]);

        teleport(authority, keeper, {
            position: { x: keeperAt.x - 6, y: keeperAt.y, z: keeperAt.z },
        });
        stepSeconds(yard.farm, 0.1);
        await draw();
        const stallAt = readPosition(stall);
        expect(drawn.marker?.position).toEqual([
            stallAt.x,
            stallAt.y,
            stallAt.z,
        ]);
    },
);

it(
    "shows only the ring over the dodge dummy while it swings at the dog",
    { timeout },
    async ({ scene }) => {
        const yard = await openGladeAtDummy(scene);
        standBefore(yard, 1.4);
        stepUntilAct(yard, HayknotAct.Tell);
        //  The dummy's swing at the dog as the dog's showing ends: the
        //  marker says nothing, and no showing hides its plate.
        setTrait(requireAuthority(yard.farm.world), yard.dummy, HayknotTrait, {
            isLureSwing: true,
        });
        expect(yard.farm.world.get(DodgeShowingTrait)?.act).toBe(
            ShowingAct.None,
        );
        expect(readWords(yard)).toBeNull();
        const draw = await mountMarker(
            { farm: yard.farm, plot: yard.dummy },
            GuideStep.DodgeDummy,
        );
        await draw();
        const dummyAt = readPosition(yard.dummy);
        expect(drawn.marker?.position).toEqual([
            dummyAt.x,
            dummyAt.y,
            dummyAt.z,
        ]);
        expect(drawn.marker?.image).toBeUndefined();
        expect(drawn.marker?.className).toBe("hidden");
    },
);
