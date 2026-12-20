// @vitest-environment node
import { expect, it } from "vitest";
import { listInvitable } from "../../src/group/invitable";

//  The players the group's window offers to invite: with no search the
//  friends in the world and the players beside the reader, with a search
//  the names that hold it, always by name, so the list tells no distance.

const crowd = Array.from({ length: 90 }, (_, index) => ({
    id: `p${index}`,
    name: `Player ${index}`,
    isBeside: false,
}));

it("offers nobody far with no search, whatever the world seats", () => {
    expect(listInvitable(crowd, "")).toEqual([]);
});

it("offers the players beside the reader with no search, by name", () => {
    const beside = [
        { id: "z", name: "zoe", isBeside: true },
        { id: "b", name: "Ben", isBeside: true },
        { id: "a", name: "ada", isBeside: true },
    ];
    expect(
        listInvitable([...crowd, ...beside], "").map((each) => each.id),
    ).toEqual(["a", "b", "z"]);
});

it("finds a name among ninety by three letters, whatever their case", () => {
    const named = [...crowd, { id: "maya", name: "Maya", isBeside: false }];
    expect(listInvitable(named, "may").map((each) => each.id)).toEqual([
        "maya",
    ]);
    expect(listInvitable(named, "  MAY ").map((each) => each.id)).toEqual([
        "maya",
    ]);
});

it("shows a handful of a broad search, by name, whoever stands beside", () => {
    const shuffled = [...crowd]
        .reverse()
        .map((row) => ({ ...row, isBeside: row.id === "p7" }));
    const found = listInvitable(shuffled, "player 1").map((each) => each.id);
    expect(found).toEqual([
        "p1",
        "p10",
        "p11",
        "p12",
        "p13",
        "p14",
        "p15",
        "p16",
    ]);
});

it("puts the player's friends in the world first, however far", () => {
    const rows = [
        ...crowd,
        { id: "beside", name: "Abe", isBeside: true },
        { id: "maya", name: "Maya", isBeside: false, isFriend: true },
    ];
    expect(listInvitable(rows, "").map((each) => each.id)).toEqual([
        "maya",
        "beside",
    ]);
    expect(listInvitable(rows, "a")[0]?.id).toBe("maya");
});

it("shows eight rows at most with no search", () => {
    const friends = Array.from({ length: 12 }, (_, index) => ({
        id: `f${index}`,
        name: `Friend ${index}`,
        isBeside: false,
        isFriend: true,
    }));
    expect(listInvitable(friends, "")).toHaveLength(8);
});
