// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    FlourStage,
    readFlourStage,
    type FlourStageOptions,
    type FlourStageResult,
} from "../../src/farm/returnFlour";
import { mill } from "../../src/farm/workshops";

/** Hazel's walks on the farm from her post, measured. */
const farmWalks = {
    toOvenSeconds: 4.9,
    toMillSeconds: 16.8,
    fromMillSeconds: 19.1,
};
const roundWalks = {
    toOvenSeconds: 5,
    toMillSeconds: 18,
    fromMillSeconds: 20,
};

/** The soonest she puts the flour in a free oven from `result`: she walks
 *  to the mill while its grind runs, and starts one herself for wheat. */
function readSoonestPutIn(
    { toOvenSeconds, toMillSeconds, fromMillSeconds }: FlourStageOptions,
    { stage, leftSeconds }: FlourStageResult,
) {
    if (stage === FlourStage.Bag) return toOvenSeconds;
    const collectSeconds =
        stage === FlourStage.Mill
            ? Math.max(toMillSeconds, leftSeconds)
            : toMillSeconds + mill.seconds;
    return collectSeconds + fromMillSeconds;
}

describe("the flour of Hazel's next bake after a return with the oven free", () => {
    it.for([
        {
            name: "her walk straight to the oven outlasts the put-in",
            walks: farmWalks,
            putInSeconds: 2.6,
            stage: FlourStage.Bag,
            leftSeconds: 0,
        },
        {
            name: "her walk straight to the oven ends at the put-in",
            walks: farmWalks,
            putInSeconds: farmWalks.toOvenSeconds,
            stage: FlourStage.Bag,
            leftSeconds: 0,
        },
        {
            name: "her walk by the mill outlasts the put-in, between two bakes with the meadow open",
            walks: farmWalks,
            putInSeconds: 24.7,
            stage: FlourStage.Mill,
            leftSeconds: 0,
        },
        {
            name: "her walk by the mill ends at the put-in",
            walks: farmWalks,
            putInSeconds: farmWalks.toMillSeconds + farmWalks.fromMillSeconds,
            stage: FlourStage.Mill,
            leftSeconds: 0,
        },
        {
            name: "the grind outlasts her walk to it, between two rounds on the home plot",
            walks: farmWalks,
            putInSeconds: 36.3,
            stage: FlourStage.Mill,
            leftSeconds: 17.2,
        },
        {
            name: "a whole grind outlasts her walk to it",
            walks: roundWalks,
            putInSeconds: mill.seconds + roundWalks.fromMillSeconds,
            stage: FlourStage.Mill,
            leftSeconds: mill.seconds,
        },
        {
            name: "the put-in waits past a whole grind",
            walks: roundWalks,
            putInSeconds: 50,
            stage: FlourStage.Wheat,
            leftSeconds: 0,
        },
    ])(
        "goes in no sooner than the run would where $name",
        ({ walks, putInSeconds, stage, leftSeconds }) => {
            const options = {
                ...walks,
                putInSeconds,
                ovenLeftSeconds: null,
                isMillTaken: false,
            };

            const result = readFlourStage(options);

            expect(result.stage).toBe(stage);
            expect(result.leftSeconds).toBeCloseTo(leftSeconds);
            expect(
                readSoonestPutIn(options, result) - putInSeconds,
            ).toBeGreaterThanOrEqual(-1e-9);
        },
    );
});

//  As wheat it would wait on a batch the player alone takes out.
describe("the flour Hazel had ground, after a return with the mill taking no batch of hers", () => {
    it.for([
        { name: "a put-in past a whole grind", putInSeconds: 600 },
        { name: "a put-in within her way by the mill", putInSeconds: 32.5 },
    ])("stays flour in her bag with $name", ({ putInSeconds }) => {
        const result = readFlourStage({
            ...farmWalks,
            putInSeconds,
            ovenLeftSeconds: null,
            isMillTaken: true,
        });

        expect(result).toEqual({ stage: FlourStage.Bag, leftSeconds: 0 });
    });
});

//  Each put-in and bake left is a return's in the meadow's round but the
//  home plot's, which has one bake.
describe("the flour of Hazel's next bake after a return with a bake in the oven", () => {
    it.for([
        {
            name: "a bake newly in",
            putInSeconds: 77.2,
            ovenLeftSeconds: 29.8,
            stage: FlourStage.Wheat,
            leftSeconds: 0,
        },
        //  Flour in her bag would go in as she takes the bake out, and wheat
        //  would send her to the mill before it.
        {
            name: "a bake ready for her and a put-in past a whole grind",
            putInSeconds: 43,
            ovenLeftSeconds: 0,
            stage: FlourStage.Mill,
            leftSeconds: mill.seconds,
        },
        {
            name: "a bake ready for her and a put-in nearly due",
            putInSeconds: 2.6,
            ovenLeftSeconds: 0,
            stage: FlourStage.Mill,
            leftSeconds: 0,
        },
        {
            name: "a put-in past a whole grind",
            putInSeconds: 56.2,
            ovenLeftSeconds: 8.8,
            stage: FlourStage.Mill,
            leftSeconds: mill.seconds,
        },
        {
            name: "a grind that outlasts the bake and her walk to it",
            putInSeconds: 37.1,
            ovenLeftSeconds: 8.8,
            stage: FlourStage.Mill,
            leftSeconds: 18,
        },
        {
            name: "her walk to the mill longer than the wait there",
            putInSeconds: 21.7,
            ovenLeftSeconds: 13.8,
            stage: FlourStage.Mill,
            leftSeconds: 13.8,
        },
        {
            name: "the next round's grind on the home plot",
            putInSeconds: 18.6,
            ovenLeftSeconds: 8.3,
            stage: FlourStage.Mill,
            leftSeconds: 8.3,
        },
    ])(
        "is ground no sooner than that bake is out with $name",
        ({ putInSeconds, ovenLeftSeconds, stage, leftSeconds }) => {
            const result = readFlourStage({
                ...farmWalks,
                putInSeconds,
                ovenLeftSeconds,
                isMillTaken: false,
            });

            expect(result.stage).toBe(stage);
            expect(result.leftSeconds).toBeCloseTo(leftSeconds);
            if (stage === FlourStage.Mill)
                expect(result.leftSeconds).toBeGreaterThanOrEqual(
                    ovenLeftSeconds,
                );
        },
    );
});
