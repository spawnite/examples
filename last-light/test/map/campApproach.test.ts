// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findCampApproach, pickSiteCard } from "../../src/map/campApproach";
import { SiteState, type SiteStateEntry } from "../../src/landmarks/siteStates";
import {
    bandOneFort,
    burntCamps,
    guardWakeReach,
    landmarkSites,
    type BurntCampSite,
} from "../../src/landmarks/sites";

//  A camp is off the map, so a player nearing one with no guards up reads
//  why from the tracker, in the map card's own words.

const now = 1_800_000_000;

const near: BurntCampSite = {
    ...burntCamps[0],
    id: "near",
    name: "Near camp",
    middle: { x: 0, z: 0 },
};

const far: BurntCampSite = {
    ...burntCamps[1],
    id: "far",
    name: "Far camp",
    middle: { x: 100, z: 0 },
};

const entry = (
    site: string,
    state: SiteState,
    returnAtSeconds = -1,
): SiteStateEntry => ({ site, state, returnAtSeconds, guardianAtSeconds: -1 });

describe("findCampApproach", () => {
    it.each([
        [
            "waits under the bound",
            SiteState.PatrolReturning,
            -1,
            "Patrol returning",
        ],
        [
            "counts down to its guards",
            SiteState.Resetting,
            now + 150,
            "Guards back in 2:30",
        ],
        ["is in a fight", SiteState.Fight, -1, "In a fight: join it"],
    ])(
        "reads the map card's line for a camp that %s",
        (_, state, returnAt, line) => {
            const entries = [entry(near.id, state, returnAt)];
            expect(
                findCampApproach({
                    sites: [near],
                    entries,
                    at: { x: 70, z: 0 },
                    nowSeconds: now,
                }),
            ).toEqual({
                id: near.id,
                name: near.name,
                line,
                direction: "west",
            });
        },
    );

    it("names the camp's point of the compass from the player, north being -z", () => {
        const entries = [entry(near.id, SiteState.PatrolReturning)];
        const direction = (x: number, z: number) =>
            findCampApproach({
                sites: [near],
                entries,
                at: { x, z },
                nowSeconds: now,
            })?.direction;
        expect(direction(0, 10)).toBe("north");
        expect(direction(-10, 10)).toBe("north-east");
        expect(direction(0, -10)).toBe("south");
        expect(direction(10, -10)).toBe("south-west");
    });

    it("shows nothing at a ready camp, whose standing guards say so", () => {
        expect(
            findCampApproach({
                sites: [near],
                entries: [],
                at: { x: 10, z: 0 },
                nowSeconds: now,
            }),
        ).toBeNull();
    });

    it("shows a camp at its guards' wake reach and not a metre past it", () => {
        const entries = [entry(near.id, SiteState.PatrolReturning)];
        const at = (x: number) =>
            findCampApproach({
                sites: [near],
                entries,
                at: { x, z: 0 },
                nowSeconds: now,
            });
        expect(at(guardWakeReach)?.id).toBe(near.id);
        expect(at(guardWakeReach + 1)).toBeNull();
    });

    it("reads the nearest camp that is not ready, past a nearer ready one", () => {
        const entries = [entry(far.id, SiteState.PatrolReturning)];
        const at = { x: 40, z: 0 };
        expect(
            findCampApproach({
                sites: [near, far],
                entries,
                at,
                nowSeconds: now,
            })?.id,
        ).toBe(far.id);
        const both = [...entries, entry(near.id, SiteState.Fight)];
        expect(
            findCampApproach({
                sites: [far, near],
                entries: both,
                at,
                nowSeconds: now,
            })?.id,
        ).toBe(near.id);
    });

    it("leaves a fort, which the map shows, to the map", () => {
        const entries = [entry(bandOneFort.id, SiteState.PatrolReturning)];
        expect(
            findCampApproach({
                sites: [bandOneFort],
                entries,
                at: bandOneFort.middle,
                nowSeconds: now,
            }),
        ).toBeNull();
    });
});

describe("pickSiteCard where two camps' signal reaches meet", () => {
    const at = { x: -147.6, z: 670.6 };
    const pick = (entries: SiteStateEntry[], isInNight = false) =>
        pickSiteCard({
            sites: landmarkSites,
            entries,
            at,
            nowSeconds: now,
            isInNight,
        });

    it("puts the card on the camp that is not ready, so its line sits under its own action", () => {
        for (const id of ["camp-1-5", "camp-1-10"]) {
            const card = pick([entry(id, SiteState.PatrolReturning)]);
            expect(card.siteId).toBe(id);
            expect(card.approach?.id).toBe(id);
        }
    });

    it.each([
        [-148.6, "camp-1-10"],
        [-146.6, "camp-1-5"],
    ])("reads the nearer camp where both wait, at x %d", (x, id) => {
        const card = pickSiteCard({
            sites: landmarkSites,
            entries: [
                entry("camp-1-5", SiteState.PatrolReturning),
                entry("camp-1-10", SiteState.PatrolReturning),
            ],
            at: { x, z: 670.6 },
            nowSeconds: now,
            isInNight: false,
        });
        expect(card.siteId).toBe(id);
        expect(card.approach?.id).toBe(id);
    });

    it("names the direction of the camp its action is for, as the target changes under a player standing still", () => {
        const ready = pick([]);
        expect(ready.siteId).toBe("camp-1-5");
        expect(ready.siteDirection).not.toBeNull();
        const other = pick([entry("camp-1-10", SiteState.Resetting, now + 60)]);
        expect(other.siteId).toBe("camp-1-10");
        expect(other.siteDirection).not.toBeNull();
        expect(other.siteDirection).not.toBe(ready.siteDirection);
    });

    it("names no direction where one site of its name is in reach", () => {
        const lone = pickSiteCard({
            sites: [near],
            entries: [],
            at: { x: 10, z: 0 },
            nowSeconds: now,
            isInNight: false,
        });
        expect(lone).toEqual({
            siteId: near.id,
            siteDirection: null,
            approach: null,
        });
    });

    it("holds neither camp inside a home's ring during its night", () => {
        expect(pick([entry("camp-1-5", SiteState.Fight)], true)).toEqual({
            siteId: null,
            siteDirection: null,
            approach: null,
        });
    });
});
