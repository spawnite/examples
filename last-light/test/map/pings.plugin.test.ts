// @vitest-environment node
import { expect } from "vitest";
import {
    readPlayerId,
    requireAuthority,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    readHeldEvents,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    PingKind,
    PingSentEvent,
    pings,
    readPingRecipients,
} from "../../src/map/pings.plugin";
import { spawnTestGroup } from "../group/fixtures";

//  A ping on the room: a player's page sends one with its kind and point,
//  and the room tells that player's group, the sender among them, and no
//  one else; a player in no group hears only their own.

/** A world of the game with each named player seated, the first the
 *  page's own. */
function setUp(createTestWorld: CreateTestWorld, names: readonly string[]) {
    const made = createTestWorld({ plugins: game.plugins });
    const seated: Record<string, PlayerEntity> = {};
    for (const [index, name] of names.entries())
        seated[name] = addPlayer(made.world, {
            name,
            account: name,
            controlled: spawnBareCharacter(made.world, {
                position: { x: index * 4, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    return { ...made, seated };
}

it("tells a ping to the sender's group alone, with its sender, kind and point", ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, ["ada", "ben", "cy"]);
    const { ada, ben, cy } = made.seated;
    spawnTestGroup(made.world, { members: ["ada", "ben"] });
    expect(
        readPingRecipients(made.world, ada).map((player) =>
            readPlayerId(player),
        ),
    ).toEqual(["ada", "ben"]);
    expect(readPingRecipients(made.world, cy)).toEqual([cy]);
    writeCommand(requireAuthority(made.world), ben, {
        command: pings.commands.ping,
        payload: { x: 120, z: -40, kind: PingKind.Danger },
    });
    made.step();
    expect(readHeldEvents(made.world, PingSentEvent)).toEqual([
        {
            sender: "ben",
            senderName: "ben",
            kind: PingKind.Danger,
            x: 120,
            z: -40,
        },
    ]);
});
