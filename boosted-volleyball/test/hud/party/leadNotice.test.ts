// @vitest-environment node
import { expect, it } from "vitest";
import { readLeadNoticeLine } from "../../../src/hud/party/LeadNotice";
import { menuWords, partyWords } from "../../../src/lobby/menuContent";

//  When the party's lead passes, everyone hears it: the new leader that
//  they lead, the others who leads now.

it("tells the new leader they lead now, and the others who leads", () => {
    expect(readLeadNoticeLine("Sam", true)).toBe(menuWords.leadPassedToYou);
    expect(readLeadNoticeLine("Sam", false)).toBe(partyWords.leads("Sam"));
    expect(partyWords.leads("Sam")).toBe("Sam leads the party now");
    expect(readLeadNoticeLine(null, true)).toBeNull();
    expect(readLeadNoticeLine(null, false)).toBeNull();
});

it("says nothing of a lead passing in a queue match room", () => {
    expect(readLeadNoticeLine("Sam", false, true)).toBeNull();
    expect(readLeadNoticeLine("Sam", true, true)).toBeNull();
});
