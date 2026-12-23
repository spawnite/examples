// @vitest-environment node
import { expect, it } from "vitest";
import {
    GuideStep,
    guideSteps,
    pickLead,
    StepWay,
    stepWays,
} from "../../src/farm/guide";

//  The guide waits only while a step's own lead and each of its other
//  ways forward wait. The two village cases that broke it, an egg in the
//  bag at the order and a full bread shelf at the cart's run, are
//  played in harbourRoad.test.tsx.

interface Lead {
    name: string;
    isWaiting?: boolean;
    isResting?: boolean;
}

const post: Lead = { name: "post" };
const restingPost: Lead = { name: "post", isResting: true };
const waitingBarn: Lead = { name: "barn", isWaiting: true };
const larder: Lead = { name: "larder" };
const restingLarder: Lead = { name: "larder", isResting: true };

it.each([
    [
        "a lead that asks for a press, whatever else is open",
        post,
        [larder],
        post,
    ],
    ["no lead at all", undefined, [larder], undefined],
    ["a wait with no other way", waitingBarn, [], waitingBarn],
    ["a wait whose other way is open", waitingBarn, [larder], larder],
    ["a rest whose other way is open", restingPost, [larder], larder],
    [
        "a wait whose ways all wait or give nothing",
        waitingBarn,
        [restingLarder, undefined],
        waitingBarn,
    ],
    [
        "a wait whose second way alone is open",
        restingPost,
        [undefined, waitingBarn, larder],
        larder,
    ],
] satisfies [
    string,
    Lead | undefined,
    (Lead | undefined)[],
    Lead | undefined,
][])("%s", (_, lead, ways, expected) => {
    expect(
        pickLead(
            lead,
            ways.map((way) => () => way),
        ),
    ).toBe(expected);
});

it("reads no later way once an earlier one is open", () => {
    let isLaterRead = false;
    pickLead(waitingBarn, [
        () => larder,
        () => {
            isLaterRead = true;
            return post;
        },
    ]);
    expect(isLaterRead).toBe(false);
});

/** Every step's ways forward beside its own lead. A step added to the
 *  chain fails here until it is placed. */
const placed: Record<GuideStep, readonly StepWay[]> = {
    [GuideStep.PullAxe]: [],
    [GuideStep.FellOaks]: [],
    [GuideStep.CraftWeapon]: [],
    [GuideStep.TrainPost]: [],
    [GuideStep.DodgeDummy]: [],
    [GuideStep.TravelFarm]: [],
    [GuideStep.ClearLane]: [],
    [GuideStep.ClearYard]: [],
    [GuideStep.ClearStall]: [],
    [GuideStep.ClearMeadow]: [],
    [GuideStep.TakeHoe]: [],
    [GuideStep.Till]: [],
    [GuideStep.Sow]: [],
    [GuideStep.Water]: [],
    [GuideStep.Grow]: [],
    [GuideStep.Harvest]: [],
    [GuideStep.Sell]: [],
    [GuideStep.Gather]: [],
    [GuideStep.BuildMill]: [],
    [GuideStep.Grind]: [],
    [GuideStep.BuildBakery]: [],
    [GuideStep.Bake]: [],
    [GuideStep.FillRequests]: [],
    [GuideStep.Hire]: [],
    [GuideStep.Travel]: [],
    [GuideStep.MeetElder]: [],
    [GuideStep.RepairFarmhand]: [],
    [GuideStep.HireFarmhand]: [],
    [GuideStep.RepairWoodcutter]: [],
    [GuideStep.HireWoodcutter]: [],
    [GuideStep.BuildVillageBakery]: [],
    [GuideStep.RepairBaker]: [],
    [GuideStep.HireBaker]: [],
    [GuideStep.RepairCartDriver]: [],
    [GuideStep.HireCartDriver]: [],
    [GuideStep.CartRun]: [StepWay.LarderRoom, StepWay.ReadyWorkshopBlocker],
    [GuideStep.FillOrder]: [StepWay.PastryInput, StepWay.ReadyWorkshopBlocker],
    [GuideStep.TravelHarbour]: [],
    [GuideStep.MeetHarbour]: [],
    [GuideStep.BuildQuay]: [],
    [GuideStep.LoadShip]: [],
    [GuideStep.OpenHill]: [],
    [GuideStep.RepairStallkeeper]: [],
    [GuideStep.HireStallkeeper]: [],
    [GuideStep.RepairQuayHand]: [],
    [GuideStep.HireQuayHand]: [],
    [GuideStep.RepairCarter]: [],
    [GuideStep.BuildCraftStreet]: [],
    [GuideStep.ShipOnItsOwn]: [],
    [GuideStep.TravelMine]: [],
    [GuideStep.MineCopper]: [],
    [GuideStep.MineWorkings]: [],
    [GuideStep.ForgeTool]: [],
    [GuideStep.CrossDrift]: [],
    [GuideStep.HireMiner]: [],
    [GuideStep.CutVein]: [],
    [GuideStep.BestOrder]: [],
    [GuideStep.Done]: [],
};

it.each(guideSteps)("places %s's ways forward", (step) => {
    expect(stepWays[step]).toEqual(placed[step]);
});
