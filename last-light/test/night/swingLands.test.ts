// @vitest-environment node
import { expect, it } from "vitest";
import {
    addTrait,
    HealthTrait,
    holdInput,
    InvulnerableTrait,
    measureLength,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { CastingTrait } from "@spawnite/engine/abilities";
import { characters } from "@spawnite/engine/characters";
import { CommonLungeTrait, readCommonQuarry } from "../../src/night/beat";
import { shadeDamage } from "../../src/night/claw";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { keeperSpeeds } from "../../src/movement/speeds";
import { ShadeKind } from "../../src/night/shades";
import { Band } from "../../src/gathering/bands";
import { readDeepCell, spawnDeepShade } from "../../src/deep/population";
import { openDeepNight, type DeepNightScene } from "../deep/nightScene";
import { requireAuthority } from "@spawnite/engine/core";

//  Whether a common's swing lands on a player who moves through its tell:
//  it does on one who only backs away, and not on one who steps aside or
//  turns and jogs off.

/** The room's ticks a second. */
const tickRate = 20;
/** The character's shares of the jog backwards and sideways (`game.ts`). */
const backwardShare = 0.6;
const sidewaysShare = 0.7;
/** Seconds a player takes to answer a tell. */
const reactionSeconds = 0.3;

const readAt = (entity: Entity) => {
    const at = entity.get(TransformTrait)?.position;
    if (!at) throw new Error("No place.");
    return { x: at.x, z: at.z };
};
const readAway = (a: Entity, b: Entity) => {
    const from = readAt(a);
    const to = readAt(b);
    return measureLength(from.x - to.x, from.z - to.z);
};

/** Moves the player's character at `share` of the jog along `x`, `z`. */
const move = (scene: DeepNightScene, x: number, z: number) =>
    holdInput(scene, characters.inputs.move, { x, y: z });

/** A player on the meadow's lane with a common 4.5 m east of the
 *  character that hunts it. */
async function openLane() {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds + 60,
        tickRate,
    });
    const { character } = scene.join("ada", 44, 10);
    const common = spawnDeepShade(requireAuthority(scene.world), {
        kind: ShadeKind.Shade,
        band: Band.First,
        cell: readDeepCell(48.5, 10),
        at: { x: 48.5, y: 0, z: 10 },
    });
    for (
        let tick = 0;
        tick < 5 * tickRate && readCommonQuarry(common) !== character;
        tick++
    )
        scene.step(1 / tickRate);
    expect(readCommonQuarry(common)).toBe(character);
    return { scene, character, common };
}

/** Steps until `common` tells, at most `seconds`. */
function stepToTell(scene: DeepNightScene, common: Entity, seconds: number) {
    for (let at = 0; at < seconds; at += 1 / tickRate) {
        if (common.has(CastingTrait)) return true;
        scene.step(1 / tickRate);
    }
    return common.has(CastingTrait);
}

/** Steps through `common`'s tell and the tick after its release. */
function stepPastRelease(scene: DeepNightScene, common: Entity) {
    while (common.has(CastingTrait)) scene.step(1 / tickRate);
    scene.step(2 / tickRate);
}

const health = (character: Entity) => character.get(HealthTrait)?.current ?? 0;

it("bites a player who only walks backwards from it, at the character's backward walk", async () => {
    const { scene, character, common } = await openLane();
    move(scene, -backwardShare, 0);
    const start = readAt(character).x;
    expect(stepToTell(scene, common, 12)).toBe(true);
    //  Walking at the backward walk's 2.25 m/s through the whole tell.
    const from = readAt(character).x;
    expect(from).toBeLessThan(start);
    stepPastRelease(scene, common);
    expect((from - readAt(character).x) / 1.1).toBeGreaterThan(
        0.9 * backwardShare * keeperSpeeds.jog,
    );
    expect(health(character)).toBe(100 - shadeDamage);
});

it.each([1, -1])(
    "misses a player who steps aside at its tell, after a reaction's time (way %i)",
    async (way) => {
        const { scene, character, common } = await openLane();
        expect(stepToTell(scene, common, 12)).toBe(true);
        scene.step(reactionSeconds);
        move(scene, 0, way * sidewaysShare);
        stepPastRelease(scene, common);
        expect(health(character)).toBe(100);
    },
);

it("misses a player who backs away from it and steps aside at its tell", async () => {
    const { scene, character, common } = await openLane();
    move(scene, -backwardShare, 0);
    expect(stepToTell(scene, common, 12)).toBe(true);
    scene.step(reactionSeconds);
    move(scene, 0, sidewaysShare);
    stepPastRelease(scene, common);
    expect(health(character)).toBe(100);
});

it("misses a player who backs away from it, then turns and jogs off at its tell", async () => {
    const { scene, character, common } = await openLane();
    move(scene, -backwardShare, 0);
    expect(stepToTell(scene, common, 12)).toBe(true);
    scene.step(reactionSeconds);
    move(scene, -1, 0);
    stepPastRelease(scene, common);
    expect(health(character)).toBe(100);
});

it("presses on after its bite, never walking away from its player", async () => {
    const { scene, character, common } = await openLane();
    expect(stepToTell(scene, common, 12)).toBe(true);
    stepPastRelease(scene, common);
    let farthest = 0;
    let tells = 0;
    let wasTelling = false;
    for (let at = 0; at < 6; at += 1 / tickRate) {
        scene.step(1 / tickRate);
        farthest = Math.max(farthest, readAway(common, character));
        const isTelling = common.has(CastingTrait);
        if (isTelling && !wasTelling) tells++;
        wasTelling = isTelling;
    }
    //  It stays at arm's length through its rest, and tells again.
    expect(farthest).toBeLessThan(2.6);
    expect(tells).toBeGreaterThanOrEqual(1);
});

it("keeps every common of a full front on its feet, none standing close and still between its turns", async () => {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds + 60,
        tickRate,
    });
    const { character } = scene.join("ada", 44, 10);
    const authority = requireAuthority(scene.world);
    addTrait(authority, character, InvulnerableTrait);
    //  Four, the most a solo's front holds: two that may tell at once and
    //  two more.
    const commons = [0, 1, 2, 3].map((index) => {
        const angle = (index / 4) * Math.PI * 2;
        const x = 44 + 4.5 * Math.cos(angle);
        const z = 10 + 4.5 * Math.sin(angle);
        return spawnDeepShade(authority, {
            kind: ShadeKind.Shade,
            band: Band.First,
            cell: readDeepCell(x, z),
            at: { x, y: 0, z },
        });
    });
    for (let at = 0; at < 8; at += 1 / tickRate) scene.step(1 / tickRate);
    for (const common of commons)
        expect(readAway(common, character)).toBeLessThan(2.6);
    //  The longest run of steps each stands still off its own blow: not
    //  telling and not in its lunge's follow-through.
    const longest = commons.map(() => 0);
    const run = commons.map(() => 0);
    let last = commons.map(readAt);
    for (let tick = 0; tick < 8 * tickRate; tick++) {
        scene.step(1 / tickRate);
        const now = commons.map(readAt);
        commons.forEach((common, index) => {
            const moved = measureLength(
                now[index].x - last[index].x,
                now[index].z - last[index].z,
            );
            const isBlow =
                common.has(CastingTrait) || common.has(CommonLungeTrait);
            run[index] = moved < 0.005 && !isBlow ? run[index] + 1 : 0;
            longest[index] = Math.max(longest[index], run[index]);
        });
        last = now;
    }
    //  None stands a quarter second still between its blows.
    for (const steps of longest) expect(steps).toBeLessThan(tickRate / 4);
    for (const common of commons)
        expect(readAway(common, character)).toBeLessThan(2.6);
});
