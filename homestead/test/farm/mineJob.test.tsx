// @vitest-environment node
import { createDevtoolsActionContext } from "@spawnite/engine/testing";
import {
    addOrSetTrait,
    findTimeOfDay,
    hasTrait,
    InactiveTrait,
    removeTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { describe, expect, vi } from "vitest";
import { playtestActions } from "../../src/devtools/playtestActions";
import {
    findGuideTarget,
    findGuideWaypoint,
    findPictureWaypoint,
    GuideStep,
    GuideTrait,
    readHireBackHour,
    readShownGuideStep,
} from "../../src/farm/guide";
import { readGoalWords, readWorldChapter } from "../../src/farm/goalPlate";
import { readDogLine } from "../../src/farm/dogLines";
import { FarmItem } from "../../src/farm/items";
import { formatHour } from "../../src/farm/HarbourQuay";
import { setClock } from "./harbourYard";
import { ForgedTrait, ForgeTool } from "../../src/farm/forged";
import { readKeptMap, writeKeptMap } from "../../src/farm/keptLand";
import { workingsSpots } from "../../src/maps/mineInsidePlaces";
import { FarmMap } from "../../src/farm/maps";
import { JobTrait } from "../../src/farm/jobs";
import { isMinerHired, MineMilestoneTrait } from "../../src/farm/mine";
import { mouthRules } from "../../src/farm/mineDoors";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import {
    it,
    openMap,
    openResumedFarm,
    readRecord,
    shakeWith,
    standAt,
} from "./farmyard";
import { findIsla, tunnelPosition, openPreparedWorkings } from "./minerYard";

describe("Isla's hire", () => {
    it("gives her the job at a handshake by her cart, where the guide's step leads, and marks the chapter's fifth milestone", async ({
        scene,
    }) => {
        const yard = await openPreparedWorkings(scene);
        const { world } = yard.farm;
        const isla = findIsla(yard);
        setTrait(requireAuthority(world), world, GuideTrait, {
            step: GuideStep.HireMiner,
        });
        stepSeconds(yard.farm, 0.2);
        expect(findGuideTarget(world)).toBe(isla);
        expect(isMinerHired(world)).toBe(false);
        await shakeWith(yard, isla, tunnelPosition);
        expect(isla.has(JobTrait)).toBe(true);
        expect(isMinerHired(world)).toBe(true);
    });

    it("waits on her while she is home for the night, the plate naming her first hour, and leads to her again once she is back", async ({
        scene,
    }) => {
        const yard = await openPreparedWorkings(scene);
        const { world } = yard.farm;
        setTrait(requireAuthority(world), world, MineMilestoneTrait, {
            isMouthSeamMined: true,
            firstSeams: { [MineRoom.Workings]: workingsSpots.northCopper.id },
            isDriftCrossed: true,
        });
        setTrait(requireAuthority(world), world, GuideTrait, {
            step: GuideStep.HireMiner,
        });
        await standAt(yard, tunnelPosition);
        const readTitle = () => {
            const backAt = readHireBackHour(world, GuideStep.HireMiner);
            return readGoalWords(GuideStep.HireMiner, FarmItem.Wheat, {
                hireBackAt:
                    backAt === undefined ? undefined : formatHour(backAt),
            }).title;
        };

        //  The plate names her hour exactly while the marker has lost her,
        //  read a second at a time through her evening, night and morning.
        const isAway = () => hasTrait(findIsla(yard), InactiveTrait);
        const readHour = () => findTimeOfDay(world) ?? NaN;
        const expectLeading = () => {
            expect(findGuideTarget(world)).toBe(findIsla(yard));
            expect(findGuideWaypoint(world)?.isWaiting).toBeFalsy();
            expect(readTitle()).toBe("Hire Isla as the miner");
        };
        const stepSecondsUntil = (
            isDone: () => boolean,
            maxSeconds: number,
        ) => {
            for (
                let second = 0;
                second < maxSeconds && !isDone();
                second += 1
            ) {
                stepSeconds(yard.farm, 1);
                if (!isDone()) expectLeading();
            }
            expect(isDone()).toBe(true);
        };
        setClock(yard, 2, 20.5);
        stepSeconds(yard.farm, 1);
        expectLeading();
        stepSecondsUntil(isAway, 300);

        expect(findGuideWaypoint(world)).toMatchObject({
            entity: findIsla(yard),
            isWaiting: true,
        });
        expect(findPictureWaypoint(world)).toBeUndefined();
        expect(readDogLine(world)).toBeNull();
        const backHour =
            readHireBackHour(world, GuideStep.HireMiner) ??
            expect.unreachable("no hour she is back");
        expect(readTitle()).toBe(`Hire Isla at ${formatHour(backHour)}`);

        //  Five minutes before her hour, then a second at a time to it.
        setClock(yard, 3, backHour - 5 / 60);
        stepSeconds(yard.farm, 1);
        for (let second = 0; second < 120 && isAway(); second += 1) {
            //  Named, the hour is not yet past while she is away.
            expect(readHireBackHour(world, GuideStep.HireMiner)).toBe(backHour);
            expect(findGuideWaypoint(world)?.isWaiting).toBe(true);
            stepSeconds(yard.farm, 1);
        }
        expect(isAway()).toBe(false);
        expect(readHour()).toBeGreaterThanOrEqual(6);
        expect(readHour()).toBeLessThanOrEqual(backHour);
        expectLeading();
    }, 60_000);

    it("marks the chapter's fifth milestone when the playtest's hire gives her the job, as her handshake does", async ({
        scene,
    }) => {
        const yard = await openPreparedWorkings(scene);
        const { world } = yard.farm;
        const hire = playtestActions.find(
            ({ name }) => name === "Hire the villagers",
        );
        if (!hire) throw new Error("no Hire the villagers action");
        await hire.run(
            createDevtoolsActionContext(world, {
                authority: requireAuthority(world),
                send: vi.fn(),
            }),
        );
        stepSeconds(yard.farm, 0.2);
        expect(findIsla(yard).has(JobTrait)).toBe(true);
        expect(isMinerHired(world)).toBe(true);
    });

    it("loads the chapter's fifth milestone from a save that kept her job and missed its mark", async ({
        scene,
    }) => {
        const yard = await openPreparedWorkings(scene);
        const { world } = yard.farm;
        //  Her job given with no handshake's event, as a held playtest's
        //  journal could write between the hire and the next step.
        addOrSetTrait(requireAuthority(world), findIsla(yard), JobTrait, {
            blocked: null,
            isClosingTried: false,
        });
        stepSeconds(yard.farm, 0.2);
        expect(isMinerHired(world)).toBe(false);

        const record = readRecord(yard.session);
        await yard.farm.unmount();
        const loaded = await openResumedFarm(scene, record);
        expect(isMinerHired(loaded.farm.world)).toBe(true);
        await loaded.farm.unmount();
    }, 60_000);

    it("leaves a working villager's job as it stands at a second playtest hire, and hires her again once it ends", async ({
        scene,
    }) => {
        const yard = await openPreparedWorkings(scene);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        const hire = playtestActions.find(
            ({ name }) => name === "Hire the villagers",
        );
        if (!hire) throw new Error("no Hire the villagers action");
        const isla = findIsla(yard);
        await hire.run(
            createDevtoolsActionContext(world, {
                authority,
                send: vi.fn(),
            }),
        );
        setTrait(authority, isla, JobTrait, { isClosingTried: true });
        await hire.run(
            createDevtoolsActionContext(world, {
                authority,
                send: vi.fn(),
            }),
        );
        expect(isla.get(JobTrait)?.isClosingTried).toBe(true);

        removeTrait(authority, isla, JobTrait);
        await hire.run(
            createDevtoolsActionContext(world, {
                authority,
                send: vi.fn(),
            }),
        );
        expect(isla.get(JobTrait)?.isClosingTried).toBe(false);
    });

    it("ends the chapter at her handshake when her hire is the last of its six, and keeps it ended through a save", async ({
        scene,
    }) => {
        const yard = await openPreparedWorkings(scene);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        openMap(yard, FarmMap.Mine);
        //  The other five met first: the ledge's mouth open on the kept
        //  mountainside, a tool forged, each room's milestone kept.
        const mountainside = readKeptMap(world, FarmMap.Mine);
        if (!mountainside) throw new Error("the mountainside keeps no land");
        writeKeptMap(authority, world, {
            map: FarmMap.Mine,
            part: {
                ...mountainside,
                mouths: {
                    ...mountainside.mouths,
                    [MineDoor.Ledge]:
                        mouthRules[MineDoor.Ledge]?.buildStages ?? 0,
                },
            },
        });
        setTrait(authority, world, ForgedTrait, { tools: [ForgeTool.Pickaxe] });
        setTrait(authority, world, MineMilestoneTrait, {
            isMouthSeamMined: true,
            firstSeams: { [MineRoom.Workings]: workingsSpots.northCopper.id },
            isDriftCrossed: true,
            isVeinCut: true,
        });
        setTrait(authority, world, GuideTrait, { step: GuideStep.HireMiner });
        stepSeconds(yard.farm, 0.2);
        expect(readShownGuideStep(world)).toBe(GuideStep.HireMiner);
        expect(readWorldChapter(world)?.pips).toEqual([
            true,
            true,
            true,
            true,
            false,
            true,
        ]);

        await shakeWith(yard, findIsla(yard), tunnelPosition);
        stepSeconds(yard.farm, 0.2);
        expect(readShownGuideStep(world)).toBe(GuideStep.BestOrder);
        expect(readWorldChapter(world)).toBeNull();

        const record = readRecord(yard.session);
        await yard.farm.unmount();
        const loaded = await openResumedFarm(scene, record);
        stepSeconds(loaded.farm, 0.5);
        expect(isMinerHired(loaded.farm.world)).toBe(true);
        expect(readShownGuideStep(loaded.farm.world)).toBe(GuideStep.BestOrder);
        expect(readWorldChapter(loaded.farm.world)).toBeNull();
        await loaded.farm.unmount();
    }, 60_000);
});
