// @vitest-environment node
import { expect } from "vitest";
import { WorkTrait } from "../../src/kits/diorama-village";
import { villageCheer } from "../../src/farm/guide";
import { it, openFarm } from "./farmyard";
import { stepThroughMoment } from "./guideYard";

it("holds the cheer until every villager it calls has cheered at its spot, the miller from the mill included", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    const { arrivals, endsAt } = await stepThroughMoment(yard);

    const places = yard.farm.world
        .query(WorkTrait)
        .map((worker) => worker.get(WorkTrait)?.place);
    expect(places).toHaveLength(3);
    expect(new Set(arrivals.keys())).toEqual(new Set(places));
    const last = Math.max(...arrivals.values());
    expect(endsAt).toBeGreaterThanOrEqual(villageCheer.momentSeconds);
    expect(endsAt).toBeCloseTo(last + villageCheer.cheerSeconds, 1);
}, 60_000);
