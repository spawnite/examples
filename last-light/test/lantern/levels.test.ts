// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority } from "@spawnite/engine/core";
import {
    it,
    readHeldEvents,
    setUnixSeconds,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    LanternTrait,
    readLanternLight,
    readTankSeconds,
    type LanternLevel,
} from "../../src/lantern/lantern";
import {
    countHeldNight,
    grantSpark,
    LanternRaisedEvent,
    raiseLevel,
    RaiseRefusal,
} from "../../src/lantern/levels";
import { findSparkFor, Spark, spendSpark } from "../../src/lantern/sparks";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import { GroupTrait } from "../../src/group/group";

const { plugins } = game;
const day = 86_400;
/** An evening: 19:00 UTC on a day. */
const evening = 1_800_000_000 - (1_800_000_000 % day) + 19 * 3_600;

function plant(
    createTestWorld: CreateTestWorld,
    level: LanternLevel,
    sparks: Spark[] = [],
) {
    const made = createTestWorld({ plugins });
    setUnixSeconds(made.world, evening);
    const lantern = spawnTestLantern(made.world, {
        level,
        sparks,
        emptyAtSeconds: evening + readTankSeconds(level),
        planter: "ada",
    });
    return { ...made, lantern };
}

it("rises a level a held rising night, with no wait between rises at any level", ({
    createTestWorld,
}) => {
    const { world, lantern } = plant(createTestWorld, 1, [
        Spark.BandOne,
        Spark.BandOne,
        Spark.BandTwo,
    ]);
    const raise = () =>
        raiseLevel(requireAuthority(world), lantern, ["ada"], evening);
    //  Five rises in one evening: no clock gates a rise (B-01).
    expect([raise(), raise(), raise(), raise(), raise()]).toEqual([
        { level: 2 },
        { level: 3 },
        { level: 4 },
        { level: 5 },
        { level: 6 },
    ]);
    const readGroup = () => readTestGroup(lantern).get(GroupTrait);
    //  The rise to 4 spent the first band-1 spark; 2, 3, 5 and 6 spend
    //  none.
    expect(readGroup()?.sparks).toEqual([Spark.BandOne, Spark.BandTwo]);
    expect(readGroup()?.heldNights).toBe(5);
    expect(
        readHeldEvents(world, LanternRaisedEvent, { entity: lantern }).map(
            (record) => record.level,
        ),
    ).toEqual([2, 3, 4, 5, 6]);
});

it.for([
    ["keeps a saved tank fuller than the new level's", 160 * 3600, 160 * 3600],
    ["fills a tank lower than the new level's", 3600, readTankSeconds(7)],
] as const)(
    "%s on a rise",
    ([, fuelSeconds, leftSeconds], { createTestWorld }) => {
        const { world } = createTestWorld({ plugins });
        setUnixSeconds(world, evening);
        const lantern = spawnTestLantern(world, {
            level: 6,
            sparks: [Spark.BandTwo],
            emptyAtSeconds: evening + fuelSeconds,
            planter: "ada",
        });
        raiseLevel(requireAuthority(world), lantern, ["ada"], evening);
        expect(lantern.get(LanternTrait)?.emptyAtSeconds).toBe(
            evening + leftSeconds,
        );
    },
);

it("fills the tank to the new level's full tank on a rise, however little it held", ({
    createTestWorld,
}) => {
    const { world, lantern } = plant(createTestWorld, 2);
    //  An hour of fuel left of level 2's 12 h.
    const now = evening + readTankSeconds(2) - 3_600;
    setUnixSeconds(world, now);
    expect(readLanternLight(world, lantern)?.fuelSeconds).toBe(3_600);
    raiseLevel(requireAuthority(world), lantern, ["ada"], now);
    expect(lantern.get(LanternTrait)!.emptyAtSeconds).toBe(
        now + readTankSeconds(3),
    );
    expect(readLanternLight(world, lantern)).toMatchObject({
        level: 3,
        fuelSeconds: readTankSeconds(3),
    });
});

it("spends the shallowest spark that serves, and an any spark last", ({
    createTestWorld,
}) => {
    const { world, lantern } = plant(createTestWorld, 3, [
        Spark.Any,
        Spark.BandThree,
        Spark.BandOne,
    ]);
    raiseLevel(requireAuthority(world), lantern, ["ada"], evening);
    expect(readTestGroup(lantern).get(GroupTrait)?.sparks).toEqual([
        Spark.Any,
        Spark.BandThree,
    ]);
});

it("raises 12 on the heart's band-4 spark alone, never the Pine's any spark", () => {
    expect(findSparkFor([Spark.Any], 12)).toBeNull();
    expect(findSparkFor([Spark.Any], 10)).toBe(Spark.Any);
    expect(findSparkFor([Spark.Any, Spark.BandFour], 12)).toBe(Spark.BandFour);
    expect(spendSpark([Spark.Any, Spark.BandFour], 12)).toEqual([Spark.Any]);
});

it("spends a spark only on the rises to 4, 7, 10 and 12, and keeps a band-1 spark past 4", ({
    createTestWorld,
}) => {
    const { world, lantern } = plant(createTestWorld, 4, [
        Spark.BandOne,
        Spark.BandTwo,
    ]);
    raiseLevel(requireAuthority(world), lantern, ["ada"], evening);
    raiseLevel(requireAuthority(world), lantern, ["ada"], evening);
    expect(readTestGroup(lantern).get(GroupTrait)?.sparks).toEqual([
        Spark.BandOne,
        Spark.BandTwo,
    ]);
    raiseLevel(requireAuthority(world), lantern, ["ada"], evening);
    expect(readTestGroup(lantern).get(GroupTrait)).toMatchObject({
        level: 7,
        sparks: [Spark.BandOne],
    });
});

it("counts a held repeat night and its defenders, and raises nothing", ({
    createTestWorld,
}) => {
    const { world, lantern } = plant(createTestWorld, 5, [Spark.BandTwo]);
    countHeldNight(requireAuthority(world), lantern, ["ada", "bo"]);
    const record = readTestGroup(lantern).get(GroupTrait);
    expect(record).toMatchObject({
        level: 5,
        heldNights: 1,
        sparks: [Spark.BandTwo],
    });
    expect(
        readHeldEvents(world, LanternRaisedEvent, { entity: lantern }),
    ).toEqual([]);
});

it("gives a group a spark, kept beside the ones it holds", ({
    createTestWorld,
}) => {
    const { world, lantern } = plant(createTestWorld, 3, [Spark.BandOne]);
    grantSpark(requireAuthority(world), readTestGroup(lantern), Spark.Any);
    expect(readTestGroup(lantern).get(GroupTrait)?.sparks).toEqual([
        Spark.BandOne,
        Spark.Any,
    ]);
});

it("stops at the top level", ({ createTestWorld }) => {
    const { world, lantern } = plant(createTestWorld, 12);
    expect(
        raiseLevel(requireAuthority(world), lantern, ["ada"], evening),
    ).toEqual({
        refusal: RaiseRefusal.TopLevel,
    });
});

it("passes the night's roster on to the night's rewards", ({
    createTestWorld,
}) => {
    const { world, lantern } = plant(createTestWorld, 5);
    raiseLevel(requireAuthority(world), lantern, ["ada", "bo", "cy"], evening);
    expect(
        readHeldEvents(world, LanternRaisedEvent, { entity: lantern }).map(
            (record) => record.roster,
        ),
    ).toEqual([["ada", "bo", "cy"]]);
});
