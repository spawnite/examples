// @vitest-environment node
import { expect, it } from "vitest";
import {
    holdInput,
    measureLength,
    readEvents,
    requireAuthority,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    CastEnd,
    CastEndedEvent,
    CastingTrait,
} from "@spawnite/engine/abilities";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { characters } from "@spawnite/engine/characters";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { ShadeKind, throwRecoverySeconds } from "../../src/night/shades";
import { Band } from "../../src/gathering/bands";
import { readDeepCell, spawnDeepShade } from "../../src/deep/population";
import { carriedLantern } from "../../src/night/light";
import { openDeepNight } from "../deep/nightScene";

//  Whether a thrower stands through its throw, and keeps its ground as its
//  player comes on.

/** The room's ticks a second. */
const tickRate = 20;

const readAt = (entity: Entity) => {
    const at = entity.get(TransformTrait)?.position;
    if (!at) throw new Error("No place.");
    return { x: at.x, z: at.z };
};

/** A thrower 14 m west of a player on the meadow's lane, stepped `seconds`
 *  with the player moving at `share` of the jog toward it, and each step's
 *  reading of it. */
async function watchThrower(share: number, seconds: number) {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds + 60,
        tickRate,
        //  Its light is what a thrower notices from 14 m.
        carried: carriedLantern,
    });
    const { character } = scene.join("ada", 44, 10);
    const thrower = spawnDeepShade(requireAuthority(scene.world), {
        kind: ShadeKind.Caster,
        band: Band.Second,
        cell: readDeepCell(30, 10),
        at: { x: 30, y: 0, z: 10 },
    });
    holdInput(scene, characters.inputs.move, { x: -share, y: 0 });
    const reads: {
        isCasting: boolean;
        isRelease: boolean;
        isReleased: boolean;
        moved: number;
        retreat: number;
    }[] = [];
    for (let tick = 0; tick < seconds * tickRate; tick++) {
        const before = readAt(thrower);
        const player = readAt(character);
        const wasCasting = thrower.has(CastingTrait);
        //  Whether the room read its cast as thrown, not cancelled.
        const isReleased = runAuthoritativeSystemForTest(
            { world: scene.world, step: () => scene.step(1 / tickRate) },
            (step) =>
                readEvents(step, CastEndedEvent).some(
                    ({ entity, record }) =>
                        entity === thrower && record.end === CastEnd.Released,
                ),
        );
        const after = readAt(thrower);
        reads.push({
            isCasting: wasCasting && thrower.has(CastingTrait),
            //  The step its brand leaves its hand.
            isRelease: wasCasting && !thrower.has(CastingTrait),
            isReleased,
            moved: measureLength(after.x - before.x, after.z - before.z),
            //  How far it moved from where its player stood.
            retreat:
                measureLength(after.x - player.x, after.z - player.z) -
                measureLength(before.x - player.x, before.z - player.z),
        });
    }
    return reads;
}

it("stands on the step its brand leaves and through the follow-through after", async () => {
    const reads = await watchThrower(0, 12);
    const releases = reads.flatMap(({ isRelease }, at) =>
        isRelease && reads[at - 3]?.isCasting ? [at] : [],
    );
    expect(releases.length).toBeGreaterThanOrEqual(1);
    //  Each was a throw the room released, read on its step or the next.
    for (const at of releases)
        expect(reads[at].isReleased || reads[at + 1]?.isReleased === true).toBe(
            true,
        );
    //  The last step of the follow-through may start its walk.
    const recovery = Math.floor(throwRecoverySeconds * tickRate) - 1;
    for (const at of releases)
        for (const { moved } of reads.slice(at, at + recovery))
            expect(moved).toBeLessThan(0.01);
});

it("stands through each throw's wind-up, after its first step's stop", async () => {
    const reads = await watchThrower(0, 12);
    const casting = reads.filter(({ isCasting }) => isCasting);
    expect(casting.length).toBeGreaterThan(tickRate);
    //  The first step of a wind-up still carries its walk.
    const standing = reads.filter(
        ({ isCasting }, at) => isCasting && reads[at - 3]?.isCasting,
    );
    expect(standing.length).toBeGreaterThan(10);
    for (const { moved } of standing) expect(moved).toBeLessThan(0.01);
});

it("never walks away from a player who comes on", async () => {
    const reads = await watchThrower(0.6, 8);
    expect(reads.some(({ isCasting }) => isCasting)).toBe(true);
    //  Their bodies touch by the end, which may nudge it.
    const apart = reads.slice(0, 4 * tickRate);
    const retreat = apart.reduce(
        (sum, { retreat }) => sum + Math.max(0, retreat),
        0,
    );
    expect(retreat).toBeLessThan(0.1);
});
