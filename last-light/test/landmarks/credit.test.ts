// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    addStandingGuard,
    createSiteFight,
    creditShare,
    isFightJoined,
    listCredited,
    noteGuardHit,
    noteGuardKill,
    noteRevive,
    type SiteFight,
} from "../../src/landmarks/credit";

//  The credit rule over one guarded site's fight: 10% of the guards'
//  health or a revive by a player who also fought, bound at the clear,
//  so a late tag and a bare last hit earn nothing.

/** A fight of two ring-1 guards of 30 health each, 60 in all. */
function twoGuards(): SiteFight {
    return addStandingGuard(addStandingGuard(createSiteFight(), 30), 30);
}

describe("the credit rule", () => {
    it("sums the full health of the guards that stood for the fight", () => {
        expect(createSiteFight().guardsHealth).toBe(0);
        expect(twoGuards().guardsHealth).toBe(60);
        expect(creditShare).toBe(0.1);
    });

    it("credits each player whose damage reaches 10% of the guards' health, and not one below it", () => {
        let fight = twoGuards();
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 37 });
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 20 });
        //  A late tag: 3 of 60 is 5%.
        fight = noteGuardHit(fight, { player: "cy", healthTaken: 3 });
        expect(listCredited(fight)).toEqual(["ada", "bo"]);
    });

    it("adds a player's hits across the fight, and credits exactly 10%", () => {
        let fight = twoGuards();
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 2 });
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 6 });
        expect(listCredited(fight)).toEqual(["bo"]);
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 4 });
        expect(listCredited(fight)).toEqual(["ada", "bo"]);
    });

    it("never credits a bare last hit: the blow that drops a guard earns nothing below 10%", () => {
        let fight = twoGuards();
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 55 });
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 1 });
        fight = noteGuardKill(fight, "bo");
        expect(listCredited(fight)).toEqual(["ada"]);
    });

    it("credits a revive by a player who landed a hit on the site's guards", () => {
        let fight = twoGuards();
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 58 });
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 1 });
        fight = noteRevive(fight, "bo");
        expect(listCredited(fight)).toEqual(["ada", "bo"]);
    });

    it("credits a revive whose reviver lands a hit later in the same fight", () => {
        let fight = twoGuards();
        fight = noteRevive(fight, "bo");
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 1 });
        expect(listCredited(fight)).toEqual(["bo"]);
    });

    it("credits no revive by a player who never hit the site's guards", () => {
        let fight = twoGuards();
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 60 });
        fight = noteRevive(fight, "cy");
        fight = noteRevive(fight, "cy");
        expect(listCredited(fight)).toEqual(["ada"]);
    });

    it("counts a fight as joined once a player's hit lands, and not for a revive alone", () => {
        let fight = twoGuards();
        expect(isFightJoined(fight)).toBe(false);
        fight = noteRevive(fight, "cy");
        expect(isFightJoined(fight)).toBe(false);
        //  A hit that takes no health, such as one on a fallen guard, is
        //  no hit.
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 0 });
        expect(isFightJoined(fight)).toBe(false);
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 1 });
        expect(isFightJoined(fight)).toBe(true);
    });

    it("credits no revive whose reviver's only hit took no health", () => {
        let fight = twoGuards();
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 60 });
        fight = noteRevive(fight, "bo");
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 0 });
        expect(listCredited(fight)).toEqual(["ada"]);
    });

    it("binds the list at the clear: what comes after changes the bound list nothing", () => {
        let fight = twoGuards();
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 60 });
        const bound = listCredited(fight);
        const after = noteRevive(
            noteGuardHit(fight, { player: "bo", healthTaken: 30 }),
            "bo",
        );
        expect(bound).toEqual(["ada"]);
        expect(listCredited(after)).toEqual(["ada", "bo"]);
        //  The rule never writes the fight it was given.
        expect(fight.fighters.map((each) => each.player)).toEqual(["ada"]);
    });

    it("credits nobody in a fight with no guard's health", () => {
        const fight = noteGuardHit(createSiteFight(), {
            player: "ada",
            healthTaken: 0,
        });
        expect(listCredited(fight)).toEqual([]);
    });

    it("counts a hit against the health it was dealt at, so a later resize dilutes nobody", () => {
        //  A guardian at one player's 2,000, then resized to 9,000 as
        //  seven more join.
        let fight = addStandingGuard(createSiteFight(), 2000);
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 250 });
        fight = { ...fight, guardsHealth: 9000 };
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 1000 });
        fight = noteGuardHit(fight, { player: "cy", healthTaken: 800 });
        expect(listCredited(fight)).toEqual(["ada", "bo"]);
    });

    it("credits nobody by the fallback where the players together took under a tenth, so a bare last hit after other damage earns nothing", () => {
        let fight = addStandingGuard(createSiteFight(), 2000);
        //  1,999 of the guardian's health went to no player's hit.
        fight = noteGuardHit(fight, { player: "ada", healthTaken: 1 });
        fight = noteGuardKill(fight, "ada");
        expect(listCredited(fight)).toEqual([]);
        //  Two players who together took a tenth share it.
        fight = noteGuardHit(fight, { player: "bo", healthTaken: 99 });
        fight = noteGuardHit(fight, { player: "cy", healthTaken: 100 });
        expect(listCredited(fight)).toEqual(["bo", "cy"]);
    });

    it("credits every player with half the top player's damage or more where nobody reaches a tenth", () => {
        let fight = addStandingGuard(createSiteFight(), 1000);
        for (const player of [
            "a",
            "b",
            "c",
            "d",
            "e",
            "f",
            "g",
            "h",
            "i",
            "j",
            "k",
        ])
            fight = noteGuardHit(fight, { player, healthTaken: 90 });
        //  Under half of the top's 90.
        fight = noteGuardHit(fight, { player: "late", healthTaken: 10 });
        expect(listCredited(fight)).toEqual([
            "a",
            "b",
            "c",
            "d",
            "e",
            "f",
            "g",
            "h",
            "i",
            "j",
            "k",
        ]);
    });

    it("credits nobody where no player took any health", () => {
        let fight = twoGuards();
        fight = noteGuardKill(fight, "ada");
        expect(listCredited(fight)).toEqual([]);
    });
});
