// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findReadyStep, GuideStep, ReadyFact } from "../../src/farm/guide";

/** The step `step` leads to with only `met` holding. */
const readReady = (step: GuideStep, met: readonly ReadyFact[]) =>
    findReadyStep(step, (fact) => met.includes(fact));

const everyFact = Object.values(ReadyFact);

describe("findReadyStep", () => {
    it.each([
        {
            what: "the order with nothing done leads to the bakery's build",
            step: GuideStep.FillOrder,
            met: [],
            ready: GuideStep.BuildVillageBakery,
        },
        {
            what: "the order with the bakery built leads to Elsie's house",
            step: GuideStep.FillOrder,
            met: [ReadyFact.VillageBakeryBuilt],
            ready: GuideStep.RepairBaker,
        },
        {
            what: "Elsie's hire with her house whole and no bakery leads to the bakery",
            step: GuideStep.HireBaker,
            met: [ReadyFact.BakerHouse],
            ready: GuideStep.BuildVillageBakery,
        },
        {
            what: "the order with Elsie hired and Tobin's house boarded leads to his house",
            step: GuideStep.FillOrder,
            met: [ReadyFact.BakerHired],
            ready: GuideStep.RepairCartDriver,
        },
        {
            what: "the cart's run with Tobin's house whole and Hazel at work leads to his hire",
            step: GuideStep.CartRun,
            met: [
                ReadyFact.BakerHired,
                ReadyFact.CartDriverHouse,
                ReadyFact.HazelWorking,
            ],
            ready: GuideStep.HireCartDriver,
        },
        {
            what: "Tobin's hire with his house whole and Hazel off her job leads to her hire",
            step: GuideStep.HireCartDriver,
            met: [
                ReadyFact.CartDriverHouse,
                ReadyFact.MillBuilt,
                ReadyFact.BakeryBuilt,
            ],
            ready: GuideStep.Hire,
        },
        {
            what: "Hazel's hire with the mill unbuilt leads to the mill",
            step: GuideStep.Hire,
            met: [ReadyFact.BakeryBuilt],
            ready: GuideStep.BuildMill,
        },
        {
            what: "Hazel's hire with the mill built leads to the bakery",
            step: GuideStep.Hire,
            met: [ReadyFact.MillBuilt],
            ready: GuideStep.BuildBakery,
        },
        {
            what: "the order with Tobin hired leads to the cart's run",
            step: GuideStep.FillOrder,
            met: [ReadyFact.BakerHired, ReadyFact.CartHired],
            ready: GuideStep.CartRun,
        },
        {
            what: "Isla's hire with no mouth open leads to the main mouth",
            step: GuideStep.HireMiner,
            met: [],
            ready: GuideStep.MineWorkings,
        },
        {
            what: "Isla's hire with the west mouth alone open leads to the main mouth",
            step: GuideStep.HireMiner,
            met: [ReadyFact.WestMouthOpen],
            ready: GuideStep.MineWorkings,
        },
        {
            what: "Isla's hire with the main mouth open leads to the drift",
            step: GuideStep.HireMiner,
            met: [ReadyFact.MainMouthOpen],
            ready: GuideStep.CrossDrift,
        },
        {
            what: "a hill hire with its house boarded leads to its repair",
            step: GuideStep.HireQuayHand,
            met: [ReadyFact.HillOpen],
            ready: GuideStep.RepairQuayHand,
        },
        {
            what: "a hill hire behind the gate's shut fence leads to the gate",
            step: GuideStep.HireQuayHand,
            met: [],
            ready: GuideStep.OpenHill,
        },
    ])("$what", ({ step, met, ready }) => {
        expect(readReady(step, met)).toBe(ready);
    });

    it("leads every step to itself once each fact holds", () => {
        for (const step of Object.values(GuideStep))
            expect(readReady(step, everyFact)).toBe(step);
    });
});
