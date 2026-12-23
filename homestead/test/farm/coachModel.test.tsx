// @vitest-environment node
import { Entity as EntityView, TransformTrait } from "@spawnite/engine";
import type { Scene } from "@spawnite/engine/testing";
import { renderViewForTest } from "@spawnite/engine/testing/page";
import { useLayoutEffect, useRef } from "react";
import type { Group } from "three";
import { expect, vi } from "vitest";
import { FarmMap } from "../../src/farm/maps";
import {
    CoachModel,
    CoachStance,
    listCoaches,
} from "../../src/farm/SleepingCoaches";
import { it } from "./farmyard";

//  The placement tests stand the model with the stance's turn themselves,
//  so this reads the turn the scene's own group gives the kit's coach.

/** The rotation about y and the scale along z of the group round the
 *  kit's coach, as it last drew. */
const drawn = { yawRadians: Number.NaN, mirror: Number.NaN };

vi.mock("../../src/kits/diorama-village", async (actual) => ({
    ...(await actual<typeof import("../../src/kits/diorama-village")>()),
    //  The coach's own faces are the kit's, pinned by its tests: the mock
    //  keeps how the group round it stands it.
    Coach: function CoachRecord() {
        const markRef = useRef<Group>(null);
        useLayoutEffect(() => {
            const turn = markRef.current?.parent;
            if (!turn) return;
            drawn.yawRadians = turn.rotation.y;
            drawn.mirror = turn.scale.z;
        });
        return <group ref={markRef} />;
    },
}));

/** Draws `map`'s one coach and reads the turn its group gives it. */
async function readDrawnTurn(scene: Scene, map: FarmMap) {
    const [coach] = listCoaches(map);
    const yard = await scene(() => (
        <EntityView name="Stand" position={[0, 0, 0]} />
    ));
    const [stand] = yard.world.query(TransformTrait);
    if (!stand) throw new Error("no entity to draw the coach on");
    drawn.yawRadians = Number.NaN;
    drawn.mirror = Number.NaN;
    await renderViewForTest(yard.world, stand, () => (
        <CoachModel coach={coach} />
    ));
    return { stance: coach.stance, ...drawn };
}

it("turns the village's coach a quarter, nose down with its door east", async ({
    scene,
}) => {
    const { stance, yawRadians, mirror } = await readDrawnTurn(
        scene,
        FarmMap.Village,
    );
    expect(stance).toBe(CoachStance.NoseDownDoorEast);
    expect(yawRadians).toBeCloseTo(Math.PI / 2);
    expect(mirror).toBe(1);
});

it("turns the mine's coach a quarter and mirrors it, nose down with its door west", async ({
    scene,
}) => {
    const { stance, yawRadians, mirror } = await readDrawnTurn(
        scene,
        FarmMap.Mine,
    );
    expect(stance).toBe(CoachStance.NoseDownDoorWest);
    expect(yawRadians).toBeCloseTo(Math.PI / 2);
    expect(mirror).toBe(-1);
});
