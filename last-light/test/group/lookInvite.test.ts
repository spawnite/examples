// @vitest-environment node
import { describe, expect } from "vitest";
import { Vector3 } from "three";
import { readPlayerId, type PlayerEntity } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    findLookedPlayer,
    isInInviteReach,
    isOfferedByLook,
    isOfferedByNearness,
    lookInviteReach,
    readLookRay,
} from "../../src/group/lookInvite";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";

//  Whom the player looks at to invite: another player's character within
//  a few metres of the player's own, nearest the middle of the view.

/** A world with each named player's character at the x, z and height
 *  given; the first is the page's own. */
function setUp(
    createTestWorld: CreateTestWorld,
    places: Record<string, [number, number, number?]>,
) {
    const made = createTestWorld({ plugins: game.plugins });
    const seated: Record<string, PlayerEntity> = {};
    for (const [name, [x, z, y = 0]] of Object.entries(places))
        seated[name] = addPlayer(made.world, {
            name,
            account: name,
            controlled: spawnBareCharacter(made.world, {
                position: { x, y, z },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    made.step();
    return { ...made, seated };
}

/** A camera 4 m behind `x`, `z` on -z, looking along +z. */
const behind = (x: number, z: number) => ({
    eye: new Vector3(x, 2, z - 4),
    forward: new Vector3(0, 0, 1),
});

describe("the player looked at", () => {
    it("is the one ahead within reach, not one beside or past it", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, {
            ada: [0, 0],
            ben: [0.3, 2.5],
            cy: [3, 0.5],
            di: [0, 9],
        });
        const { eye, forward } = behind(0, 0);
        const looked = findLookedPlayer(
            made.world,
            made.seated.ada,
            eye,
            forward,
        );
        expect(looked && readPlayerId(looked)).toBe("ben");
    });

    it("is nobody where the one ahead stands on a ledge far above", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: [0, 0], ben: [0, 2, 8] });
        const { eye, forward } = behind(0, 0);
        expect(
            findLookedPlayer(made.world, made.seated.ada, eye, forward),
        ).toBeNull();
    });

    it("is nobody where the one ahead stands past reach", ({
        createTestWorld,
    }) => {
        const made = setUp(createTestWorld, { ada: [0, 0], di: [0, 9] });
        const { eye, forward } = behind(0, 0);
        expect(
            findLookedPlayer(made.world, made.seated.ada, eye, forward),
        ).toBeNull();
    });
});

describe("offering by nearness", () => {
    //  With no line of sight read, a name offered by nearness alone tells of
    //  a player behind a wall within the reach, so it is offered only where
    //  neither player is open to the other's hits.
    it.each([
        [true, true, true, true],
        [true, true, false, false],
        [true, false, true, false],
        [true, false, false, false],
        [false, true, true, false],
        [false, false, false, false],
    ])(
        "in reach %s, the looker safe %s, the other safe %s: offered %s",
        (isInReach, isOwnSafe, isOtherSafe, isOffered) => {
            expect(
                isOfferedByNearness({ isInReach, isOwnSafe, isOtherSafe }),
            ).toBe(isOffered);
        },
    );

    it("offers nobody by a look or in the list where both stand in the PvP zone, and a player beside past the line elsewhere", ({
        createTestWorld,
    }) => {
        for (const [at, isOffered] of [
            [pastLine(wedgeMiddleDegrees, 30), false],
            [pastLine(270, 30), true],
        ] as const) {
            const made = setUp(createTestWorld, {
                ada: [at.x, at.z],
                ben: [at.x, at.z + 2.5],
            });
            const { eye, forward } = behind(at.x, at.z);
            const looked = findLookedPlayer(
                made.world,
                made.seated.ada,
                eye,
                forward,
            );
            expect(looked !== null, `${at.x} ${at.z}`).toBe(isOffered);
            expect(
                isOfferedByLook(made.world, made.seated.ada, made.seated.ben),
            ).toBe(isOffered);
        }
    });
});

describe("the camera's look", () => {
    it("points from behind the character along the orbit's facing", () => {
        //  At an azimuth of half a turn the orbit stands on -z of its
        //  target and looks along +z, as the valley's spawn camera does.
        const ray = readLookRay({ x: 0, z: 75 }, Math.PI, 4);
        expect(ray.eye.z).toBeCloseTo(71);
        expect(ray.forward.x).toBeCloseTo(0);
        expect(ray.forward.z).toBeCloseTo(1);
    });
});

it("counts a player beside another by the whole way between them, height too", () => {
    const own = { x: 10, y: 3, z: -2 };
    const at = (x: number, y: number, z: number) => ({
        x: own.x + x,
        y: own.y + y,
        z: own.z + z,
    });
    //  The reach's own limit, along the ground and straight up.
    expect(isInInviteReach(own, at(lookInviteReach, 0, 0))).toBe(true);
    expect(isInInviteReach(own, at(0, -lookInviteReach, 0))).toBe(true);
    //  A floor over, a floor under, and past it by the height alone.
    expect(isInInviteReach(own, at(0, 6, 0))).toBe(false);
    expect(isInInviteReach(own, at(0, -6, 0))).toBe(false);
    expect(isInInviteReach(own, at(2.4, 2.4, 2.4))).toBe(false);
    expect(isInInviteReach(own, at(2.2, 2.2, 2.2))).toBe(true);
});
