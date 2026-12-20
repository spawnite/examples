// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    answerSkill,
    noPicks,
    pickSkill,
    readStartSkill,
    seeRoomSkill,
    type SkillPicks,
} from "../../../src/hud/private/skillPicks";
import { PrivateBotSkill } from "../../../src/lobby/matchRoomRecord";

const { Rookie, Standard: Casual, Pro } = PrivateBotSkill;

describe("pickSkill", () => {
    it.each<
        [
            string,
            SkillPicks,
            PrivateBotSkill,
            SkillPicks,
            PrivateBotSkill | null,
        ]
    >([
        [
            "sends a pick at once",
            noPicks,
            Pro,
            { inFlight: Pro, wanted: null, accepted: null },
            Pro,
        ],
        [
            "sends nothing for the room's own skill",
            noPicks,
            Casual,
            noPicks,
            null,
        ],
        [
            "sends the room's skill after an accepted pick the room has not shown",
            { inFlight: null, wanted: null, accepted: Pro },
            Casual,
            { inFlight: Casual, wanted: null, accepted: Pro },
            Casual,
        ],
        [
            "sends nothing for an accepted pick the room has not shown",
            { inFlight: null, wanted: null, accepted: Pro },
            Pro,
            { inFlight: null, wanted: null, accepted: Pro },
            null,
        ],
        [
            "keeps a pick made while one is in flight",
            { inFlight: Pro, wanted: null, accepted: null },
            Rookie,
            { inFlight: Pro, wanted: Rookie, accepted: null },
            null,
        ],
        [
            "keeps only the latest of several",
            { inFlight: Pro, wanted: Rookie, accepted: null },
            Casual,
            { inFlight: Pro, wanted: Casual, accepted: null },
            null,
        ],
        [
            "drops a wanted pick that names the one in flight",
            { inFlight: Pro, wanted: Rookie, accepted: null },
            Pro,
            { inFlight: Pro, wanted: null, accepted: null },
            null,
        ],
    ])("%s", (_name, picks, skill, after, send) => {
        expect(pickSkill(picks, skill, Casual)).toEqual({ picks: after, send });
    });
});

describe("answerSkill", () => {
    it.each<[string, SkillPicks, boolean, SkillPicks, PrivateBotSkill | null]>([
        [
            "settles an accepted pick",
            { inFlight: Pro, wanted: null, accepted: null },
            true,
            { inFlight: null, wanted: null, accepted: Pro },
            null,
        ],
        [
            "sends the latest wanted pick after the answer",
            { inFlight: Pro, wanted: Rookie, accepted: null },
            true,
            { inFlight: Rookie, wanted: null, accepted: Pro },
            Rookie,
        ],
        [
            "sends nothing where the latest pick is what the room now holds",
            { inFlight: Pro, wanted: Casual, accepted: null },
            false,
            noPicks,
            null,
        ],
        [
            "sends the wanted pick after a refusal where it differs from the room",
            { inFlight: Pro, wanted: Rookie, accepted: null },
            false,
            { inFlight: Rookie, wanted: null, accepted: null },
            Rookie,
        ],
    ])("%s", (_name, picks, isAccepted, after, send) => {
        expect(answerSkill(picks, isAccepted, Casual)).toEqual({
            picks: after,
            send,
        });
    });
});

describe("readStartSkill", () => {
    it.each<[string, SkillPicks, PrivateBotSkill]>([
        ["the room's skill with no pick", noPicks, Casual],
        [
            "the pick in flight",
            { inFlight: Pro, wanted: null, accepted: null },
            Pro,
        ],
        [
            "the latest wanted pick over the one in flight",
            { inFlight: Pro, wanted: Rookie, accepted: null },
            Rookie,
        ],
        [
            "an accepted pick the page has not drawn yet",
            { inFlight: null, wanted: null, accepted: Pro },
            Pro,
        ],
    ])("carries %s", (_name, picks, skill) => {
        expect(readStartSkill(picks, Casual)).toBe(skill);
    });
});

describe("seeRoomSkill", () => {
    it("forgets an accepted pick once the room shows it, and keeps it before", () => {
        const picks: SkillPicks = {
            inFlight: null,
            wanted: null,
            accepted: Pro,
        };
        expect(seeRoomSkill(picks, Casual)).toBe(picks);
        expect(seeRoomSkill(picks, Pro)).toEqual(noPicks);
    });
});

describe("a leader's picks and Start", () => {
    it("starts with Rookie after Pro, then Rookie, then Start under a slow reply", () => {
        let picks = pickSkill(noPicks, Pro, Casual).picks;
        picks = pickSkill(picks, Rookie, Casual).picks;
        expect(readStartSkill(picks, Casual)).toBe(Rookie);
    });

    it("starts with the latest pick while it is in flight, and on the room's skill once a pick was refused", () => {
        const picks = pickSkill(noPicks, Pro, Casual).picks;
        expect(readStartSkill(picks, Casual)).toBe(Pro);
        const refused = answerSkill(picks, false, Casual).picks;
        expect(readStartSkill(refused, Casual)).toBe(Casual);
    });
});
