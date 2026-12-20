// @vitest-environment node
import { expect } from "vitest";
import {
    box,
    CharacterTrait,
    createGroundSurface,
    GroundTrait,
    definePrefab,
    OneShotClipTrait,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    sendPlayerInput,
    spawn,
    UpperBodyClipTrait,
    writeCommand,
} from "@spawnite/engine/core";
import { addItem, inventory, InventoryTrait } from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { characters } from "@spawnite/engine/characters";
import { game } from "../../src/game";
import { gathering } from "../../src/gathering/gathering.plugin";
import { isStrokeClip, pickClip, Tool } from "../../src/gathering/resources";
import {
    strokeHeldSpeed,
    strokeStillSpeed,
} from "../../src/woodsman/strokeLegs";

//  A stroke's legs where his walk is held still, as leaning on a walk
//  into a rock or a wall holds it: steered, and at the gait's standing
//  speed. Flat ground gives the character its sweep against a wall's
//  collider. Leaning on a walk into a rock and clicking swung his arms
//  alone. The press and the step cases with no steer are
//  test/gathering/gather.test.ts's.

/** A wall across his walk, its face 1.2 m ahead, toward -z. */
const wall = definePrefab("strokeLegsHeldTestWall", {
    collider: { shape: box({ size: [8, 3, 1] }) },
});

/** Flat ground, the wall, and one player's character at the origin with
 *  the pick in his hand. */
function standWithPick(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins });
    const authority = requireAuthority(made.world);
    made.world.spawn(GroundTrait({ surface: createGroundSurface() }));
    spawn(authority, wall, { position: [0, 1.5, -1.7] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addItem(authority, character, { item: Tool.Pick, count: 1 });
    made.step();
    const hotbarSlot =
        character
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === Tool.Pick) ?? -1;
    writeCommand(authority, player, {
        command: inventory.commands.select,
        payload: { hotbarSlot },
        entity: character,
    });
    //  The pick's equip finishes first.
    made.step(2 * readTickRate(made.world));
    return { ...made, character, player };
}

type Ready = ReturnType<typeof standWithPick>;

const walk = (made: Ready, y: number) =>
    sendPlayerInput(made.character, characters.inputs.move, { x: 0, y });

/** Leans him on a walk into the wall a second, the walk still held, with
 *  `across` of the stick along its face. */
function leanOnWall(made: Ready, across = 0) {
    sendPlayerInput(made.character, characters.inputs.move, {
        x: across,
        y: 1,
    });
    made.step(readTickRate(made.world));
}

/** The player's click with nothing in reach: a swing at nothing. */
function swingFree(made: Ready) {
    writeCommand(requireAuthority(made.world), made.player, {
        command: gathering.commands.swingFree,
        payload: {},
        entity: made.character,
    });
}

const speedOf = (made: Ready) =>
    made.character.get(CharacterTrait)?.groundSpeed ?? 0;

const isLegsStroke = (made: Ready) =>
    isStrokeClip(made.character.get(OneShotClipTrait)?.name);

/** Seconds into `record`'s play on the world's tick. */
function readSecondsIn(
    made: Ready,
    record: { start: number; atSeconds: number; speed: number },
) {
    return (
        record.start +
        (readGameSeconds(made.world) - record.atSeconds) * record.speed
    );
}

/** Whether his whole body plays the stroke his upper body plays, at its
 *  second, short of its end. */
function isLegsHeld(made: Ready) {
    const upper = made.character.get(UpperBodyClipTrait);
    const legs = made.character.get(OneShotClipTrait);
    if (!upper || !legs || !isStrokeClip(legs.name)) return false;
    if (readSecondsIn(made, legs) >= legs.end) return false;
    expect(legs.name).toBe(upper.name);
    expect(readSecondsIn(made, legs)).toBeCloseTo(
        readSecondsIn(made, upper),
        9,
    );
    return true;
}

/** Steps a tick at a time while his upper body plays its stroke, checking
 *  `check` before each. */
function stepThroughStroke(made: Ready, check: () => void) {
    const upper = made.character.get(UpperBodyClipTrait);
    if (!upper) throw new Error("He plays no stroke.");
    while (readSecondsIn(made, upper) < upper.end - 0.05) {
        check();
        made.step();
    }
}

it("takes his legs into a stroke clicked as he leans on a walk into a wall, and keeps them to its end", ({
    createTestWorld,
}) => {
    const made = standWithPick(createTestWorld);
    leanOnWall(made);
    expect(speedOf(made)).toBeLessThanOrEqual(strokeHeldSpeed);
    swingFree(made);
    made.step();
    const upper = made.character.get(UpperBodyClipTrait);
    expect(upper?.name).toBe(pickClip);
    made.step();
    expect(isLegsHeld(made)).toBe(true);
    expect(readSecondsIn(made, upper!)).toBeLessThan(0.1);
    stepThroughStroke(made, () => expect(isLegsHeld(made)).toBe(true));
});

it("lets his legs go when he turns a lean into the wall into a slide along its face mid-stroke", ({
    createTestWorld,
}) => {
    const made = standWithPick(createTestWorld);
    leanOnWall(made);
    swingFree(made);
    made.step(10);
    expect(isLegsHeld(made)).toBe(true);
    sendPlayerInput(made.character, characters.inputs.move, { x: 1, y: 1 });
    //  The input steers him from the next tick, which slides him.
    made.step(2);
    expect(speedOf(made)).toBeGreaterThan(strokeHeldSpeed);
    expect(isLegsHeld(made)).toBe(false);
});

for (const across of [0.02, 1])
    it(`keeps his legs on the gait through a stroke clicked as he slides along a wall's face, the stick ${across} across`, ({
        createTestWorld,
    }) => {
        const made = standWithPick(createTestWorld);
        leanOnWall(made, across);
        expect(speedOf(made)).toBeGreaterThan(strokeHeldSpeed);
        swingFree(made);
        made.step();
        expect(made.character.get(UpperBodyClipTrait)?.name).toBe(pickClip);
        stepThroughStroke(made, () => expect(isLegsStroke(made)).toBe(false));
    });

it("keeps his legs off a stroke clicked as his walk starts in the open", ({
    createTestWorld,
}) => {
    const made = standWithPick(createTestWorld);
    //  The walk's input steers him from the next tick, so the click comes
    //  on the tick his steer first moves him.
    walk(made, -1);
    made.step();
    swingFree(made);
    made.step();
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe(pickClip);
    stepThroughStroke(made, () => expect(isLegsStroke(made)).toBe(false));
});

it("lets his legs go on the tick a walk pressed mid-stroke in the open moves him", ({
    createTestWorld,
}) => {
    const made = standWithPick(createTestWorld);
    swingFree(made);
    made.step(10);
    expect(isLegsHeld(made)).toBe(true);
    walk(made, -1);
    //  The input steers him from the next tick, which moves him.
    made.step(2);
    expect(speedOf(made)).toBeGreaterThan(strokeStillSpeed);
    expect(isLegsHeld(made)).toBe(false);
});
