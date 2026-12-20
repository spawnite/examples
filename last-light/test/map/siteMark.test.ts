// @vitest-environment node
import { describe, expect, it } from "vitest";
import { describeSiteMark, listSiteCardNotes } from "../../src/map/siteMark";
import { SiteState } from "../../src/landmarks/siteStates";
import {
    bandOneFort,
    burntCamps,
    pvpCache,
    roadPosts,
    sulfurWorkings,
} from "../../src/landmarks/sites";

//  A guarded site's state on the map, so a player never walks to an empty
//  yard: ready, in a fight and joinable, or resetting with its countdown,
//  and at a fort its guardian's countdown.

const now = 1_800_000_000;
const [camp] = burntCamps;

describe("describeSiteMark", () => {
    it("shows the cache's next arming when taken, then returns to ready", () => {
        expect(
            describeSiteMark(pvpCache, null, now + 25 * 60, now + 600),
        ).toMatchObject({
            state: "Cache arms in 5:00",
            tone: "dark",
        });
        expect(
            describeSiteMark(pvpCache, null, now + 30 * 60, now + 600),
        ).toMatchObject({
            state: "Ready",
        });
    });
    it("reads a site with no entry as ready, in the ink, amber being the lamp's", () => {
        expect(describeSiteMark(camp, null, now)).toEqual({
            state: "Ready",
            tone: "ink",
            notes: [],
        });
    });

    it("reads a fight as one to join", () => {
        expect(
            describeSiteMark(
                camp,
                {
                    site: camp.id,
                    state: SiteState.Fight,
                    returnAtSeconds: -1,
                    guardianAtSeconds: -1,
                },
                now,
            ),
        ).toEqual({
            state: "In a fight: join it",
            tone: "danger",
            notes: [],
        });
    });

    it("labels a working with a watch waiting for room", () => {
        const [working] = sulfurWorkings;
        expect(
            describeSiteMark(
                working,
                {
                    site: working.id,
                    state: SiteState.PatrolReturning,
                    returnAtSeconds: -1,
                    guardianAtSeconds: -1,
                },
                now,
            ),
        ).toEqual({ state: "Guards waiting", tone: "dark", notes: [] });
    });

    it("counts a reset down to its guards' return", () => {
        expect(
            describeSiteMark(
                camp,
                {
                    site: camp.id,
                    state: SiteState.Resetting,
                    returnAtSeconds: now + 72,
                    guardianAtSeconds: -1,
                },
                now,
            ),
        ).toEqual({
            state: "Guards back in 1:12",
            tone: "dark",
            notes: [],
        });
    });

    it("counts a fort's guardian down while it is down, and its fight before it", () => {
        const down = {
            site: bandOneFort.id,
            state: SiteState.Ready,
            returnAtSeconds: -1,
            guardianAtSeconds: now + 492,
        };
        expect(describeSiteMark(bandOneFort, down, now)).toEqual({
            state: "Guardian back in 8:12",
            tone: "dark",
            notes: [],
        });
        //  A fight or a reset of its watch keeps the guardian's countdown
        //  on the card.
        expect(
            describeSiteMark(
                bandOneFort,
                { ...down, state: SiteState.Fight },
                now,
            ),
        ).toMatchObject({
            notes: ["Guardian back in 8:12"],
        });
        expect(
            describeSiteMark(
                bandOneFort,
                {
                    ...down,
                    state: SiteState.Resetting,
                    returnAtSeconds: now + 72,
                },
                now,
            ),
        ).toMatchObject({
            notes: ["Guards back in 1:12"],
        });
        //  Its living guardian fought while its watch is cleared: the
        //  watch's countdown stays on the card.
        expect(
            describeSiteMark(
                bandOneFort,
                {
                    site: bandOneFort.id,
                    state: SiteState.Fight,
                    returnAtSeconds: now + 72,
                    guardianAtSeconds: -1,
                },
                now,
            ),
        ).toMatchObject({
            notes: ["Guards back in 1:12"],
        });
        //  A guardian whose return has passed reads ready.
        expect(describeSiteMark(bandOneFort, down, now + 500)?.state).toBe(
            "Ready",
        );
    });

    it("keeps a site's own state on its card while a signal's stands in its place", () => {
        const mark = describeSiteMark(
            camp,
            {
                site: camp.id,
                state: SiteState.Resetting,
                returnAtSeconds: now + 72,
                guardianAtSeconds: -1,
            },
            now,
        );
        expect(listSiteCardNotes(mark, true)).toEqual(["Guards back in 1:12"]);
        expect(listSiteCardNotes(mark, false)).toEqual([]);
        expect(listSiteCardNotes(null, true)).toEqual([]);
    });

    it("reads a reset whose return passed as back soon, till the room ends it", () => {
        expect(
            describeSiteMark(
                camp,
                {
                    site: camp.id,
                    state: SiteState.Resetting,
                    returnAtSeconds: now - 30,
                    guardianAtSeconds: -1,
                },
                now,
            ),
        ).toEqual({
            state: "Guards back soon",
            tone: "dark",
            notes: [],
        });
    });

    it("keeps a watch's passed return as back soon beside its fort's fight", () => {
        expect(
            describeSiteMark(
                bandOneFort,
                {
                    site: bandOneFort.id,
                    state: SiteState.Fight,
                    returnAtSeconds: now - 1,
                    guardianAtSeconds: -1,
                },
                now,
            ),
        ).toMatchObject({
            notes: ["Guards back soon"],
        });
    });

    it("marks no state at an unguarded site", () => {
        expect(describeSiteMark(roadPosts[0], null, now)).toBeNull();
        expect(describeSiteMark(pvpCache, null, now)?.state).toBe("Ready");
    });
});
