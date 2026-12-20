// @vitest-environment node
import { act } from "@react-three/test-renderer";
import {
    InteractChoiceTrait,
    requireAuthority,
    setTimeOfDay,
    type Entity,
} from "@spawnite/engine/core";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { useLayoutEffect } from "react";
import { expect, vi } from "vitest";
import { GuideMarker } from "../../src/farm/FirstGuide";
import { GuideStep } from "../../src/farm/guide";
import { MomentMarker } from "../../src/farm/GuideMoments";
import { FarmItem } from "../../src/farm/items";
import { GuideMoment, type MarkingMoment } from "../../src/farm/moments";
import { CropSignTrait, PlotPartTrait } from "../../src/farm/plot";
import { bedtimeHour } from "../../src/farm/sleep";
import type { GoalMarkerProps } from "../../src/kits/diorama-village";
import {
    findDoor,
    it,
    openFarm,
    openVillage,
    readDoorStandOf,
    readPlotSide,
    readPosition,
    ripen,
    standAt,
    type Farmyard,
} from "./farmyard";

//  The guide's marker hides its picture while the player's press goes to
//  the very thing it marks, and to nothing else, and a lesson's marker
//  stays mounted through the approach, so its picture can shrink and
//  grow rather than pop.

/** The marker the guide drew last, how many times it mounted, and
 *  whether the dog stands. */
const drawn = {
    marker: null as GoalMarkerProps | null,
    mounts: 0,
    isDogShown: false,
};

const recordMarker = vi.hoisted(
    () =>
        function MarkerRecord(props: GoalMarkerProps) {
            useLayoutEffect(() => {
                drawn.mounts += 1;
                return () => {
                    drawn.marker = null;
                };
            }, []);
            useLayoutEffect(() => {
                drawn.marker = props;
            });
            return null;
        },
);

const recordDog = vi.hoisted(
    () =>
        function DogRecord() {
            useLayoutEffect(() => {
                drawn.isDogShown = true;
                return () => {
                    drawn.isDogShown = false;
                };
            }, []);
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
    GuideDog: recordDog,
}));

vi.mock("../../src/farm/GoalLead", () => ({ GoalLead: () => null }));

//  The farm mounted headless takes some seconds on a cold worker.
const timeout = 120_000;
const tick = 1 / 60;

/** Mounts `View` over `entity`, and a step that stands the player at
 *  `position` and draws a frame. */
async function mount(
    yard: Farmyard,
    owner: Entity,
    View: () => React.ReactNode,
) {
    drawn.mounts = 0;
    const view = await renderViewForTest(yard.farm.world, owner, View);
    return async (position: Parameters<typeof standAt>[1]) => {
        await standAt(yard, position);
        await act(() => view.advanceFrames(1, tick));
    };
}

/** The entity the player's press goes to now. */
const readPressed = (yard: Farmyard) =>
    yard.player.get(InteractChoiceTrait)?.interactable ?? null;

it(
    "hides the chain's picture at the marked plot's own press",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await ripen(yard);
        const standThere = await mount(yard, yard.plot, () => (
            <GuideMarker
                step={GuideStep.Harvest}
                harvest={FarmItem.Wheat}
                dogLine={null}
            />
        ));
        const [x, y, z] = readPlotSide(yard.plot);

        await standThere([x, y, z]);
        expect(readPressed(yard)?.get(PlotPartTrait)?.plot).toBe(yard.plot);
        const { x: plotX, z: plotZ } = readPosition(yard.plot);
        expect(drawn.marker?.position).toEqual([
            plotX,
            expect.any(Number),
            plotZ,
        ]);
        expect(drawn.marker?.hidden).toBe(true);

        await standThere([x + 3, y, z]);
        expect(drawn.marker?.hidden).toBe(false);
    },
);

it(
    "keeps the crop lesson's picture at a neighbouring plot's press",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        const { world } = yard.farm;
        const sign =
            world
                .query(CropSignTrait)
                .find(
                    (entity) => entity.get(CropSignTrait)?.plot === yard.plot,
                ) ??
            expect.unreachable("the village's first plot has no stake");
        const marking: MarkingMoment = {
            moment: GuideMoment.AnotherCrop,
            target: sign,
        };
        const standThere = await mount(yard, sign, () => (
            <MomentMarker marking={marking} />
        ));
        //  The plot's own press point nearest the stake, beside it.
        const signAt = readPosition(sign);
        const part =
            world
                .query(PlotPartTrait)
                .filter(
                    (entity) =>
                        entity.get(PlotPartTrait)?.plot === yard.plot &&
                        readPosition(entity).distanceTo(signAt) > 1.5,
                )
                .sort(
                    (first, second) =>
                        readPosition(first).distanceTo(signAt) -
                        readPosition(second).distanceTo(signAt),
                )[0] ?? expect.unreachable("the plot has no press point");
        const { x, y, z } = readPosition(part);

        await standThere([x, y, z]);

        expect(readPressed(yard)?.get(PlotPartTrait)?.plot).toBe(yard.plot);
        expect(drawn.marker?.hidden).toBe(false);
    },
);

it(
    "keeps the sleep lesson's marker through the approach, a step off and a quick return",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        setTimeOfDay(requireAuthority(yard.farm.world), bedtimeHour + 0.5);
        const door = findDoor(yard);
        const marking: MarkingMoment = {
            moment: GuideMoment.Sleep,
            target: door,
        };
        const standThere = await mount(yard, door, () => (
            <MomentMarker marking={marking} />
        ));
        const [x, y, z] = readDoorStandOf(yard);
        const away: Parameters<typeof standAt>[1] = [x, y, z + 4];
        await standThere(away);
        expect(drawn.marker?.hidden).toBe(false);
        expect(drawn.isDogShown).toBe(true);

        await standThere([x, y, z]);
        expect(readPressed(yard)).toBe(door);
        expect(drawn.marker?.hidden).toBe(true);
        expect(drawn.isDogShown).toBe(false);

        await standThere(away);
        expect(drawn.marker?.hidden).toBe(false);
        expect(drawn.isDogShown).toBe(true);

        await standThere([x, y, z]);
        expect(drawn.marker?.hidden).toBe(true);
        expect(drawn.mounts).toBe(1);
    },
);
