// @vitest-environment node
import { expect } from "vitest";
import {
    hasTrait,
    InactiveTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepUntil,
    type Entity,
} from "@spawnite/engine/core";
import { jobHours } from "../../src/farm/days";
import { findGuideSpeaker } from "../../src/farm/FirstGuide";
import { findMomentSpeaker } from "../../src/farm/moments";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { GuideMoment } from "../../src/farm/moments";
import { StallKeeperTrait } from "../../src/farm/plot";
import { findGreeter } from "../../src/farm/greeters";
import { FarmMap } from "../../src/farm/maps";
import { it, openFarm, openVillage, type Farmyard } from "./farmyard";
import { openJobFarm } from "./farmJobYard";

/** Steps `yard`'s day past the job hours until `villager` has gone in or
 *  away, out of play. */
function sendHome(yard: Farmyard, villager: Entity) {
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.end + 1);
    stepUntil(yard.farm, () => hasTrait(villager, InactiveTrait), {
        maxSeconds: 60,
    });
}

it("says Marigold's guide and moment lines while she keeps the stall, and none once she has gone home by the road", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    const [keeper] = world.query(StallKeeperTrait);
    if (!keeper) throw new Error("no keeper at the stall");
    expect(findGuideSpeaker(world, GuideStep.Bake)).toBe(keeper);
    expect(findMomentSpeaker(world, GuideMoment.Rain)).toBe(keeper);

    sendHome(yard, keeper);

    expect(findGuideSpeaker(world, GuideStep.Bake)).toBeUndefined();
    expect(findMomentSpeaker(world, GuideMoment.Rain)).toBeUndefined();
}, 90_000);

it("says Hazel's road line while she is out, and none once she has gone into her cottage", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const hand = await openJobFarm(yard);
    if (!hand) throw new Error("no hand moved in");
    const { world } = yard.farm;
    expect(findGuideSpeaker(world, GuideStep.Travel)).toBe(hand);

    sendHome(yard, hand);

    expect(findGuideSpeaker(world, GuideStep.Travel)).toBeUndefined();
}, 90_000);

it("says the rain's and the crop lesson's lines by the elder on the village, which has no stall keeper", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const { world } = yard.farm;
    const elder = findGreeter(world, FarmMap.Village);
    if (!elder) throw new Error("no elder at the well");
    expect(findMomentSpeaker(world, GuideMoment.Rain)).toBe(elder);
    expect(findMomentSpeaker(world, GuideMoment.AnotherCrop)).toBe(elder);

    //  While the elder greets the player, his greeting alone is said.
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.MeetElder,
        greetingStartsAtSeconds: readGameSeconds(world),
    });
    expect(findMomentSpeaker(world, GuideMoment.Rain)).toBeUndefined();
}, 60_000);
