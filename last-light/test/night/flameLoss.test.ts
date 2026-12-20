// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    destroy,
    requireAuthority,
    readUnixSeconds,
    spawn,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import {
    BiteKind,
    isBurstLoss,
    ownNight,
    putOutFlame,
    SiegeLoss,
    SiegeRosterTrait,
    SiegeStage,
    SiegeTrait,
    spawnSealedRoster,
} from "../../src/night/siege";
import { spawnTestLantern } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight } from "./scene";

//  What a lost night records as its cause: the flame's only when the flame
//  went out, a runner's only when the burst itself finished it.

describe("a lost night's cause", () => {
    it.each([
        { name: "a burst that takes what was left", flame: 30, burst: 0.3 },
        { name: "a burst past what was left", flame: 20, burst: 0.34 },
        { name: "a burst to a float's remainder", flame: 33.3, burst: 0.333 },
    ])("is the runner's for $name", ({ flame, burst }) => {
        expect(
            isBurstLoss(
                { flame, fullFlame: 100 },
                { [BiteKind.Runner]: { count: 1, share: burst } },
            ),
        ).toBe(true);
    });

    it.each([
        { name: "no bite", bites: undefined },
        {
            name: "a burst that leaves flame another drain finishes",
            bites: {
                [BiteKind.Runner]: { count: 1, share: 0.2 },
                [BiteKind.Heavy]: { count: 1, share: 0.4 },
            },
        },
        {
            name: "bites with no burst",
            bites: { [BiteKind.Hunter]: { count: 1, share: 0.6 } },
        },
    ])("is the flame's for $name", ({ bites }) => {
        expect(isBurstLoss({ flame: 50, fullFlame: 100 }, bites)).toBe(false);
    });

    async function openHome(record: Parameters<typeof SiegeTrait>[0]) {
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 60,
        });
        const authority = requireAuthority(night.world);
        joinKeeper(night.world, { name: "ada" });
        const lantern = spawnTestLantern(night.world, {
            leader: "ada",
            planter: "ada",
            level: 2,
        });
        const siege = spawn(authority, {
            traits: [
                SiegeTrait({
                    lantern,
                    sealedRoster: spawnSealedRoster(authority, ["ada"]),
                    level: 2,
                    wave: 1,
                    waves: 3,
                    night: ownNight,
                    ...record,
                }),
                SiegeRosterTrait(),
            ],
        });
        return { night, authority, lantern, siege };
    }

    it(
        "leaves a night already ended as it ended",
        { timeout: 30_000 },
        async () => {
            const { night, siege } = await openHome({
                stage: SiegeStage.Held,
                flame: 50,
                endedAtSeconds: 1234,
                isSettled: true,
            });
            const before = { ...siege.get(SiegeTrait)! };
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) =>
                    putOutFlame(step, siege, {
                        bites: { [BiteKind.Runner]: { count: 1, share: 1 } },
                        isBurst: true,
                    }),
            );
            expect(siege.get(SiegeTrait)).toMatchObject({
                stage: SiegeStage.Held,
                flame: 50,
                endedAtSeconds: 1234,
                lostTo: SiegeLoss.None,
                bites: before.bites,
            });
        },
    );

    it.each([
        {
            name: "the runner's, where its burst alone took what was left",
            bites: { [BiteKind.Runner]: { count: 1, share: 0.5 } },
            lostTo: SiegeLoss.Runner,
        },
        {
            name: "the flame's, where a heavy's blow finished what a burst left",
            bites: {
                [BiteKind.Runner]: { count: 1, share: 0.3 },
                [BiteKind.Heavy]: { count: 1, share: 0.3 },
            },
            lostTo: SiegeLoss.Flame,
        },
    ])(
        "puts a running night's flame out as $name",
        { timeout: 30_000 },
        async ({ bites, lostTo }) => {
            const { night, siege } = await openHome({
                stage: SiegeStage.Wave,
                flame: 50,
                fullFlame: 100,
            });
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => putOutFlame(step, siege, { bites }),
            );
            expect(siege.get(SiegeTrait)).toMatchObject({
                stage: SiegeStage.Lost,
                flame: 0,
                lowestFlame: 0,
                lostTo,
            });
        },
    );

    it(
        "names no flame for a home whose lantern is gone with flame left",
        { timeout: 30_000 },
        async () => {
            const { night, authority, lantern, siege } = await openHome({
                stage: SiegeStage.Wave,
                flame: 60,
            });
            night.step(1 / 60);
            destroy(authority, lantern);
            night.step(1 / 60);
            const record = siege.get(SiegeTrait);
            expect(record?.stage).toBe(SiegeStage.Lost);
            expect(record?.endedAtSeconds).toBeGreaterThan(0);
            expect(record?.endedAtSeconds).toBeLessThanOrEqual(
                readUnixSeconds(night.world),
            );
            expect(record?.lostTo).toBe(SiegeLoss.None);
        },
    );

    it(
        "names the flame for a home whose flame is spent",
        { timeout: 30_000 },
        async () => {
            const { night, siege } = await openHome({
                stage: SiegeStage.Wave,
                flame: 0,
            });
            night.step(1 / 60);
            expect(siege.get(SiegeTrait)).toMatchObject({
                stage: SiegeStage.Lost,
                lostTo: SiegeLoss.Flame,
            });
        },
    );
});
