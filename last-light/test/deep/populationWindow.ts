import { expect } from "vitest";
import { measureLength, type Entity } from "@spawnite/engine/core";
import { readCellCentre, wakeReach } from "../../src/deep/population";
import { Band, bandStarts } from "../../src/gathering/bands";
import { pastLine } from "../pastLine";
import { openDeepNight } from "./nightScene";
import {
    ceilingOf,
    daySecond,
    degreesFor,
    readCellsInReach,
    readFeet,
    readStandingCells,
    walkDegrees,
} from "./ceilingScene";

/** Each group meets a camp for at least half the sampled window. */
export async function expectCampCoverage(windowSeconds: number) {
    //  A ceiling the crowd alone passes: the forest edge's band 3
    //  holds 66 cells, too few for the game's own to bind.
    const budget = ceilingOf(Band.Third, 20);
    const scene = await openDeepNight({
        second: daySecond,
        map: "forest-edge",
        budget,
    });
    //  Band 3's middle, which the forest edge's square holds from
    //  200 to 310 degrees round the Pine: the walks' 225 less 25,
    //  to 85 more.
    const depth = (bandStarts[Band.Third] + bandStarts[Band.Fourth]) / 2;
    const along = (metres: number) => degreesFor(metres, depth);
    const join = (name: string, degrees: number) => {
        const at = pastLine(walkDegrees + degrees, depth);
        return scene.join(name, at.x, at.z).character;
    };
    //  The crowd first, the worst case for whoever comes after:
    //  twenty 15 m apart along the band.
    const crowd = Array.from({ length: 20 }, (_, index) =>
        join(`crowd${index}`, -20 + along(15 * index)),
    );
    scene.step(3);
    const woken = new Set<number>();
    for (const member of crowd)
        for (const cell of readCellsInReach(readFeet(member), Band.Third))
            woken.add(cell);
    expect(woken.size).toBeGreaterThan(budget.ceilings[Band.Third]);
    const party = (name: string, degrees: number) =>
        Array.from({ length: 3 }, (_, index) =>
            join(`${name}${index}`, degrees + along(5 * index)),
        );
    const groups: Record<string, Entity[]> = {
        crowd,
        nearParty: party("near", 45),
        farParty: party("far", 70),
        solo: [join("solo", 85)],
    };
    const met = new Map<string, number>();
    for (let second = 0; second < windowSeconds; second++) {
        //  The solo walks along the band toward the crowd.
        const solo = pastLine(walkDegrees + 85 - along(5 * second), depth);
        scene.moveTo(groups.solo[0], solo.x, solo.z);
        scene.step(1);
        const standing = readStandingCells(scene, Band.Third);
        for (const [name, members] of Object.entries(groups)) {
            const meets = standing.some((cell) => {
                const centre = readCellCentre(cell);
                return members.some((member) => {
                    const feet = readFeet(member);
                    return (
                        measureLength(centre.x - feet.x, centre.z - feet.z) <=
                        wakeReach
                    );
                });
            });
            if (meets) met.set(name, (met.get(name) ?? 0) + 1);
        }
    }
    //  Each meets camps for most of the window.
    expect(Object.fromEntries(met)).toEqual({
        crowd: expect.any(Number),
        nearParty: expect.any(Number),
        farParty: expect.any(Number),
        solo: expect.any(Number),
    });
    for (const [name, seconds] of met)
        expect(seconds, name).toBeGreaterThanOrEqual(windowSeconds / 2);
}
