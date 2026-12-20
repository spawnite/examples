// @vitest-environment node
import { expect, it } from "vitest";
import { GuideStep, guideSteps } from "../../src/farm/guide";
import {
    goalChapters,
    readChapterPips,
    readGoalChapter,
    readPipName,
    readPlateGain,
    readGoalWords,
    readRequestWords,
    readShipOrderWords,
    softHyphen,
    type PlateStep,
} from "../../src/farm/goalPlate";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { readMomentWords } from "../../src/farm/momentWords";
import { GuideMoment } from "../../src/farm/moments";
import { farmRequestsByName, harbourRequests } from "../../src/farm/requests";

it("says every step of the chain in words, with a gain line", () => {
    for (const step of guideSteps) {
        if (step === GuideStep.Done) continue;
        const words = readGoalWords(step, FarmItem.Wheat);
        expect(words.title, step).not.toBe("");
        expect(words.gain, step).not.toBe("");
    }
});

it("names the farm's steps as the objective page's table does", () => {
    const steps: PlateStep[] = [
        GuideStep.Sow,
        GuideStep.Harvest,
        GuideStep.Sell,
        GuideStep.Gather,
        GuideStep.BuildMill,
        GuideStep.Grind,
        GuideStep.BuildBakery,
        GuideStep.Bake,
        GuideStep.FillRequests,
        GuideStep.Hire,
        GuideStep.Travel,
    ];
    const titles = steps.map(
        (step) => readGoalWords(step, FarmItem.Wheat).title,
    );
    expect(titles).toEqual([
        "Plant wheat",
        "Harvest the wheat",
        "Sell your wheat",
        "Gather wood and stone",
        "Build the mill",
        "Grind flour",
        "Build the bakery",
        "Bake bread",
        "Win the neighbours' trust",
        "Hire Hazel",
        "Take the road",
    ]);
    expect(readGoalWords(GuideStep.BuildMill, FarmItem.Wheat).gain).toBe(
        "Flour, for bread at 20 a loaf",
    );
});

it("names each act in the one word its press plate and the dog use", () => {
    const step = (at: PlateStep) => readGoalWords(at, FarmItem.Wheat);
    const lesson = (moment: GuideMoment) =>
        readMomentWords(moment, FarmItem.Carrot);
    expect(step(GuideStep.FellOaks).title).toBe("Chop 2 oaks");
    expect(step(GuideStep.CutVein).title).toBe(
        "Open the gallery and mine the vein",
    );
    expect(lesson(GuideMoment.Woodlot).gain).toBe(
        "Plant a seed, chop the tree it grows",
    );
    expect(lesson(GuideMoment.AnotherCrop).gain).toBe(
        "Choose it at the stake, and Rowan plants it",
    );
    expect(step(GuideStep.LoadShip).gain).toBe(lesson(GuideMoment.Ship).gain);
    expect(step(GuideStep.LoadShip).gain).toBe(readShipOrderWords().gain);
    expect(step(GuideStep.OpenHill).gain).toBe(lesson(GuideMoment.Hill).gain);
});

it("names no map the player cannot reach yet as still to come", () => {
    expect(readMomentWords(GuideMoment.Smith, FarmItem.Wheat).gain).toBe(
        "His forge waits for ore from the mine",
    );
    expect(readMomentWords(GuideMoment.Home, FarmItem.Wheat).gain).toBe(
        "A free bed in the village, once repaired",
    );
});

it("says what fills the trust's count beside it", () => {
    expect(readGoalWords(GuideStep.FillRequests, FarmItem.Wheat)).toEqual({
        title: "Win the neighbours' trust",
        gain: "Hazel moves in and runs the farm",
        note: "Fill the board's requests",
    });
});

/** A farm whose mill and bakery both stand. */
const built = { isMillBuilt: true, isBakeryBuilt: true };

it("shows the farm's chapter from the first sale, a pip filled as the last of its steps ends", () => {
    const done = (step: GuideStep) =>
        readGoalChapter(step, built)?.pips.filter(Boolean).length ?? null;
    expect(done(GuideStep.Sow)).toBeNull();
    expect(done(GuideStep.Harvest)).toBeNull();
    expect(done(GuideStep.Sell)).toBeNull();
    expect(done(GuideStep.Gather)).toBe(1);
    expect(done(GuideStep.BuildMill)).toBe(1);
    //  A building's pip fills as it stands, before its first batch.
    expect(done(GuideStep.Grind)).toBe(2);
    expect(done(GuideStep.BuildBakery)).toBe(2);
    expect(done(GuideStep.Bake)).toBe(3);
    expect(done(GuideStep.FillRequests)).toBe(3);
    expect(done(GuideStep.Hire)).toBe(4);
    expect(done(GuideStep.Travel)).toBe(4);
    expect(readGoalChapter(GuideStep.Gather, built)).toEqual({
        title: "Get the farm running",
        pips: [true, false, false, false, false],
    });
});

it("leaves a workshop's pip empty where Hazel moved in before it stood", () => {
    const pips = (isMillBuilt: boolean, isBakeryBuilt: boolean) =>
        readGoalChapter(GuideStep.Hire, { isMillBuilt, isBakeryBuilt })?.pips;
    expect(pips(false, false)).toEqual([true, false, false, true, false]);
    expect(pips(true, false)).toEqual([true, true, false, true, false]);
    expect(pips(false, true)).toEqual([true, false, true, true, false]);
});

it("names the village's steps as the objective page's table does, each house before its hire and the bakery before Elsie's house", () => {
    const village = guideSteps.slice(
        guideSteps.indexOf(GuideStep.MeetElder),
        guideSteps.indexOf(GuideStep.FillOrder) + 1,
    ) as PlateStep[];
    expect(
        village.map((step) => readGoalWords(step, FarmItem.Wheat).title),
    ).toEqual([
        "Meet the elder",
        "Repair the house by the board",
        "Hire Rowan",
        "Repair the house by the woodlot",
        "Hire Alder",
        "Build the village bakery",
        "Repair the house by the well",
        "Hire Elsie",
        "Repair the house by the road",
        "Hire Tobin",
        "Let the cart run",
        "Fill the pastry order",
    ]);
});

it("names the woodlot as what Alder's hire buys while it stands shut", () => {
    const words = (buyingWoodlot: boolean) =>
        readGoalWords(GuideStep.HireWoodcutter, FarmItem.Wheat, {
            buyingWoodlot,
        }).title;
    expect(words(true)).toBe("Buy the woodlot");
    expect(words(false)).toBe("Hire Alder");
});

it("shows the village's chapter from the elder's walk, a pip filled as the last of its steps ends", () => {
    const done = (step: GuideStep) =>
        readGoalChapter(step, built)?.pips.filter(Boolean).length ?? null;
    expect(done(GuideStep.MeetElder)).toBe(0);
    expect(done(GuideStep.HireFarmhand)).toBe(0);
    expect(done(GuideStep.RepairWoodcutter)).toBe(1);
    expect(done(GuideStep.HireWoodcutter)).toBe(1);
    expect(done(GuideStep.BuildVillageBakery)).toBe(2);
    expect(done(GuideStep.RepairBaker)).toBe(3);
    expect(done(GuideStep.HireBaker)).toBe(3);
    expect(done(GuideStep.RepairCartDriver)).toBe(4);
    expect(done(GuideStep.HireCartDriver)).toBe(4);
    expect(done(GuideStep.CartRun)).toBe(4);
    expect(done(GuideStep.FillOrder)).toBe(5);
    //  The order filled opens the road: every pip full on the walk there.
    expect(done(GuideStep.TravelHarbour)).toBe(6);
    expect(readGoalChapter(GuideStep.RepairBaker, built)).toEqual({
        title: "Get the village running",
        pips: [true, true, true, false, false, false],
    });
});

it("names the harbour's steps as the objective page's table does, each hill house before its hire", () => {
    const harbour = guideSteps.slice(
        guideSteps.indexOf(GuideStep.MeetHarbour),
        guideSteps.indexOf(GuideStep.ShipOnItsOwn) + 1,
    ) as PlateStep[];
    expect(
        harbour.map((step) => readGoalWords(step, FarmItem.Wheat).title),
    ).toEqual([
        `Meet the harbour${softHyphen}master`,
        "Build the quay",
        "Load the first ship",
        "Open the hill",
        "Repair a house on the hill",
        "Hire Posy",
        "Repair a house on the hill",
        "Hire Corin",
        "Repair a house on the hill",
        "Build the craft street",
        "Let Corin load a ship",
    ]);
    expect(readGoalWords(GuideStep.BestOrder, FarmItem.Wheat).title).toBe(
        "Visit the market",
    );
});

it("shows the harbour's chapter from Merrow's walk, every pip full on the walk up the mine's road", () => {
    const done = (step: GuideStep) =>
        readGoalChapter(step, built)?.pips.filter(Boolean).length ?? null;
    expect(done(GuideStep.MeetHarbour)).toBe(0);
    expect(done(GuideStep.LoadShip)).toBe(1);
    expect(done(GuideStep.OpenHill)).toBe(2);
    expect(done(GuideStep.RepairStallkeeper)).toBe(3);
    expect(done(GuideStep.RepairCarter)).toBe(3);
    expect(done(GuideStep.BuildCraftStreet)).toBe(4);
    expect(done(GuideStep.ShipOnItsOwn)).toBe(5);
    expect(readGoalChapter(GuideStep.TravelMine, built)).toEqual({
        title: "Get the harbour running",
        pips: [true, true, true, true, true, true],
    });
});

it("words the harbour's special requests by their coins alone, and the ship's order by what it still pays", () => {
    const [special] = harbourRequests;
    if (!special) throw new Error("no harbour request");
    expect(readRequestWords(special).gain).toBe(`${special.coins} coins`);
    expect(readShipOrderWords(120).title).toBe("Load the ship's order");
});

it("names the map of an order shown away from it", () => {
    const [special] = harbourRequests;
    if (!special) throw new Error("no harbour request");
    expect(readRequestWords(special, "harbour").title).toBe(
        `Fill ${special.giver}'s harbour request`,
    );
    expect(readShipOrderWords(120, "harbour").title).toBe(
        "Load the harbour's ship",
    );
});

it("draws no chapter once the guide is done", () => {
    expect(readGoalChapter(GuideStep.Done, built)).toBeNull();
});

it("words a pinned request as the step while the board rests: who asks, and what it pays", () => {
    const request = farmRequestsByName.get("porridge-wheat");
    if (!request) throw new Error("no porridge-wheat request");
    expect(readRequestWords(request)).toEqual({
        title: "Fill Marigold's request",
        gain: "22 coins and 1 trust",
    });
});

it("names each pip as a step to do, and unticks Elsie's once she ends her job", () => {
    const village = goalChapters.find(({ map }) => map === FarmMap.Village);
    if (!village) throw new Error("the plate has no village chapter");
    expect(village.pips.map(readPipName)).toEqual([
        "Hire Rowan",
        "Hire Alder",
        "Build the village bakery",
        "Hire Elsie",
        "Let the cart run",
        "Fill the pastry order",
    ]);
    const atOrder = (isBakeryStaffed: boolean) =>
        readChapterPips(village, GuideStep.FillOrder, {
            ...built,
            isBakeryStaffed,
        });
    expect(atOrder(true)).toEqual([true, true, true, true, true, false]);
    expect(atOrder(false)).toEqual([true, true, true, false, true, false]);
    //  The plate rewinds to Elsie's hire, and the cart's saved run stays.
    expect(
        readChapterPips(village, GuideStep.HireBaker, {
            ...built,
            isCartRunComplete: true,
        }),
    ).toEqual([true, true, true, false, true, false]);
});

it("keeps on a phone the second line of a lesson that says what to do, and of a goal that waits", () => {
    const lessons = [GuideMoment.Plate, GuideMoment.Barn, GuideMoment.Book];
    expect(
        lessons.map((moment) => {
            const { gain, isGainKept = false } = readMomentWords(
                moment,
                FarmItem.Wheat,
            );
            return [gain, isGainKept];
        }),
    ).toEqual([
        ["Press it for the road ahead", true],
        ["Eggs and milk at dawn", true],
        ["Why the farm needs a mill", false],
    ]);
    const hire = { name: "Hire Alder", isDone: false, isLedElsewhere: true };
    expect([
        readPlateGain(null, "Flour is being made", "Flour for bread"),
        readPlateGain(hire, null, "A woodcutter"),
        readPlateGain({ ...hire, isDone: true }, null, "A woodcutter"),
        readPlateGain(null, null, "Flour for bread"),
    ]).toEqual([
        { gain: "Flour is being made", isGainKept: true },
        { gain: "Then hire Alder", isGainKept: true },
        { gain: "Done", isGainKept: false },
        { gain: "Flour for bread", isGainKept: false },
    ]);
});
