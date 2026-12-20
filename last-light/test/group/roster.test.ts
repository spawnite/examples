// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    awaySeconds,
    findActingLeader,
    findLeadPass,
    findSuccessor,
    inactiveSeconds,
    isPassWarningDue,
    readCountedMembers,
    type MemberStamp,
} from "../../src/group/roster";

//  The group's rules over its members' stamps: who counts toward the
//  home's pieces, who acts for a leader away, and who leads after one. Pure
//  reads of the stamps and the clock, so each case is a table.

const day = 86_400;
const now = 1_800_000_000;

/** A member who joined `joinedDaysAgo` days ago and was last in the world
 *  `activeDaysAgo` days ago. */
function stamp(
    player: string,
    joinedDaysAgo: number,
    activeDaysAgo: number,
): MemberStamp {
    return {
        player,
        name: player,
        joinedAtSeconds: now - joinedDaysAgo * day,
        activeAtSeconds: now - activeDaysAgo * day,
    };
}

describe("counting a member toward the home's pieces", () => {
    it("counts a member from day 3 in the group and while seen in the last 14 days", () => {
        expect(readCountedMembers([stamp("ada", 2.9, 0)], now)).toBe(0);
        expect(readCountedMembers([stamp("ada", 3, 0)], now)).toBe(1);
        expect(readCountedMembers([stamp("ada", 30, 13.9)], now)).toBe(1);
        expect(readCountedMembers([stamp("ada", 30, 14)], now)).toBe(0);
        expect(
            readCountedMembers(
                [stamp("ada", 30, 0), stamp("ben", 1, 0), stamp("cy", 40, 20)],
                now,
            ),
        ).toBe(1);
    });
});

describe("the successor", () => {
    const stamps = [
        stamp("ada", 30, 0),
        stamp("ben", 20, 1),
        stamp("cy", 25, 2),
        stamp("di", 25, 20),
    ];

    it("is the named successor while a member and active", () => {
        expect(
            findSuccessor(stamps, now, { named: "ben", leaving: "ada" }),
        ).toBe("ben");
    });

    it("is else the longest-standing active member, the leaver left out", () => {
        //  di joined as early as cy and was away 20 days: not active.
        expect(
            findSuccessor(stamps, now, { named: "di", leaving: "ada" }),
        ).toBe("cy");
        expect(findSuccessor(stamps, now, { named: "", leaving: "ada" })).toBe(
            "cy",
        );
        expect(
            findSuccessor(stamps, now, { named: "zed", leaving: "ada" }),
        ).toBe("cy");
    });

    it("takes the earliest in the roster's order on a tie", () => {
        const tied = [
            stamp("ada", 30, 0),
            stamp("ben", 10, 0),
            stamp("cy", 10, 0),
        ];
        expect(findSuccessor(tied, now, { named: "", leaving: "ada" })).toBe(
            "ben",
        );
    });

    it("is nobody where no other member is active", () => {
        const alone = [stamp("ada", 30, 0), stamp("ben", 20, 15)];
        expect(
            findSuccessor(alone, now, { named: "ben", leaving: "ada" }),
        ).toBe(null);
    });
});

describe("a leader away", () => {
    it("leads while seen in the last 3 days", () => {
        const stamps = [stamp("ada", 30, 2.9), stamp("ben", 20, 0)];
        expect(findActingLeader("ada", stamps, now, "")).toBe("ada");
    });

    it("hands the acting lead to the successor's pick after 3 days away", () => {
        expect(awaySeconds).toBe(3 * day);
        const stamps = [
            stamp("ada", 30, 3),
            stamp("ben", 20, 0),
            stamp("cy", 25, 1),
        ];
        expect(findActingLeader("ada", stamps, now, "")).toBe("cy");
        expect(findActingLeader("ada", stamps, now, "ben")).toBe("ben");
    });

    it("keeps the lead with nobody acting where no other member is active", () => {
        const stamps = [stamp("ada", 30, 5), stamp("ben", 20, 16)];
        expect(findActingLeader("ada", stamps, now, "")).toBe(null);
    });

    it("warns every member 3 days before the lead passes for silence", () => {
        expect(inactiveSeconds).toBe(14 * day);
        expect(isPassWarningDue(stamp("ada", 30, 10.9), now)).toBe(false);
        expect(isPassWarningDue(stamp("ada", 30, 11), now)).toBe(true);
    });

    it("passes the lead on day 14 to the successor's pick, and to nobody with none active", () => {
        const stamps = [stamp("ada", 30, 13.9), stamp("ben", 20, 0)];
        expect(findLeadPass("ada", stamps, now, "")).toBe(null);
        const gone = [
            stamp("ada", 30, 14),
            stamp("ben", 20, 0),
            stamp("cy", 25, 1),
        ];
        expect(findLeadPass("ada", gone, now, "")).toBe("cy");
        expect(findLeadPass("ada", gone, now, "ben")).toBe("ben");
        const empty = [stamp("ada", 30, 14), stamp("ben", 20, 15)];
        expect(findLeadPass("ada", empty, now, "")).toBe(null);
    });
});
