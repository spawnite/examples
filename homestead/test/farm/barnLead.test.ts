// @vitest-environment node
import { expect, it } from "vitest";
import {
    BarnLead,
    barnRules,
    readBarnLead,
    WheatSource,
    type BarnLeadOptions,
} from "../../src/farm/barn";

//  Every combination of the facts the barn's lead weighs, each named by
//  the first row of `rules` that matches it, so no combination is left to
//  a caller.

const barns = {
    unfed: { fed: false, eggs: 0, milk: 0 },
    fed: { fed: true, eggs: 0, milk: 0 },
    laid: { fed: false, eggs: barnRules.eggs, milk: barnRules.milk },
};
const bags = [0, barnRules.feedWheat - 1, barnRules.feedWheat];
const yesNo = [true, false];

const rows: BarnLeadOptions[] = Object.values(barns).flatMap((barn) =>
    bags.flatMap((wheat) =>
        yesNo.flatMap((isLackHeld) =>
            Object.values(WheatSource).flatMap((wheatHere) =>
                yesNo.flatMap((isWheatAway) =>
                    yesNo.flatMap((isOnBarnMap) =>
                        yesNo.map((isBedOpen) => ({
                            barn,
                            wheat,
                            isLackHeld,
                            wheatHere,
                            isWheatAway,
                            isOnBarnMap,
                            isBedOpen,
                        })),
                    ),
                ),
            ),
        ),
    ),
);

const isLaid = ({ barn }: BarnLeadOptions) => barn.eggs + barn.milk > 0;
const isFeedHeld = ({ wheat }: BarnLeadOptions) => wheat >= barnRules.feedWheat;

/** The lead for each combination, the first row that matches it. */
const rules: [string, (row: BarnLeadOptions) => boolean, BarnLead][] = [
    [
        "the bag holding what the larder lacks, on the barn's map: the larder",
        (row) => row.isLackHeld && row.isOnBarnMap,
        BarnLead.Larder,
    ],
    [
        "the bag holding what the larder lacks, off it: the road to it",
        (row) => row.isLackHeld,
        BarnLead.BarnMap,
    ],
    [
        "a laid barn, on its map: the trough",
        (row) => isLaid(row) && row.isOnBarnMap,
        BarnLead.Trough,
    ],
    ["a laid barn, off its map: the road to it", isLaid, BarnLead.BarnMap],
    [
        "an unfed barn, the bag holding its feed, on its map: the trough",
        (row) => !row.barn.fed && isFeedHeld(row) && row.isOnBarnMap,
        BarnLead.Trough,
    ],
    [
        "an unfed barn, the bag holding its feed, off its map: the road to it",
        (row) => !row.barn.fed && isFeedHeld(row),
        BarnLead.BarnMap,
    ],
    [
        "an unfed barn short of feed, a crate or plot work here: the wheat",
        (row) =>
            !row.barn.fed &&
            (row.wheatHere === WheatSource.Crate ||
                row.wheatHere === WheatSource.Work),
        BarnLead.WheatSource,
    ],
    [
        "an unfed barn short of feed, wheat growing here: the wheat waited by",
        (row) => !row.barn.fed && row.wheatHere === WheatSource.Growing,
        BarnLead.WheatGrowing,
    ],
    [
        "an unfed barn short of feed, no wheat here, some across the road: the road",
        (row) => !row.barn.fed && row.isWheatAway,
        BarnLead.WheatAway,
    ],
    [
        "an unfed barn short of feed, no wheat anywhere, off its map: a wait where the player stands",
        (row) => !row.barn.fed && !row.isOnBarnMap,
        BarnLead.Stay,
    ],
    [
        "an unfed barn short of feed, no wheat anywhere, on its map: the barn at rest",
        (row) => !row.barn.fed,
        BarnLead.Rest,
    ],
    [
        "a fed barn with a bed open: the bed",
        (row) => row.isBedOpen,
        BarnLead.Bed,
    ],
    [
        "a fed barn with no bed open, on its map: the barn waited by",
        (row) => row.isOnBarnMap,
        BarnLead.Dawn,
    ],
    [
        "a fed barn with no bed open, off its map: the road to it",
        () => true,
        BarnLead.BarnMap,
    ],
];

const readRule = (row: BarnLeadOptions) =>
    rules.find(([, isMatch]) => isMatch(row));

it.each(rules)("leads %s", (name, _, lead) => {
    const matched = rows.filter((row) => readRule(row)?.[0] === name);
    expect(matched.length).toBeGreaterThan(0);
    for (const row of matched)
        expect({ row, lead: readBarnLead(row) }).toEqual({ row, lead });
});

it("names a lead for every combination of the facts", () => {
    expect(rows).toHaveLength(
        3 * bags.length * 2 * Object.values(WheatSource).length * 2 * 2 * 2,
    );
    expect(rows.filter((row) => !readRule(row))).toEqual([]);
});
