// @vitest-environment node
import { expect } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import { GuideMoment, MomentsTrait } from "../../src/farm/moments";
import type { SavedLand } from "../../src/farm/save";
import {
    findLandOwner,
    it,
    loadFarmWorld,
    openResumedFarm,
    openSavedFarm,
    readRecord,
} from "./farmyard";

//  The land keeps the welcome card's due and the lessons' replay.

/** The land a record holds. */
const readLand = (record: unknown) =>
    (findLandOwner(record)?.state ??
        expect.unreachable("the record keeps no land")) as SavedLand;

it("keeps the welcome and a replay through a save, and a new farm owes no welcome", async () => {
    const fresh = loadFarmWorld(null);
    expect(fresh.world.get(MomentsTrait)).toMatchObject({
        isWelcomeDue: false,
        replay: null,
    });
    const record = readRecord(fresh.session);
    expect(readLand(record)).toMatchObject({
        isWelcomeDue: false,
        replay: null,
    });
    fresh.world.destroy();

    //  Each record loads and saves its own fields: a new farm's no
    //  welcome, a replay just begun, and one under way.
    for (const [isWelcomeDue, replay] of [
        [false, null],
        [false, []],
        [true, [GuideMoment.Sleep, GuideMoment.Rain]],
    ] as const) {
        const saved = structuredClone(record);
        const land = readLand(saved);
        land.isWelcomeDue = isWelcomeDue;
        land.replay = replay && [...replay];
        const { world, session } = loadFarmWorld(saved);
        expect(world.get(MomentsTrait)).toMatchObject({ isWelcomeDue, replay });
        expect(readLand(readRecord(session))).toMatchObject({
            isWelcomeDue,
            replay,
        });
        world.destroy();
    }
});

it("plays a new farm, saves it and reloads it with no welcome due", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    stepSeconds(yard.farm, 1);
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    expect(readLand(record)).toMatchObject({ isWelcomeDue: false });
    const reloaded = await openResumedFarm(scene, record);
    expect(reloaded.farm.world.get(MomentsTrait)?.isWelcomeDue).toBe(false);
    await reloaded.farm.unmount();
}, 60_000);
