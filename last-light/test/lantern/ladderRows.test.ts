// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Material, materialNames } from "../../src/gathering/resources";
import { benchUnlocks, BenchItem } from "../../src/lantern/bench";
import { readLightRadius, type LanternLevel } from "../../src/lantern/lantern";
import { readSparkNeed } from "../../src/lantern/needSources";
import {
    ladder,
    LadderRise,
    LadderStep,
    readLadderLevel,
} from "../../src/lantern/ladder";
import {
    LadderGift,
    LadderState,
    readLadderRows,
    unbuiltOpens,
} from "../../src/lantern/ladderRows";
import { readFullEmbers } from "../../src/pine/pay";

//  The ladder as a screen shows it: what each of the 12 levels asks and
//  gives, and its state for one home. The asks are the ladder's own rows,
//  so a price that moves there moves here.

//  Each gift as a card reads it: its name, then its number where it has one.
const readGiven = (level: number) =>
    readLadderRows(level)[level - 1].gives.map(({ name, figure }) =>
        figure === undefined ? name : `${name} ${figure}`,
    );

const tank = (level: LanternLevel) =>
    `Bigger tank ${readLadderLevel(level).tankHours} h`;
const pine = (level: number) => `Pine cache ${readFullEmbers(level)}+`;
const light = (level: LanternLevel) =>
    `Wider light ${Math.round(readLightRadius(level) * 10) / 10} m`;

//  Every line each level gives today, and never a promise of one the
//  build does not hold.
const given: Record<LanternLevel, readonly string[]> = {
    1: [
        light(1).replace("Wider light", "Lantern light"),
        tank(1).replace("Bigger tank", "Fuel tank"),
        "Floors and walls",
        "Pick",
        "Bandage",
    ],
    2: [
        light(2),
        "Chest",
        "Crafting table",
        "Door",
        "Roofs",
        "Small kiln",
        "Charcoal",
        "Charcoal revolver rounds",
        "Charcoal rifle rounds",
    ],
    3: [light(3), "Rifle", "Stairs", "Window wall"],
    4: [
        light(4),
        pine(4),
        "Crafting table, tier II",
        "Double-action revolver",
        "Garden bed",
        "Straight-pull rifle",
        "Iron",
        "Blackwood axe",
        "Blackwood pick",
    ],
    5: [light(5), "Larger chest", "Tonic"],
    6: [light(6), "Blackwood revolver", "Blackwood rifle", "Third heal slot"],
    7: [
        light(7),
        tank(7),
        pine(7),
        "Crafting table, tier III",
        "Large kiln",
        "Heartwood axe",
        "Heartwood pick",
        "Heart-charcoal",
        "Heart-charcoal revolver rounds",
        "Heart-charcoal rifle rounds",
    ],
    8: [light(8), tank(8), "Heartwood revolver"],
    9: [tank(9), "Heartwood rifle"],
    10: [tank(10), pine(10), "Fourth heal slot"],
    11: [tank(11), "Blackwood facing"],
    12: [tank(12)],
};

describe("the ladder's rows", () => {
    it("holds the 12 levels in order, whatever home reads them", () => {
        for (const home of [0, 1, 4, 12])
            expect(readLadderRows(home).map(({ level }) => level)).toEqual(
                ladder.map(({ level }) => level),
            );
    });

    it.each(ladder.map((row) => [row.level, row] as const))(
        "asks at level %i what the ladder's row does, in words",
        (level, row) => {
            const { asks } = readLadderRows(1)[level - 1];
            expect(asks.rise).toBe(row.rise);
            expect(
                asks.stake.map(({ material, count }) => [material, count]),
            ).toEqual(Object.entries(row.stake));
            for (const { material, name } of asks.stake)
                expect(name).toBe(
                    material === Material.Ember
                        ? "Embers"
                        : materialNames[material].displayName,
                );
            expect(asks.spark).toBe(
                row.sparkBand === 0 ? null : readSparkNeed(row.sparkBand),
            );
            expect(asks.sparkBand).toBe(row.sparkBand);
            //  Planting takes no night; every rise after it does.
            expect(asks.isNightHeld).toBe(row.rise !== LadderRise.Planting);
        },
    );

    it.each(ladder.map(({ level }) => level))(
        "gives at level %i every reward the build holds, and no other",
        (level) => {
            expect([...readGiven(level)].sort()).toEqual(
                [...given[level]].sort(),
            );
        },
    );

    it("names a light's radius to the tenth the lantern's window shows", () => {
        expect(readGiven(3)).toContain("Wider light 17.1 m");
        expect(readGiven(4)).toContain("Wider light 17.7 m");
    });

    it("gives what a level opens in the ladder's order, then what grows with it", () => {
        for (const { level, opens } of ladder) {
            const keys = readLadderRows(level)[level - 1].gives.map(
                ({ key }) => key,
            );
            const opened = keys.filter((key) =>
                opens.some((open) => open === key),
            );
            expect(opened).toEqual(
                opens.filter((open) => !unbuiltOpens.has(open)),
            );
            expect(keys.slice(0, opened.length)).toEqual(opened);
        }
    });

    it("leaves out what the build does not hold, and names each once", () => {
        expect([...unbuiltOpens].sort()).toEqual(
            [
                LadderStep.Flare,
                LadderStep.CoatOne,
                LadderStep.CoatTwo,
                LadderStep.CoatThree,
                LadderStep.WhiteFlame,
                BenchItem.FinishedClaim,
            ].sort(),
        );
    });

    it("says where each gift comes from, or what it grew from", () => {
        const details = new Map(
            readLadderRows(12).flatMap(({ level, gives }) =>
                gives.map(({ key, detail }) => [`${level} ${key}`, detail]),
            ),
        );
        expect(details.get(`2 ${LadderStep.Charcoal}`)).toBe(
            "Made at the kiln",
        );
        expect(details.get(`2 ${LadderStep.FirstChest}`)).toBe(
            "Built with the hammer",
        );
        expect(details.get(`3 ${BenchItem.SingleShotRifle}`)).toBe(
            "Made at your crafting table",
        );
        //  A window, the garden bed and the blackwood facing are home
        //  pieces, a door goes into a doorway, and the stairs open the
        //  second storey.
        expect(details.get(`2 ${LadderStep.Doors}`)).toBe(
            "Built into a doorway with the hammer",
        );
        for (const [level, step] of [
            [3, LadderStep.Windows],
            [4, LadderStep.GardenBed],
            [11, LadderStep.BlackwoodFacing],
        ] as const)
            expect(details.get(`${level} ${step}`), step).toBe(
                "Built with the hammer",
            );
        expect(details.get(`3 ${LadderStep.Stairs}`)).toBe(
            "Built with the hammer: a second storey",
        );
        //  A bandage is made anywhere, as the crafting pane says.
        expect(details.get(`1 ${BenchItem.Bandage}`)).toBe("Made anywhere");
        //  A refit names the gun it takes, as the bench does.
        expect(details.get(`9 ${BenchItem.HeartwoodRifle}`)).toBe(
            "Refits the blackwood rifle",
        );
        expect(details.get(`4 ${LadderGift.Light}`)).toBe("Up from 17.1 m");
        expect(details.get(`7 ${LadderGift.Tank}`)).toBe("Up from 72 h");
        //  Nothing below level 1 to grow from.
        expect(details.get(`1 ${LadderGift.Light}`)).toBeUndefined();
    });

    it("names a bench row as the bench does", () => {
        for (const { item, level, displayName } of benchUnlocks) {
            if (unbuiltOpens.has(item)) continue;
            const row = readLadderRows(level)[level - 1];
            expect(row.gives.find(({ key }) => key === item)?.name, item).toBe(
                displayName,
            );
        }
    });

    it.each([
        [0, 0, 1],
        [1, 1, 2],
        [4, 4, 5],
        [11, 11, 12],
        [12, 12, null],
    ] as const)(
        "reads a home at level %i as %i levels reached and level %s next",
        (home, reached, next) => {
            const rows = readLadderRows(home);
            for (const { level, state } of rows)
                expect(state, `level ${level}`).toBe(
                    level <= reached
                        ? LadderState.Reached
                        : level === next
                          ? LadderState.Next
                          : LadderState.Later,
                );
        },
    );
});
