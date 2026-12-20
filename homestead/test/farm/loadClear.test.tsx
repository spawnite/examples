// @vitest-environment node
import { expect } from "vitest";
import { stepSeconds, type Position } from "@spawnite/engine/core";
import { FarmArea, farmAreas } from "../../src/farm/areas";
import { farmhouseDoorStand } from "../../src/farm/sleep";
import { Farm } from "../../src/scenes/Farm";
import {
    it,
    openResumedFarm,
    openSavedFarm,
    readPosition,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";

//  A load stands the farmer where they last stood, so one who saved
//  beside a standing enemy comes back clear of it instead.

const [peaX, , peaZ] =
    farmAreas[FarmArea.Meadow].enemies.find((enemy) => enemy.id === "path")
        ?.position ?? expect.unreachable("no meadow path pea");

/** A step south of the meadow's path pea, well inside its wake. */
const besidePea: Position = [peaX, 1.5, peaZ + 1.8];

const readGap = ({ character }: Pick<Farmyard, "character">, at: Position) => {
    const { x, z } = readPosition(character);
    return Math.hypot(x - at[0], z - at[2]);
};

/** The farm saved with the farmer beside the meadow's path pea, the lane,
 *  the yard and the stall cleared. */
async function saveBesidePea(scene: Parameters<typeof openSavedFarm>[0]) {
    const first = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Meadow,
    });
    await standAt(first, besidePea);
    const record = readRecord(first.session);
    await first.farm.unmount();
    return record;
}

it("stands a farmer loaded inside a standing enemy's wake at the farmhouse door", async ({
    scene,
}) => {
    const loaded = await openResumedFarm(scene, await saveBesidePea(scene));

    expect(readGap(loaded, farmhouseDoorStand)).toBeLessThan(2);
}, 120_000);

it("leaves a farmer who walks into a standing enemy's wake where they stand", async ({
    scene,
}) => {
    const loaded = await openResumedFarm(scene, await saveBesidePea(scene));

    await standAt(loaded, besidePea);
    stepSeconds(loaded.farm, 1);

    expect(readGap(loaded, besidePea)).toBeLessThan(0.5);
}, 120_000);
