// @vitest-environment node
import {
    createQuery,
    readAudienceMembers,
    readEach,
    type AudienceEntity,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    captureWorldForTest,
    it,
    restoreWorldForTest,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import {
    CourtAudienceTrait,
    privateCourtCount,
    sharedCourt,
} from "../../src/arena/courts";
import { game } from "../../src/game";
import { room } from "../../src/room";

/** `entity` as the audience it is: only the keeper gives an entity the
 *  court audience trait, and only one that spawnAudience made. */
function asAudience(entity: Entity) {
    return entity as AudienceEntity;
}

/** Every court audience on `world`, with its court and its members. */
function readAudiences(world: World) {
    const found: { court: number; members: number }[] = [];
    readEach(
        world,
        createQuery(CourtAudienceTrait),
        ([{ court }], audience) => {
            found.push({
                court,
                members: readAudienceMembers(world, asAudience(audience))
                    .length,
            });
        },
    );
    return found.sort((first, second) => first.court - second.court);
}

/** The courts whose audience holds `player`. */
function readMemberships(world: World, player: PlayerEntity) {
    const courts: number[] = [];
    readEach(
        world,
        createQuery(CourtAudienceTrait),
        ([{ court }], audience) => {
            if (
                readAudienceMembers(world, asAudience(audience)).includes(
                    player,
                )
            )
                courts.push(court);
        },
    );
    return courts;
}

const courtCount = privateCourtCount + 1;

it("stands the audiences again after a rewind to before they stood, and reads restored ones back by their trait", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins, room });
    const ada = addPlayer(made.world, { name: "Ada" });
    const unstood = captureWorldForTest(made.world);
    made.step(3);
    expect(readAudiences(made.world)).toHaveLength(courtCount);
    const stood = captureWorldForTest(made.world);
    //  The audiences the game knows are gone after the rewind, so the
    //  keeper stands new ones.
    expect(restoreWorldForTest(made.world, unstood).problems).toEqual([]);
    expect(readAudiences(made.world)).toEqual([]);
    made.step(3);
    expect(readAudiences(made.world)).toHaveLength(courtCount);
    expect(readMemberships(made.world, ada)).toEqual([sharedCourt]);
    //  The audiences the checkpoint holds come back in place of those, and
    //  the keeper reads them by their trait rather than stand more.
    expect(restoreWorldForTest(made.world, stood).problems).toEqual([]);
    made.step(3);
    expect(readAudiences(made.world)).toHaveLength(courtCount);
    expect(readMemberships(made.world, ada)).toEqual([sharedCourt]);
});
