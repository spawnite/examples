// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import {
    pingLifeSeconds,
    readMemberLook,
    useMapMarks,
    waypointReach,
} from "../../src/map/mapMarks";
import { PingKind } from "../../src/map/pings.plugin";

//  The page's own marks: the player's waypoint, set, replaced, cleared and
//  reached, and the group's pings, each for its few seconds; and the look
//  each member of a group keeps on every page.

const { getState } = useMapMarks;

beforeEach(() => useMapMarks.setState({ waypoint: null, pings: [] }));

describe("the waypoint", () => {
    it("sets, replaces and clears, and clears itself once reached", () => {
        getState().setWaypoint(100, -40);
        getState().setWaypoint(120, -40);
        expect(getState().waypoint).toEqual({ x: 120, z: -40 });
        getState().reachWaypoint(120 + waypointReach + 1, -40);
        expect(getState().waypoint).not.toBeNull();
        getState().reachWaypoint(120 + waypointReach - 1, -40);
        expect(getState().waypoint).toBeNull();
        getState().setWaypoint(0, 0);
        getState().clearWaypoint();
        expect(getState().waypoint).toBeNull();
    });
});

describe("the pings", () => {
    it("keeps each ping its life, the newest of a sender's replacing its last", () => {
        const sent = { senderName: "ada", kind: PingKind.Go, x: 1, z: 2 };
        getState().addPing({ ...sent, sender: "ada" }, 1);
        getState().addPing({ ...sent, sender: "ben", senderName: "ben" }, 2);
        getState().addPing(
            { ...sent, sender: "ada", kind: PingKind.Danger },
            3,
        );
        expect(
            getState().pings.map(({ sender, kind }) => [sender, kind]),
        ).toEqual([
            ["ben", PingKind.Go],
            ["ada", PingKind.Danger],
        ]);
        getState().prunePings(2 + pingLifeSeconds + 0.001);
        expect(getState().pings.map(({ sender }) => sender)).toEqual(["ada"]);
    });
});

describe("the group's looks", () => {
    it("gives each member a number, a colour and a shape by their place in the group", () => {
        const members = ["ada", "ben", "cy"];
        const looks = members.map((id) => readMemberLook(members, id));
        expect(looks.map((look) => look?.number)).toEqual([1, 2, 3]);
        expect(new Set(looks.map((look) => look?.color)).size).toBe(3);
        expect(readMemberLook(members, "zed")).toBeNull();
    });
});
