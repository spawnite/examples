// @vitest-environment node
import { act } from "@react-three/test-renderer";
import type { Position } from "@spawnite/engine";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { useLayoutEffect } from "react";
import { expect, vi } from "vitest";
import { GuideMarker } from "../../src/farm/FirstGuide";
import {
    findGuideWaypoint,
    GuideStep,
    readMarkFoot,
} from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { bakery } from "../../src/farm/workshops";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import {
    findWorkshop,
    give,
    it,
    openFarm,
    standWorkshopBuilt,
} from "./farmyard";
import { standGuideAt } from "./guideYard";
import { startBatch, timedWaits } from "./waitYard";

//  A goal that waits on time takes no press and hides its marker, but
//  the dog stays mounted by it, resting, and leads again once it gives.

/** The dog's props as the guide drew it last, and how often it mounted. */
const drawn = {
    dog: null as { target: Position; isResting?: boolean } | null,
    mounts: 0,
};

const recordDog = vi.hoisted(
    () =>
        function DogRecord(props: { target: Position; isResting?: boolean }) {
            useLayoutEffect(() => {
                drawn.mounts += 1;
                return () => {
                    drawn.dog = null;
                };
            }, []);
            useLayoutEffect(() => {
                drawn.dog = props;
            });
            return null;
        },
);

vi.mock("../../src/farm/guideDog", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/farm/guideDog")>()),
    GuideDog: recordDog,
}));

vi.mock("../../src/farm/GoalLead", () => ({ GoalLead: () => null }));

//  The marker draws to the page, which a test's scene has none of.
vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    GoalMarker: () => null,
}));

const timeout = 120_000;
const tick = 1 / 60;

for (const { name, open, wait } of timedWaits)
    it(`keeps the dog resting by ${name}`, { timeout }, async ({ scene }) => {
        const yard = await open(scene);
        await wait(yard);
        stepSeconds(yard.farm, 0.1);
        const { world } = yard.farm;
        const waypoint = findGuideWaypoint(world);
        expect(waypoint?.isWaiting).toBe(true);
        drawn.mounts = 0;
        const view = await renderViewForTest(world, yard.character, () => (
            <GuideMarker
                step={GuideStep.Bake}
                harvest={FarmItem.Wheat}
                dogLine={null}
            />
        ));
        await act(() => view.advanceFrames(1, tick));
        expect(drawn.dog).toMatchObject({
            target: readMarkFoot(world, waypoint?.entity),
            isResting: true,
        });
    });

it(
    "wakes the same dog to lead once the bread is baked",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const { world } = yard.farm;
        standWorkshopBuilt(yard, bakery.name);
        //  Flour in the bag, so the step leads to the oven itself.
        give(yard, { [FarmItem.Flour]: bakery.input.count });
        await standGuideAt(yard, GuideStep.Bake);
        const oven = findWorkshop(yard, bakery.name);
        drawn.mounts = 0;
        const view = await renderViewForTest(world, yard.character, () => (
            <GuideMarker
                step={GuideStep.Bake}
                harvest={FarmItem.Wheat}
                dogLine={null}
            />
        ));
        const frame = async () => {
            stepSeconds(yard.farm, 0.1);
            await act(() => view.advanceFrames(1, tick));
        };
        await frame();
        const foot = readMarkFoot(world, oven);
        expect(drawn.dog).toMatchObject({ target: foot });
        expect(drawn.dog?.isResting).toBeFalsy();

        startBatch(yard, oven);
        await frame();
        expect(drawn.dog).toMatchObject({ target: foot, isResting: true });

        setTrait(requireAuthority(world), oven, WorkshopTrait, {
            state: "ready",
        });
        await frame();
        expect(drawn.dog).toMatchObject({ target: foot });
        expect(drawn.dog?.isResting).toBeFalsy();
        //  One dog throughout, never a new one at the player's side.
        expect(drawn.mounts).toBe(1);
    },
);
