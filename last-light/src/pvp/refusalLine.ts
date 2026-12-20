import { Ray, Vector3 } from "three";
import {
    CharacterTrait,
    createQuery,
    defaultCharacterCapsule,
    measureShotDistance,
    readCharacterCapsule,
    readEach,
    findPlayerBehind,
    TransformTrait,
    type Entity,
    type ShotTest,
    type World,
} from "@spawnite/engine/core";
import { findSideRefusal, PvpRefusal, readPvpRefusal } from "./rule";

//  The line a refused shot shows its shooter: a shot passes a player it
//  cannot hurt, as `stoppingRefusals` leaves it, so the shooter reads why
//  here rather than from a hit marker. The page asks the same rule the
//  room decides by.
//  ponytail: the room's shot result does not say which targets a shot
//  passed and why, so the page finds the player a shot passed from the
//  shot's segment and the capsule as it stands, as the event arrives.
//  A shot result that names each refused pass-through would remove this check.

/** The player a refused shot passed: the character, the rule's refusal,
 *  and whether the shooter's own side gave it. */
export interface RefusedPass {
    target: Entity;
    refusal: PvpRefusal;
    isOwnSide: boolean;
}

/** A point a shot's record carries. */
type Point = Readonly<{ x: number; y: number; z: number }>;

const characters = createQuery(CharacterTrait, TransformTrait);

//  The test of each character against the shot, written in place.
const body = { ...defaultCharacterCapsule };
const test: ShotTest = { ray: new Ray(), range: 0, feet: new Vector3(), body };

/** The nearest other player's character the shot from `origin` to `end`
 *  passes through, where the rule refuses `shooter`'s hit on it, or null
 *  where it passes none or the nearest one could be fought. */
export function findRefusedPass(
    world: World,
    shooter: Entity,
    origin: Point,
    end: Point,
): RefusedPass | null {
    test.ray.origin.set(origin.x, origin.y, origin.z);
    test.ray.direction.set(end.x, end.y, end.z).sub(test.ray.origin);
    test.range = test.ray.direction.length();
    if (test.range === 0) return null;
    test.ray.direction.divideScalar(test.range);
    let nearest = Infinity;
    let passed: Entity | null = null;
    readEach(world, characters, ([{ height }, { position }], character) => {
        if (character === shooter) return;
        test.feet.set(position.x, position.y, position.z);
        //  The capsule as it stands now: a crouch or a slide cuts it.
        const size = readCharacterCapsule(character);
        body.radius = size.radius;
        body.height = height > 0 && height < size.height ? height : size.height;
        const distance = measureShotDistance(test);
        if (distance >= nearest) return;
        if (!findPlayerBehind(world, character)) return;
        nearest = distance;
        passed = character;
    });
    if (!passed) return null;
    const target: Entity = passed;
    const refusal = readPvpRefusal(world, shooter, target);
    if (!refusal) return null;
    const own = findPlayerBehind(world, shooter);
    return {
        target,
        refusal,
        isOwnSide:
            own !== null && findSideRefusal(world, shooter, own) === refusal,
    };
}

/** What `formatPvpRefusalLine` words: the refusal, and whether the
 *  shooter's own side gave it. */
export interface PvpRefusalLineOptions {
    refusal: PvpRefusal;
    isOwnSide: boolean;
}

/** The line a shooter reads for a shot the rule refused. It names no
 *  player, so it tells the shooter nothing about a stranger but the
 *  reason. */
export function formatPvpRefusalLine({
    refusal,
    isOwnSide,
}: PvpRefusalLineOptions): string {
    switch (refusal) {
        case PvpRefusal.SameGroup:
            return "That player is in your group";
        case PvpRefusal.InLight:
            return "Nobody is hurt in a lantern's light";
        case PvpRefusal.InsideLine:
            return "Nobody is hurt inside the home line";
        case PvpRefusal.OutsidePvp:
            return isOwnSide
                ? "You are outside the PvP zone and unmarked"
                : "That player is outside the PvP zone and unmarked";
    }
}
