// @vitest-environment node
import {
    createGroundSurface,
    GroundTrait,
    readRoomSeconds,
    requireAuthority,
    sendPlayerInput,
    spawnCharacter,
    TransformTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { sprinting } from "@spawnite/engine/sprinting";
import { addPlayer, it, type CreateTestWorld } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { arms } from "../../src/weapons/arms.plugin";
import { game } from "../../src/game";

//  The keeper's speed by the way he steps under the camera's lock, which
//  the game never lets go: forward and on a forward diagonal at the whole
//  of his jog, his walk or his sprint, a side step at 0.7 of the jog or
//  the walk, a step back at 0.6 and a backward diagonal at their mean,
//  Shift held or not, since only a step forward sprints. Crouched, every
//  direction at 0.4 of the same.

//  The locked set: a jog of 3.75, a sprint of
//  6.25 and an aimed walk of 1.75 m/s.
const jog = 3.75;
const walk = 1.75;
const sprint = 6.25;
const crouch = 0.4;
const sideShare = 0.7;
const backShare = 0.6;

/** The game's world on flat ground, and Ada's keeper spawned on the
 *  game's characters plugin, which gives him the game's movement. */
function spawnKeeper(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins });
    made.world.spawn(GroundTrait({ surface: createGroundSurface() }));
    const player = addPlayer(made.world, { name: "Ada" });
    const character = spawnCharacter(requireAuthority(made.world), player);
    made.step();
    return { ...made, character };
}

type Keeper = ReturnType<typeof spawnKeeper>;

/** The ground speed the keeper settles at on `move`, read off his
 *  position over 30 steps after 30 to settle. */
function settle(
    { world, character, step }: Keeper,
    move: { x: number; y: number },
    { shift = false, aiming = false, crouched = false } = {},
) {
    sendPlayerInput(character, characters.inputs.strafe, true);
    sendPlayerInput(character, characters.inputs.crouch, crouched);
    sendPlayerInput(character, sprinting.inputs.sprint, shift);
    sendPlayerInput(character, arms.inputs.aiming, aiming);
    sendPlayerInput(character, characters.inputs.move, move);
    step(30);
    const from = character.get(TransformTrait)!.position.clone();
    const since = readRoomSeconds(world);
    step(30);
    const to = character.get(TransformTrait)!.position;
    return (
        Math.hypot(to.x - from.x, to.z - from.z) /
        (readRoomSeconds(world) - since)
    );
}

const right = { x: 1, y: 0 };
const left = { x: -1, y: 0 };
const back = { x: 0, y: -1 };
const ahead = { x: 0, y: 1 };
//  W and D, and S and D, as the keys send them.
const aheadRight = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
const backRight = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };

it("side-steps at 0.7 of his jog and backs at 0.6 of it, never at the sprint's, Shift held or not", ({
    createTestWorld,
}) => {
    const made = spawnKeeper(createTestWorld);
    for (const shift of [false, true]) {
        expect(settle(made, right, { shift })).toBeCloseTo(jog * sideShare, 1);
        expect(settle(made, left, { shift })).toBeCloseTo(jog * sideShare, 1);
        expect(settle(made, back, { shift })).toBeCloseTo(jog * backShare, 1);
    }
});

it("side-steps at 0.7 of his aimed walk and backs at 0.6 of it", ({
    createTestWorld,
}) => {
    const made = spawnKeeper(createTestWorld);
    expect(settle(made, ahead, { aiming: true })).toBeCloseTo(walk, 1);
    expect(settle(made, right, { aiming: true })).toBeCloseTo(
        walk * sideShare,
        1,
    );
    expect(settle(made, back, { aiming: true })).toBeCloseTo(
        walk * backShare,
        1,
    );
});

it("keeps forward at the whole of his jog and his sprint", ({
    createTestWorld,
}) => {
    const made = spawnKeeper(createTestWorld);
    expect(settle(made, ahead)).toBeCloseTo(jog, 1);
    expect(settle(made, ahead, { shift: true })).toBeCloseTo(sprint, 1);
});

it("runs a forward diagonal at the whole of his jog, sprint and walk, and a backward one at 0.65", ({
    createTestWorld,
}) => {
    const made = spawnKeeper(createTestWorld);
    const backDiagonal = (sideShare + backShare) / 2;
    expect(settle(made, aheadRight)).toBeCloseTo(jog, 1);
    expect(settle(made, aheadRight, { shift: true })).toBeCloseTo(sprint, 1);
    expect(settle(made, aheadRight, { aiming: true })).toBeCloseTo(walk, 1);
    expect(settle(made, backRight)).toBeCloseTo(jog * backDiagonal, 1);
    expect(settle(made, backRight, { aiming: true })).toBeCloseTo(
        walk * backDiagonal,
        1,
    );
});

it("crouches at 0.4 of his jog in every direction, by the same shares", ({
    createTestWorld,
}) => {
    const made = spawnKeeper(createTestWorld);
    const crouched = true;
    expect(settle(made, ahead, { crouched })).toBeCloseTo(jog * crouch, 1);
    expect(settle(made, aheadRight, { crouched })).toBeCloseTo(jog * crouch, 1);
    expect(settle(made, right, { crouched })).toBeCloseTo(
        jog * crouch * sideShare,
        1,
    );
    expect(settle(made, back, { crouched })).toBeCloseTo(
        jog * crouch * backShare,
        1,
    );
});
