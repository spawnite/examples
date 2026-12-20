// @vitest-environment node
import { expect } from "vitest";
import { LeaveReason, requireAuthority, setTrait } from "@spawnite/engine/core";
import {
    addPlayer,
    dropPlayer,
    it,
    removePlayer,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    copyRoster,
    findPlayerGroup,
    GroupRosterTrait,
} from "../../src/group/group";
import {
    cleanExitPackSeconds,
    disconnectPackSeconds,
    MemberExit,
    readLeaveExit,
    readPackDueAtSeconds,
    stampMemberExit,
} from "../../src/lantern/due";
import { readTankSeconds } from "../../src/lantern/lantern";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";

const { plugins } = game;
const start = 1_800_000_000;
const minute = 60;

/** A level-3 home of Ada's and Bo's, dry since `dryAgo` seconds before
 *  `start`, with the clock at `start` and nobody in the world. */
function setUp(createTestWorld: CreateTestWorld, dryAgo = 60 * minute) {
    const made = createTestWorld({ plugins });
    setUnixSeconds(made.world, start);
    const home = spawnTestLantern(made.world, {
        level: 3,
        members: ["ada", "bo"],
        emptyAtSeconds: start - dryAgo,
    });
    //  Written straight onto the record, with no step: a step would pack
    //  the dry home these cases read.
    const exit = (player: string, kind: MemberExit, atSeconds: number) => {
        const group = findPlayerGroup(made.world, player);
        const roster = group?.get(GroupRosterTrait);
        if (!group || !roster) return;
        setTrait(requireAuthority(made.world), group, GroupRosterTrait, {
            ...copyRoster(roster),
            ...(kind === MemberExit.Clean
                ? { cleanExitAtSeconds: atSeconds }
                : { disconnectAtSeconds: atSeconds }),
        });
    };
    return { ...made, home, exit };
}

it("marks a dry home due 10 min after its last member's clean exit", ({
    createTestWorld,
}) => {
    const { world, home, exit } = setUp(createTestWorld);
    exit("ada", MemberExit.Clean, start - 2 * minute);
    expect(readPackDueAtSeconds(world, home)).toBe(
        start - 2 * minute + cleanExitPackSeconds,
    );
    expect(cleanExitPackSeconds).toBe(10 * minute);
});

it("marks it due 15 min after a disconnect, the later rule governing", ({
    createTestWorld,
}) => {
    const { world, home, exit } = setUp(createTestWorld);
    exit("bo", MemberExit.Disconnect, start - 4 * minute);
    expect(readPackDueAtSeconds(world, home)).toBe(
        start - 4 * minute + disconnectPackSeconds,
    );
    //  Ada's clean exit 2 min later reaches 8 min on, Bo's drop 11.
    exit("ada", MemberExit.Clean, start - 2 * minute);
    expect(readPackDueAtSeconds(world, home)).toBe(
        start - 4 * minute + disconnectPackSeconds,
    );
    exit("ada", MemberExit.Clean, start + 3 * minute);
    expect(readPackDueAtSeconds(world, home)).toBe(
        start + 3 * minute + cleanExitPackSeconds,
    );
    expect(disconnectPackSeconds).toBe(15 * minute);
});

it("marks a home that ran dry with nobody in the world due as it runs dry", ({
    createTestWorld,
}) => {
    const { world, home, exit } = setUp(createTestWorld, 5 * minute);
    exit("ada", MemberExit.Clean, start - 3 * 3_600);
    expect(readPackDueAtSeconds(world, home)).toBe(start - 5 * minute);
});

it("marks no home due while its tank holds fuel, or while a member is in the world", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins });
    setUnixSeconds(made.world, start);
    const lit = spawnTestLantern(made.world, {
        level: 3,
        emptyAtSeconds: start + readTankSeconds(3),
        planter: "cy",
    });
    expect(readPackDueAtSeconds(made.world, lit)).toBeNull();
    const dry = spawnTestLantern(made.world, {
        level: 3,
        members: ["ada"],
        emptyAtSeconds: start - 3_600,
        position: [100, 0, 0],
    });
    addPlayer(made.world, {
        name: "Ada",
        account: "ada",
        controlled: spawnBareCharacter(made.world, {
            position: { x: 100, y: 0, z: 2 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    expect(readPackDueAtSeconds(made.world, dry)).toBeNull();
});

it("keeps the exit stamps on the group's room record, -1 before any", ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const group = readTestGroup(made.home);
    const roster = () => group.get(GroupRosterTrait);
    expect(roster()).toMatchObject({
        cleanExitAtSeconds: -1,
        disconnectAtSeconds: -1,
    });
    //  Through the room's own stamp, which a step runs.
    const stamp = (player: string, kind: MemberExit, atSeconds: number) =>
        runAuthoritativeSystemForTest(made, (step) =>
            stampMemberExit(step, player, kind, atSeconds),
        );
    stamp("ada", MemberExit.Clean, start);
    stamp("bo", MemberExit.Disconnect, start + 1);
    //  A player in no group stamps nothing.
    stamp("zed", MemberExit.Clean, start + 2);
    expect(roster()).toMatchObject({
        cleanExitAtSeconds: start,
        disconnectAtSeconds: start + 1,
    });
});

it("reads a quit as a clean exit and every other leave as a disconnect", () => {
    expect(readLeaveExit(LeaveReason.Left)).toBe(MemberExit.Clean);
    for (const reason of [
        LeaveReason.HoldEnded,
        LeaveReason.Idle,
        LeaveReason.Kicked,
        LeaveReason.RoomClosing,
    ])
        expect(readLeaveExit(reason)).toBe(MemberExit.Disconnect);
});

it("stamps a member's quit and a member's drop through the room's own hooks, and marks the home due after the last leaves", ({
    createTestWorld,
}) => {
    const { world, home } = setUp(createTestWorld);
    const join = (account: string) =>
        addPlayer(world, {
            name: account,
            account,
            controlled: spawnBareCharacter(world, {
                position: { x: 2, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    const ada = join("ada");
    const bo = join("bo");
    expect(readPackDueAtSeconds(world, home)).toBeNull();
    removePlayer(world, ada);
    //  Bo stays in the world: no home of his is due.
    expect(readPackDueAtSeconds(world, home)).toBeNull();
    setUnixSeconds(world, start + 30);
    dropPlayer(world, bo);
    //  Held, Bo is still in the world.
    expect(readPackDueAtSeconds(world, home)).toBeNull();
    //  His hold ends later; the drop's second counts.
    setUnixSeconds(world, start + 90);
    removePlayer(world, bo, { reason: LeaveReason.HoldEnded });
    expect(readTestGroup(home).get(GroupRosterTrait)).toMatchObject({
        cleanExitAtSeconds: start,
        disconnectAtSeconds: start + 30,
    });
    expect(readPackDueAtSeconds(world, home)).toBe(
        start + 30 + disconnectPackSeconds,
    );
});
