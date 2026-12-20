// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pickCampsUnderBound } from "../../src/deep/population";
import { allotSiteRoom, type SiteAsk } from "../../src/landmarks/siteRoom";

//  Who stands under the room's bound on bodies: each waiting site's guards
//  or guardian, whole, in the order they first asked, and once one waits
//  every later one waits, so a small site never takes a larger one's room.

const ask = (key: string, bodies: number, since: number): SiteAsk => ({
    key,
    bodies,
    since,
});

describe("allotSiteRoom", () => {
    it.each([
        {
            row: "a 6-guard site waiting while 1- and 2-body sites wake behind it",
            free: 3,
            asks: [
                ask("guards:deep", 6, 10),
                ask("guardian:fort", 1, 11),
                ask("guards:camp", 2, 12),
            ],
            stands: [],
            reserve: 9,
        },
        {
            row: "a body freed inside the pass, which the 6-guard site at the head takes",
            free: 6,
            asks: [
                ask("guards:deep", 6, 10),
                ask("guardian:fort", 1, 11),
                ask("guards:camp", 2, 12),
            ],
            stands: ["guards:deep"],
            reserve: 3,
        },
        {
            row: "a fort whose watch stands while its guardian waits",
            free: 0,
            asks: [ask("guardian:fort", 1, 10)],
            stands: [],
            reserve: 1,
        },
        {
            row: "the last player leaving a waiting site, whose ask goes",
            free: 3,
            asks: [ask("guardian:fort", 1, 11), ask("guards:camp", 2, 12)],
            stands: ["guardian:fort", "guards:camp"],
            reserve: 0,
        },
        {
            row: "a full room at 100 players",
            free: 0,
            asks: Array.from({ length: 16 }, (_, index) =>
                ask(`guards:site-${index}`, 3, index),
            ),
            stands: [],
            reserve: 48,
        },
        {
            row: "asks out of order, read by when each first asked, a tie in the order asked",
            free: 3,
            asks: [
                ask("guards:b", 2, 12),
                ask("guards:c", 2, 11),
                ask("guardian:a", 1, 11),
            ],
            stands: ["guards:c", "guardian:a"],
            reserve: 2,
        },
    ])("$row", ({ free, asks, stands, reserve }) => {
        const allotment = allotSiteRoom(free, asks);
        expect(allotment.stands).toEqual(stands);
        expect(allotment.reserve).toBe(reserve);
        expect([...allotment.stands, ...allotment.waits].sort()).toEqual(
            asks.map((each) => each.key).sort(),
        );
    });
});

describe("allotSiteRoom's head", () => {
    it("never waits while the free bodies cover its ask, whatever waits behind it", () => {
        //  Every free count to 8 against queues of one to three asks of 1
        //  to 7 bodies, the head the one first asked.
        const sizes = [1, 2, 3, 4, 5, 6, 7];
        let cases = 0;
        for (let free = 0; free <= 8; free++)
            for (const head of sizes)
                for (const second of [0, ...sizes])
                    for (const third of [0, ...sizes]) {
                        const asks = [ask("guards:head", head, 1)];
                        if (second > 0)
                            asks.push(ask("guards:second", second, 2));
                        if (third > 0)
                            asks.push(ask("guardian:third", third, 3));
                        const { stands } = allotSiteRoom(
                            free,
                            [...asks].reverse(),
                        );
                        expect(stands.includes("guards:head")).toBe(
                            head <= free,
                        );
                        cases++;
                    }
        expect(cases).toBe(9 * 7 * 8 * 8);
    });
});

describe("pickCampsUnderBound", () => {
    const camp = (cell: number, bodies: number, rank: number) => ({
        cell,
        bodies,
        rank,
    });

    it.each([
        { row: "nothing short", short: 0, idle: [camp(1, 2, 5)], going: [] },
        {
            row: "the lowest rank first, until the bodies cover the shortfall",
            short: 3,
            idle: [camp(1, 2, 9), camp(2, 1, 3), camp(3, 2, 5)],
            going: [2, 3],
        },
        {
            row: "fewer where the idle camps run out",
            short: 9,
            idle: [camp(1, 2, 9), camp(2, 1, 3)],
            going: [2, 1],
        },
        { row: "no idle camp", short: 2, idle: [], going: [] },
        {
            row: "camps the ceiling already sends cover part of the shortfall",
            short: 3,
            leaving: 2,
            idle: [camp(1, 2, 9), camp(2, 1, 3), camp(3, 2, 5)],
            going: [2],
        },
        {
            row: "camps the ceiling already sends cover all of it",
            short: 3,
            leaving: 3,
            idle: [camp(1, 2, 9), camp(2, 1, 3)],
            going: [],
        },
        {
            row: "camps the ceiling already sends cover more than it",
            short: 2,
            leaving: 4,
            idle: [camp(1, 2, 9), camp(2, 1, 3)],
            going: [],
        },
    ])("$row", ({ short, idle, going, leaving = 0 }) => {
        expect(pickCampsUnderBound(short, idle, leaving)).toEqual(going);
    });
});
