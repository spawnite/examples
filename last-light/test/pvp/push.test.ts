// @vitest-environment node
import { expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addLinearVelocity,
    addOrSetTrait,
    definePlugin,
    defineSystem,
    HealthTrait,
    measureLength,
    Phase,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { combatMarkSeconds, CombatMarkTrait } from "../../src/pvp/mark";
import { openNight } from "../night/scene";

//  The shoves are measured at a level-1 light's 12 m rim, so the light stays
//  12 m here: the hold at a rim is what it tests, not the light's size.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  The hold against a move the player did not steer: a shove carries a
//  marked character at the light's rim with its steer at rest, and the
//  hold still stands it out of the light, since it reads where the move
//  began rather than the steer's velocity.

/** The character a test's shove carries on its next step, or none, and
 *  the metres a second the shove adds. */
const pushed: { character: Entity | null; speed: number } = {
    character: null,
    speed: 0,
};

/** Shoves `pushed.character` `pushed.speed` along +z, once, as a
 *  knockback does: the character's external velocity, which its steer
 *  never reads. */
const pusher = definePlugin(() => ({
    name: "test-pusher",
    systems: [
        defineSystem({
            name: "push",
            phase: Phase.Rules,
            run: (step) => {
                if (!pushed.character) return;
                if (step.authoritative)
                    addLinearVelocity(step, pushed.character, {
                        x: 0,
                        y: 0,
                        z: pushed.speed,
                    });
                pushed.character = null;
            },
        }),
    ],
}));

/** The nearest a character standing 0.5 m outside a level-1 light, 12 m
 *  round (0, 26), comes to the lantern over a second after a shove toward
 *  it, marked or not, and where it ends along +z. The shove adds `speed`
 *  metres a second, or `metresInOneTick` a tick where given, and the
 *  read lasts `seconds`, or the shove's one tick. */
async function shoveAtRim(
    isMarked: boolean,
    {
        speed = 6,
        metresInOneTick,
        seconds = 1,
    }: {
        speed?: number;
        metresInOneTick?: number;
        seconds?: number | "one tick";
    } = {},
) {
    const night = await openNight({
        second: 300,
        lanterns: [[0, 26]],
        plugins: [pusher()],
    });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(0, 0, 13.5),
        facing: Math.PI,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    if (isMarked)
        addOrSetTrait(requireAuthority(night.world), player, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(night.world) + combatMarkSeconds,
        });
    night.step(0.1);
    pushed.character = character;
    pushed.speed =
        metresInOneTick === undefined
            ? speed
            : metresInOneTick * readTickRate(night.world);
    let nearest = Infinity;
    const tickSeconds = 1 / readTickRate(night.world);
    const stepSeconds = seconds === "one tick" ? tickSeconds : 0.1;
    const steps = seconds === "one tick" ? 1 : Math.round(seconds / 0.1);
    for (let step = 0; step < steps; step++) {
        night.step(stepSeconds);
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada has no place.");
        nearest = Math.min(nearest, measureLength(feet.x, feet.z - 26));
    }
    const endZ = character.get(TransformTrait)?.position.z ?? Number.NaN;
    return { nearest, endZ };
}

it("holds a marked character a shove carries toward the light at its rim", async () => {
    expect((await shoveAtRim(true)).nearest).toBeGreaterThanOrEqual(12);
});

it("lets the same shove carry an unmarked character into the light", async () => {
    expect((await shoveAtRim(false)).nearest).toBeLessThan(12);
});

it("holds a marked character a shove carries past the light's middle in one tick on the side it came in by", async () => {
    //  From 13.5 to about 30 in one tick: past the middle at 26, so the
    //  nearest unlit ground from where it landed is the far rim at 38.
    const { nearest, endZ } = await shoveAtRim(true, { metresInOneTick: 16.5 });
    expect(nearest).toBeGreaterThanOrEqual(12);
    //  On the near side of the middle, where it came in.
    expect(endZ).toBeLessThan(26);
});

it("holds a marked character a shove carries clean across the light in one tick, and after", async () => {
    //  From 13.5 to about 43.5 in one tick, past the far rim at 38: the
    //  move ends unlit, and crossed the light whole.
    const tick = await shoveAtRim(true, {
        metresInOneTick: 30,
        seconds: "one tick",
    });
    expect(tick.endZ).toBeLessThan(14);
    //  And over the second after it, no later tick carries it back in.
    const second = await shoveAtRim(true, { metresInOneTick: 30 });
    expect(second.nearest).toBeGreaterThanOrEqual(12);
    expect(second.endZ).toBeLessThan(14);
});
