// @vitest-environment node
import { nightCardLeadSeconds } from "../../src/night/nightCard";
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    box,
    ChaseMode,
    ChaseTrait,
    createQuery,
    definePrefab,
    DevWorldTrait,
    HealthTrait,
    measureLength,
    readTickRate,
    requireAuthority,
    sendPlayerInput,
    spawn,
    TargetKind,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    addPlayer,
    readWritableWorld,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { readGroundHeight } from "../../src/night/ground";
import {
    createShadeTraits,
    measureStandOff,
    readKindSpeed,
    readShadeScale,
    shadeCapsules,
    ShadeKind,
    ShadeTrait,
} from "../../src/night/shades";
import { SiegeShadeTrait } from "../../src/night/siege";
import { readRiseCost } from "../../src/gathering/resources";
import { giveMaterials } from "./saveFixture";
import { keeperCapsule } from "../../src/movement/keeperBody";
import { openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  A player's body and a creature's block each other in a room: a walk
//  into a creature moves it aside at its kind's push share and the player
//  steps on past it, a ring never pins the player, and a creature that
//  closes on a standing player never moves the player.

//  These cases run on the engine's 100 m meadow, whose valley has the Pine
//  at its middle, as the night's watchers read it.
vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const nightStart = cycleSeconds - nightSeconds;
/** Noon on the first cycle, when no shade of the night's own comes. */
const noon = 300;
/** Metres a second a player walks. */
const walkSpeed = 5;
const siegeShades = createQuery(SiegeShadeTrait, ShadeTrait);

/** A wall 8 m across, 3 m tall and 0.4 m thick, its long side along x. */
const wall = definePrefab("shadePushTestWall", {
    collider: { shape: box({ size: [8, 3, 0.4] }) },
});

/** A wall 3 m tall, 0.4 m thick and 2.4 m long along z. */
const sideWall = definePrefab("shadePushTestSideWall", {
    collider: { shape: box({ size: [0.4, 3, 2.4] }) },
});

/** The meadow at noon in a room, with no lantern. */
const openMeadow = () =>
    openNight({ second: noon, lanterns: [], role: WorldRole.Room });

/** A player's character standing at `x`, `z`, joined as a room joins one. */
function joinPlayer(night: NightScene, x: number, z: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, readGroundHeight(night.world, x, z), z),
        facing: 0,
        health: HealthTrait.schema,
    });
    addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    return character;
}

/** A creature of `kind` at `x`, `z`, cut by the night's own traits, which
 *  chases `target` to within `reach`, or stands where it is for none. */
function spawnShade(
    night: NightScene,
    kind: ShadeKind,
    x: number,
    z: number,
    target: Entity | null = null,
    reach = 1,
) {
    return spawn(requireAuthority(night.world), {
        position: [x, readGroundHeight(night.world, x, z), z],
        scale: readShadeScale(kind),
        traits: [
            ...createShadeTraits(kind, null),
            ChaseTrait({
                speed: readKindSpeed(kind),
                reach,
                target,
                targets: TargetKind.None,
                mode: ChaseMode.Direct,
            }),
        ],
    });
}

function readPlace(entity: Entity) {
    const position = entity.get(TransformTrait)?.position;
    if (!position) throw new Error("No transform.");
    return position.clone();
}

/** Walks `character` along -z, the way a heading of 0 faces. */
function walkForward(character: Entity, y = 1) {
    sendPlayerInput(character, characters.inputs.move, { x: 0, y });
    sendPlayerInput(character, characters.inputs.heading, 0);
}

const tick = (night: NightScene) => night.step(1 / readTickRate(night.world));

/** A creature of `kind` standing 2.5 m ahead of a player's character and
 *  `side` metres off its line, and the player's walk into it for 2 s: the
 *  tick the player's middle passed the creature's far side, where the
 *  player ends, and how far the creature was moved. Square on its line,
 *  the engine pushes it the way the walk goes. */
async function walkInto(kind: ShadeKind, side = 0.25) {
    const night = await openMeadow();
    const character = joinPlayer(night, 0, 0);
    const creature = spawnShade(night, kind, side, -2.5);
    night.step(0.25);
    const from = readPlace(creature);
    walkForward(character);
    let passedTick = Infinity;
    let nearest = Infinity;
    const ticks = 2 * readTickRate(night.world);
    for (let index = 0; index < ticks; index++) {
        tick(night);
        const at = readPlace(character);
        const stands = readPlace(creature);
        nearest = Math.min(
            nearest,
            measureLength(at.x - stands.x, at.z - stands.z),
        );
        if (passedTick === Infinity && at.z < stands.z - keeperCapsule.radius)
            passedTick = index;
    }
    return {
        night,
        passedTick,
        nearest,
        end: readPlace(character),
        creatureEnd: readPlace(creature),
        moved: measureLength(
            readPlace(creature).x - from.x,
            readPlace(creature).z - from.z,
        ),
    };
}

describe("a player's walk into a creature", () => {
    it("moves a common aside, and the player walks on past it, its body never inside the common's", async () => {
        const { night, passedTick, nearest, end, creatureEnd, moved } =
            await walkInto(ShadeKind.Shade, 0.1);
        const rate = readTickRate(night.world);

        //  The player ends past the common, clear of its body.
        expect(end.z).toBeLessThan(creatureEnd.z - 0.7);
        //  The common gave way: it no longer stands where it stood.
        expect(moved).toBeGreaterThan(0.1);
        //  Their middles never closer than the two radii, the common's
        //  and the player's, but for one step's nudge before the common's
        //  next move.
        expect(nearest).toBeGreaterThan(
            shadeCapsules[ShadeKind.Shade].radius +
                keeperCapsule.radius -
                0.045,
        );
        //  Held by the common on the way, so it passes later than its
        //  free walk of 2.85 m would, inside 2 s.
        expect(passedTick).toBeGreaterThan((2.85 / walkSpeed) * rate + 6);
        expect(passedTick).toBeLessThan(2 * rate);
    }, 60_000);

    it.each([
        [ShadeKind.Shade, 0.5],
        [ShadeKind.Caster, 0.3],
        [ShadeKind.Watcher, 0.3],
        [ShadeKind.Breaker, 0.1],
    ] as const)(
        "moves a %s square on the walk's line along it at its share, %f, of the player's walk",
        async (kind, share) => {
            const { moved } = await walkInto(kind, 0);
            //  From the touch, 2.5 m less the two radii at 5 m/s, to the
            //  walk's end at 2 s.
            const radii = shadeCapsules[kind].radius + keeperCapsule.radius;
            const pushedSeconds = 2 - (2.5 - radii) / walkSpeed;

            //  Within 0.15 m/s: measured 2.41, 1.45, 1.45 and 0.5 m/s.
            expect(
                Math.abs(moved / pushedSeconds - share * walkSpeed),
            ).toBeLessThan(0.15);
        },
        60_000,
    );
});

describe("a ring of creatures round a player against a wall", () => {
    /** A player's character with a wall at its back along +z, and six
     *  commons and two casters in a ring 1 m round it on its open side,
     *  each chasing it to its kind's stand-off, as a siege's hunt does,
     *  for 2 s. */
    async function surround() {
        const night = await openMeadow();
        const character = joinPlayer(night, 0, 0);
        spawn(requireAuthority(night.world), wall, {
            position: [0, readGroundHeight(night.world, 0, 0.6) + 1.5, 0.6],
        });
        const kinds = [
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Caster,
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Caster,
            ShadeKind.Shade,
            ShadeKind.Shade,
        ];
        const ring = kinds.map((kind, index) => {
            //  From the wall's line round the open side, its ends 0.2 rad
            //  off the wall.
            const angle = Math.PI + 0.2 + (index / 7) * (Math.PI - 0.4);
            return spawnShade(
                night,
                kind,
                Math.cos(angle),
                Math.sin(angle),
                character,
                measureStandOff(kind),
            );
        });
        const start = readPlace(character);
        night.step(2);
        return { night, character, ring, start };
    }

    it("never moves the player it closes on", async () => {
        const { character, start } = await surround();

        expect(
            measureLength(
                readPlace(character).x - start.x,
                readPlace(character).z - start.z,
            ),
        ).toBeLessThan(0.02);
    }, 60_000);

    it("lets the player push out through it, slower than a free walk", async () => {
        const { night, character, ring } = await surround();
        const rate = readTickRate(night.world);
        const line = () =>
            Math.min(...ring.map((creature) => readPlace(creature).z));
        walkForward(character);
        let passedTick = Infinity;
        for (let index = 0; index < 3 * rate; index++) {
            tick(night);
            if (
                passedTick === Infinity &&
                readPlace(character).z < line() - keeperCapsule.radius
            )
                passedTick = index;
        }

        //  Out past the ring inside 3 s, and held by it on the way:
        //  a free walk clears 2 m in 24 ticks.
        expect(passedTick).toBeLessThan(3 * rate);
        expect(passedTick).toBeGreaterThan((2 / walkSpeed) * rate + 6);
    }, 60_000);
});

describe("a breaker outside the doorway a player stands in", () => {
    it("lets the player edge out past it at its share", async () => {
        const night = await openMeadow();
        const character = joinPlayer(night, 0, 0);
        const authority = requireAuthority(night.world);
        const ground = readGroundHeight(night.world, 0, 0);
        //  A wall at the player's back and two beside it, 1.6 m apart,
        //  2.4 m deep: a doorway the breaker's 2.24 m body fills.
        spawn(authority, wall, { position: [0, ground + 1.5, 0.6] });
        for (const x of [-1, 1])
            spawn(authority, sideWall, {
                position: [x, ground + 1.5, -0.5],
            });
        const breaker = spawnShade(
            night,
            ShadeKind.Breaker,
            0,
            -2,
            character,
            measureStandOff(ShadeKind.Breaker),
        );
        night.step(2);
        const start = readPlace(character);
        walkForward(character);
        let nearest = Infinity;
        for (let index = 0; index < 4 * readTickRate(night.world); index++) {
            tick(night);
            const at = readPlace(character);
            const stands = readPlace(breaker);
            nearest = Math.min(
                nearest,
                measureLength(at.x - stands.x, at.z - stands.z),
            );
        }

        //  At least four fifths of its tenth of the walk for 4 s: a
        //  breaker that gave way to none held it within 0.6 m.
        expect(start.z - readPlace(character).z).toBeGreaterThan(
            0.8 * 0.1 * walkSpeed * 4,
        );
        //  Round its body, never through it: the breaker's and the
        //  player's radii, less one step's nudge.
        expect(nearest).toBeGreaterThan(
            shadeCapsules[ShadeKind.Breaker].radius +
                keeperCapsule.radius -
                0.01,
        );
    }, 60_000);
});

describe("a siege in a development room", () => {
    it("warns of no creature's push share that never acts", async () => {
        const warn = vi.spyOn(console, "warn");
        const night = await openNight({
            second: nightStart + 1,
            role: WorldRole.Room,
        });
        readWritableWorld(night.world).add(DevWorldTrait);
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(1, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: character,
        });
        giveMaterials(night.world, player, readRiseCost(2));
        writeStart(night.world, player);
        //  A first night opens its first wave once its card has been read.
        night.step(nightCardLeadSeconds + 3);

        //  The siege's commons and the lantern's watchers are out.
        expect(night.world.query(siegeShades).length).toBeGreaterThan(0);
        const warned = warn.mock.calls.filter(([message]) =>
            String(message).includes("pushSpeedShare"),
        );
        warn.mockRestore();
        expect(warned).toEqual([]);
    }, 60_000);
});
