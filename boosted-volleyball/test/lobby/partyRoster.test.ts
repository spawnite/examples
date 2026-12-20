// @vitest-environment node
import { describe, expect, it } from "vitest";
import { plateWords } from "../../src/lobby/homeContent";
import {
    noteMemberNames,
    readPartyRoster,
    RosterPlace,
    type RosterBound,
} from "../../src/lobby/partyRoster";

//  The party as the home lists it: every member the party holds, in its
//  order, each in the lobby, practicing, held for a reconnect or away in
//  another room, and the leader by the party's own record.

const inLobby = (name: string): RosterBound => ({
    name,
    isHeld: false,
    isPracticing: false,
});

describe("readPartyRoster", () => {
    it.each([
        ["in the lobby", inLobby("Ann"), RosterPlace.Lobby],
        [
            "held for a reconnect",
            { ...inLobby("Ann"), isHeld: true },
            RosterPlace.Held,
        ],
        [
            "practicing",
            { ...inLobby("Ann"), isPracticing: true },
            RosterPlace.Practicing,
        ],
    ])("places a bound member %s", (_, bound, place) => {
        expect(
            readPartyRoster({
                memberIds: ["me", "ann"],
                leaderId: "me",
                bound: new Map([
                    ["me", inLobby("Me")],
                    ["ann", bound],
                ]),
                knownNames: new Map(),
            })[1],
        ).toEqual({ id: "ann", name: "Ann", place, isLeader: false });
    });

    it("keeps two friends in another room, named where the page saw them (the audit's case)", () => {
        const roster = readPartyRoster({
            memberIds: ["me", "ann", "bo"],
            leaderId: "me",
            bound: new Map([["me", inLobby("Me")]]),
            knownNames: new Map([["ann", "Ann"]]),
        });
        expect(roster).toEqual([
            { id: "me", name: "Me", place: RosterPlace.Lobby, isLeader: true },
            {
                id: "ann",
                name: "Ann",
                place: RosterPlace.Absent,
                isLeader: false,
            },
            {
                id: "bo",
                name: plateWords.partyMember,
                place: RosterPlace.Absent,
                isLeader: false,
            },
        ]);
        expect(plateWords.partyMember).toBe("Party member");
    });

    it.each([
        ["bound", new Map([["lea", inLobby("Lea")]])],
        ["away", new Map<string, RosterBound>()],
    ])("crowns the party's leader while %s", (_, bound) => {
        const roster = readPartyRoster({
            memberIds: ["me", "lea"],
            leaderId: "lea",
            bound: new Map([["me", inLobby("Me")], ...bound]),
            knownNames: new Map([["lea", "Lea"]]),
        });
        expect(roster.map((entry) => entry.isLeader)).toEqual([false, true]);
        expect(roster[1]?.name).toBe("Lea");
    });

    it("takes a bound member's name over a remembered one, and keeps the party's order", () => {
        const roster = readPartyRoster({
            memberIds: ["bo", "me"],
            leaderId: null,
            bound: new Map([
                ["me", inLobby("Me")],
                ["bo", inLobby("Bo2")],
            ]),
            knownNames: new Map([["bo", "Bo"]]),
        });
        expect(roster.map((entry) => entry.name)).toEqual(["Bo2", "Me"]);
    });

    it("keeps a remembered name while a returning member's own has not arrived", () => {
        const roster = readPartyRoster({
            memberIds: ["bo"],
            leaderId: null,
            bound: new Map([["bo", inLobby("")]]),
            knownNames: new Map([["bo", "Bo"]]),
        });
        expect(roster[0]?.name).toBe("Bo");
    });
});

describe("noteMemberNames", () => {
    it("takes the app's name for a member ahead of the name the page saw", () => {
        noteMemberNames([["ana", "Ana's car"]]);
        const names = noteMemberNames(
            [["ana", "Ana's car"]],
            new Map([["ana", "Ana"]]),
        );
        expect(names.get("ana")).toBe("Ana");
    });

    it("names a member the page never saw from the app alone", () => {
        const names = noteMemberNames([], new Map([["kim", "Kim"]]));
        expect(names.get("kim")).toBe("Kim");
    });
});
