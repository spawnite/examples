// @vitest-environment node
import { expect, it } from "vitest";
import {
    addTrait,
    ChaseTrait,
    createQuery,
    dealDamage,
    editTrait,
    emitEvent,
    Faction,
    HealthTrait,
    requireAuthority,
    spawn,
    TargetableTrait,
    readSecondsUntil,
    setTrait,
    OneShotClipTrait,
    UpperBodyClipTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    AbilityProjectileTrait,
    CastEnd,
    CastEndedEvent,
    cancelCast,
    CastingTrait,
    revokeAbilities,
} from "@spawnite/engine/abilities";
import {
    readHeldEvents,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import {
    CommonLungeTrait,
    CommonWaitTrait,
    huntOnBeat,
} from "../../src/night/beat";
import { CreatureZone } from "../../src/weapons/cores";
import { stepClaw } from "../../src/night/claw";
import { readGroundHeight } from "../../src/night/ground";
import {
    ashenSpeeds,
    blowSeconds,
    commonPlant,
    startingKnobs,
} from "../../src/night/table";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { LanternTrait } from "../../src/lantern/lantern";
import {
    addTellClock,
    CommonFeintTrait,
    createShadeTraits,
    DeepNoticeHoldTrait,
    holdsTurn,
    readShadeScale,
    TellClockTrait,
    ShadeKind,
    ShadeTrait,
} from "../../src/night/shades";
import {
    heavyFlinchSeconds,
    HeavyKnock,
    heavyKnocks,
    heavyStumbleSeconds,
    recoilRestSeconds,
    readCommonPace,
} from "../../src/creatures/shadeHits";
import {
    isBraced,
    ShadeFlinchTrait,
    ShadeHitTrait,
    ThrowHitEvent,
} from "../../src/creatures/flinch";
import { SiegeShadeTrait } from "../../src/night/siege";
import { openNight } from "../night/scene";

//  A heavy hit checks a shade's advance: the room holds it where it stands
//  a moment, and a second hit inside the rest that follows holds it no
//  longer, so a fast gun never pins it. Any hit in a common's tell cancels
//  its bite and pushes it back.

const nightStart = cycleSeconds - nightSeconds;
const lanternQuery = createQuery(LanternTrait, TransformTrait);

/** A night with a lantern, and a shade in the dark called to it at 60
 *  health. */
async function openRun() {
    const night = await openNight({ second: nightStart + 10 });
    night.step(1 / 60);
    const [lantern] = night.world.query(lanternQuery);
    const shade = spawn(requireAuthority(night.world), {
        position: [30, 0, 0],
        traits: [
            ShadeTrait({ kind: ShadeKind.Shade, lantern }),
            ChaseTrait({
                speed: ashenSpeeds.common,
                reach: 1,
                target: lantern,
            }),
            HealthTrait({ current: 60, maximum: 60 }),
        ],
    });
    night.step(0.2);
    /** The speed the room runs it at after `seconds` more. */
    const pace = (seconds: number) => {
        night.step(seconds);
        return shade.get(ChaseTrait)?.speed;
    };
    const hit = (amount: number) =>
        dealDamage(requireAuthority(night.world), shade, { amount });
    return { pace, hit };
}

it("slows through a light body hit and regains its pace", async () => {
    const { pace, hit } = await openRun();
    hit(5);
    expect(pace(0.1)).toBeCloseTo(ashenSpeeds.common * 0.4);
    expect(pace(0.2)).toBeGreaterThan(ashenSpeeds.common * 0.6);
    expect(pace(0.2)).toBe(ashenSpeeds.common);
});

it("stops at half its full health in one blow", async () => {
    const { pace, hit } = await openRun();
    hit(30);
    expect(pace(0.1)).toBe(0);
    expect(pace(0.6)).toBe(ashenSpeeds.common);
});

it("uses full health even after an earlier wound", async () => {
    const { pace, hit } = await openRun();
    hit(20);
    pace(0.9);
    hit(20);
    expect(pace(0.1)).toBeCloseTo(ashenSpeeds.common * 0.4);
});

it("loses the same distance when the room changes rate during the ease", () => {
    //  A second at 2.5 m/s, losing 60% for 0.2 s and 30% on average
    //  over the next 0.2 s. Some steps straddle the ends of both spans.
    for (const rate of [8, 20, 30, 60]) {
        for (const after of [rate, 24]) {
            let distance = 0;
            for (let t = 0; t < 1 - 1e-8;) {
                const dt = Math.min(1 - t, 1 / (t < 0.25 ? rate : after));
                distance += 2.5 * dt * readCommonPace(t, dt);
                t += dt;
            }
            expect(distance).toBeCloseTo(2.05, 6);
        }
    }
});

it("cancels a common's bite on any hit in its tell, and pushes it back 0.6 m on the room", async () => {
    //  Noon on the open meadow, clear of the Pine: no creature but this one.
    const night = await openNight({ second: 600 });
    const writer = requireAuthority(night.world);
    const at = (x: number, z: number): [number, number, number] => [
        x,
        readGroundHeight(night.world, x, z),
        z,
    ];
    const character = spawn(writer, {
        position: at(20, 20),
        traits: [
            TargetableTrait({ faction: Faction.Friendly }),
            HealthTrait({ current: 100, maximum: 100 }),
        ],
    });
    const common = spawn(writer, {
        position: at(20 + commonPlant.plantAt, 20),
        traits: [
            ...createShadeTraits(ShadeKind.Shade, null),
            TargetableTrait,
            HealthTrait({ current: 300, maximum: 300 }),
            ChaseTrait({ target: character, speed: 0, reach: 2.4 }),
        ],
    });
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) =>
            expect(
                stepClaw(step, common, { target: character, mayStrike: true }),
            ).toBe(true),
    );
    night.step(0.3);
    expect(common.has(CastingTrait)).toBe(true);
    const before = readX(common);
    //  One health of three hundred: far under the flinch's share.
    dealDamage(requireAuthority(night.world), common, {
        amount: 1,
        source: character,
    });
    //  Inside its hold after the push, before its chase turns it back in.
    night.step(0.3);
    expect(common.has(CastingTrait)).toBe(false);
    expect(readX(common) - before).toBeGreaterThan(commonPlant.pushBack - 0.1);
    expect(readX(common) - before).toBeLessThan(commonPlant.pushBack + 0.05);
    night.step(1);
    expect(character.get(HealthTrait)?.current).toBe(100);
});

/** A common on the beat planted at Ada's side, its bite a tick short of
 *  its release. */
async function standOnBeat(isOnBeat = true) {
    const night = await openNight({ second: 600 });
    const writer = requireAuthority(night.world);
    const at = (x: number, z: number): [number, number, number] => [
        x,
        readGroundHeight(night.world, x, z),
        z,
    ];
    const character = spawn(writer, {
        position: at(20, 20),
        traits: [
            TargetableTrait({ faction: Faction.Friendly }),
            HealthTrait({ current: 100, maximum: 100 }),
        ],
    });
    addTellClock(writer, character);
    function addCommon(x: number, z: number) {
        const common = spawn(writer, {
            position: at(x, z),
            traits: [
                ...createShadeTraits(ShadeKind.Shade, null),
                TargetableTrait,
                HealthTrait({ current: 300, maximum: 300 }),
                ChaseTrait({ target: character, speed: 0, reach: 2.4 }),
            ],
        });
        //  On the beat, which lunges it at its release; off it, as a common
        //  hunts that no beat leads.
        if (isOnBeat) huntOnBeat(writer, common, character);
        return common;
    }
    const common = addCommon(20 + commonPlant.plantAt, 20);
    const run = (system: (step: AuthoritativeStep) => void) =>
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            system,
        );
    return { night, character, common, run, addCommon };
}

async function standAtRelease(isOnBeat = true) {
    const { night, character, common, run } = await standOnBeat(isOnBeat);
    run((step) =>
        expect(
            stepClaw(step, common, { target: character, mayStrike: true }),
        ).toBe(true),
    );
    let left = Infinity;
    for (let tick = 0; tick < 120 && left > 1 / 60 + 1e-9; tick++)
        run((step) => {
            const cast = common.get(CastingTrait);
            left = cast ? readSecondsUntil(step, cast.releaseAtSeconds) : 0;
        });
    expect(common.has(CastingTrait)).toBe(true);
    return { night, character, common, run, before: readX(common) };
}

it("lunges no common a hit cancels on its release's own tick: the push-back is its only shove", async () => {
    const { night, character, common, before } = await standAtRelease();
    dealDamage(requireAuthority(night.world), common, {
        amount: 1,
        source: character,
    });
    night.step(1 / 60);
    night.step(0.3);
    expect(common.has(CastingTrait)).toBe(false);
    expect(readX(common) - before).toBeGreaterThan(commonPlant.pushBack - 0.1);
    expect(character.get(HealthTrait)?.current).toBe(100);
});

it("lunges no common whose bite the engine cancels on its release's tick, as for a lost ability", async () => {
    const { night, character, common, before } = await standAtRelease();
    revokeAbilities(requireAuthority(night.world), common, "shade");
    night.step(1 / 60);
    night.step(0.3);
    expect(common.has(CastingTrait)).toBe(false);
    expect(Math.abs(readX(common) - before)).toBeLessThan(0.05);
    expect(character.get(HealthTrait)?.current).toBe(100);
});

it("lunges no common at another ability's release, only its bite's", async () => {
    const { night, common, run } = await standOnBeat();
    const before = readX(common);
    run((step) =>
        emitEvent(
            step,
            CastEndedEvent,
            { ability: "another", end: CastEnd.Released },
            { entity: common },
        ),
    );
    night.step(0.3);
    expect(Math.abs(readX(common) - before)).toBeLessThan(0.05);
});

it("lunges a common off the beat at its release, as a siege's common hunts", async () => {
    const { night, common, before } = await standAtRelease(false);
    night.step(1 / 60);
    night.step(0.3);
    expect(common.has(CastingTrait)).toBe(false);
    //  West, in at the player 2.4 m west of it.
    expect(before - readX(common)).toBeGreaterThan(0.2);
});

it.each([1, 2])(
    "faces its player through its lunge though its hunt points its chase away %i ticks after the release, and turns to its movement after",
    async (ticks) => {
        const { night, character, common, run } = await standAtRelease(false);
        const writer = requireAuthority(night.world);
        //  As every common spawns: turned to its movement.
        setTrait(writer, common, ChaseTrait, { orientToMovement: true });
        night.step(1 / 60);
        expect(common.has(CastingTrait)).toBe(false);
        for (let tick = 1; tick < ticks; tick++) night.step(1 / 60);
        //  Its own rule sends it off east, away from her, as a siege's
        //  tender sends a common back to its siege when a slot frees.
        const from = common.get(TransformTrait)?.position;
        if (!from) throw new Error("No place.");
        const away = spawn(writer, {
            position: [
                from.x + 6,
                readGroundHeight(night.world, from.x + 6, from.z),
                from.z,
            ],
        });
        run((step) =>
            setTrait(step, common, ChaseTrait, { target: away, speed: 3 }),
        );
        const readTurn = () => {
            const at = common.get(TransformTrait);
            const to = character.get(TransformTrait)?.position;
            if (!at || !to) throw new Error("No place.");
            const facing = new Vector3(0, 0, -1).applyQuaternion(at.rotation);
            const toward = new Vector3(
                to.x - at.position.x,
                0,
                to.z - at.position.z,
            );
            return facing.setY(0).angleTo(toward);
        };
        let turned = 0;
        for (let tick = 0; tick < 12; tick++) {
            night.step(1 / 60);
            turned = Math.max(turned, readTurn());
        }
        expect(turned).toBeLessThan(Math.PI / 6);
        night.step(0.5);
        expect(common.get(ChaseTrait)?.orientToMovement).toBe(true);
    },
);

it("hands its chase's turn back on the first tick its lunge's hold has run", async () => {
    const { night, common } = await standAtRelease(false);
    setTrait(requireAuthority(night.world), common, ChaseTrait, {
        orientToMovement: true,
    });
    night.step(1 / 60);
    const until = common.get(CommonLungeTrait)?.untilAtSeconds ?? -1;
    expect(until).toBeGreaterThan(0);
    //  The world's clock after a step reads the next step's moment, so
    //  the hold is due on the step after it reads none left.
    let isDue = false;
    for (let tick = 0; tick < 40; tick++) {
        night.step(1 / 60);
        expect(common.get(ChaseTrait)?.orientToMovement).toBe(isDue);
        if (isDue) break;
        isDue = readSecondsUntil(night.world, until) <= 0;
    }
    expect(common.has(CommonLungeTrait)).toBe(false);
});

it("walks a common off the beat on through its tell as the player backs off", async () => {
    const { night, character, common, run } = await standOnBeat(false);
    run((step) =>
        expect(
            stepClaw(step, common, { target: character, mayStrike: true }),
        ).toBe(true),
    );
    expect(common.has(CastingTrait)).toBe(true);
    const before = readX(common);
    const at = character.get(TransformTrait)?.position;
    if (!at) throw new Error("No place.");
    run((step) => {
        editTrait(step, character, TransformTrait).position.x = at.x - 1;
    });
    for (let tick = 0; tick < 20 && common.has(CastingTrait); tick++)
        night.step(1 / 60);
    expect(common.has(CastingTrait)).toBe(true);
    //  A third of a second at its run or under, short of its plant.
    expect(before - readX(common)).toBeGreaterThan(0.5);
    expect(before - readX(common)).toBeLessThan(1.05);
});

it.each([0, 0.3, 0.6])(
    "keeps a waiting common's warning when a turn opens %s s after a hit",
    async (age) => {
        const { night, character, common, addCommon } = await standOnBeat();
        const writer = requireAuthority(night.world);
        //  Hold the turn while the common waits on the outer ring.
        setTrait(writer, character, TellClockTrait, { endAtSeconds: 5 });
        editTrait(writer, common, TransformTrait).position.x = 24.5;
        night.step(1);
        dealDamage(writer, common, { amount: 5, source: character });
        if (age > 0) night.step(age);
        //  Put it on the point, independent of the phase of its sway.
        const point = common.get(CommonWaitTrait)?.point;
        if (!point) throw new Error("No waiting place.");
        editTrait(writer, common, TransformTrait).position.copy(
            point.get(TransformTrait)!.position,
        );
        setTrait(writer, common, CommonWaitTrait, {
            isThere: true,
            thereAtSeconds: 0.1,
        });
        const other = addCommon(20, 25);
        setTrait(writer, character, TellClockTrait, { endAtSeconds: -1 });
        night.step(1 / 60);
        const picked = age > 0.5;
        expect(readHoldsTurn(character, common)).toBe(picked);
        expect(readHoldsTurn(character, other)).toBe(!picked);
        expect(common.has(CommonFeintTrait)).toBe(picked);
        if (picked) expect(common.get(ChaseTrait)?.speed).toBe(0);
    },
);

it("picks no common the clock would choose on the tick a hit flinches it", async () => {
    const { night, character, common } = await standOnBeat();
    //  Half its full health stops it.
    dealDamage(requireAuthority(night.world), common, {
        amount: 150,
        source: character,
    });
    night.step(1 / 60);
    expect(readHoldsTurn(character, common)).toBe(false);
});

it("picks a ready common over a nearer one still in its notice's pause", async () => {
    const { night, character, common, addCommon } = await standOnBeat();
    const writer = requireAuthority(night.world);
    const farther = addCommon(20, 24);
    addTrait(writer, common, DeepNoticeHoldTrait);
    night.step(1 / 60);
    expect(readHoldsTurn(character, farther)).toBe(true);
    expect(readHoldsTurn(character, common)).toBe(false);
});

it("hands the turn from a common in its notice's pause to one that comes ready after it", async () => {
    const { night, character, common, addCommon } = await standOnBeat();
    const writer = requireAuthority(night.world);
    //  Alone and in its pause, it is the next.
    addTrait(writer, common, DeepNoticeHoldTrait);
    night.step(1 / 60);
    expect(readHoldsTurn(character, common)).toBe(true);
    const farther = addCommon(20, 24);
    //  Freed at once; handed on once the stagger since its pick has run.
    night.step(1 / 60);
    expect(readHoldsTurn(character, common)).toBe(false);
    night.step(startingKnobs.beat.staggerSeconds);
    expect(readHoldsTurn(character, farther)).toBe(true);
    expect(readHoldsTurn(character, common)).toBe(false);
});

/** Whether `common` holds a turn on `character`'s tell clock. */
function readHoldsTurn(character: Entity, common: Entity) {
    const clock = character.get(TellClockTrait);
    return !!clock && holdsTurn(clock, common);
}

/** Metres east of the origin `entity` stands. */
const readX = (entity: Entity) => entity.get(TransformTrait)?.position.x ?? 0;

/** A thrower at 40 health, the night to level 5's, 10 m from Ada at noon
 *  on the open meadow, and the steps that wind it up, hit it and count
 *  its brands. */
async function standThrower() {
    const night = await openNight({ second: 600 });
    const writer = requireAuthority(night.world);
    const at = (x: number, z: number): [number, number, number] => [
        x,
        readGroundHeight(night.world, x, z),
        z,
    ];
    const character = spawn(writer, {
        position: at(20, 20),
        traits: [
            TargetableTrait({ faction: Faction.Friendly }),
            HealthTrait({ current: 100, maximum: 100 }),
        ],
    });
    const thrower = spawn(writer, {
        position: at(30, 20),
        scale: readShadeScale(ShadeKind.Caster),
        traits: [
            ...createShadeTraits(ShadeKind.Caster, null),
            TargetableTrait,
            HealthTrait({ current: 40, maximum: 40 }),
            ChaseTrait({ target: character, speed: 0, reach: 25 }),
        ],
    });
    const run = (system: (step: AuthoritativeStep) => void) =>
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            system,
        );
    const brands = createQuery(AbilityProjectileTrait);
    return {
        night,
        thrower,
        /** Starts a wind-up at Ada, or drops the one under way. */
        windUp: (target: Entity | null = character) =>
            run((step) =>
                stepClaw(step, thrower, { target, mayStrike: !!target }),
            ),
        /** Drops the wind-up under way and starts another in one step, as
         *  a cast that fizzles at its release and a hunt that winds up
         *  again before the flinch's next read do. */
        replaceWindUp: () =>
            run((step) => {
                cancelCast(step, thrower);
                stepClaw(step, thrower, { target: character, mayStrike: true });
            }),
        hit: (amount: number) =>
            dealDamage(requireAuthority(night.world), thrower, {
                amount,
                source: character,
            }),
        /** Brands launched or in flight. */
        countBrands: () => night.world.query(brands).length,
        /** Runs past the brand's release and its rest, so the next
         *  wind-up may start. */
        throwOut: () => night.step(blowSeconds.thrower.windUp + 0.1),
        restOut: () => night.step(blowSeconds.thrower.rest + 0.1),
    };
}

it("breaks a thrower's throw on a heavy hit, then throws its next brand through one", async () => {
    const { night, thrower, windUp, hit, countBrands, throwOut } =
        await standThrower();
    windUp();
    night.step(0.9);
    //  A quarter of its health, late in its 1.2 s wind-up.
    hit(10);
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(false);
    expect(isBraced(thrower)).toBe(true);
    night.step(0.5);
    expect(countBrands()).toBe(0);
    windUp();
    night.step(0.3);
    hit(10);
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(true);
    throwOut();
    expect(countBrands()).toBe(1);
    expect(isBraced(thrower)).toBe(false);
});

it("breaks a thrower's next throw again once a brand left its hand", async () => {
    const { night, thrower, windUp, hit, throwOut, restOut } =
        await standThrower();
    windUp();
    night.step(0.3);
    hit(10);
    night.step(0.5);
    windUp();
    throwOut();
    restOut();
    windUp();
    night.step(0.3);
    expect(thrower.has(CastingTrait)).toBe(true);
    hit(10);
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(false);
});

it("ends a thrower's brace when its braced wind-up drops by itself", async () => {
    const { night, thrower, windUp, hit } = await standThrower();
    windUp();
    night.step(0.3);
    hit(10);
    night.step(0.5);
    windUp();
    night.step(0.2);
    expect(isBraced(thrower)).toBe(true);
    //  Its target gone, as a player who steps inside the light.
    windUp(null);
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(false);
    expect(isBraced(thrower)).toBe(false);
    windUp();
    night.step(0.3);
    hit(10);
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(false);
});

it("throws a thrower's brand through a light hit, holding it nowhere", async () => {
    const { night, thrower, windUp, hit, countBrands, throwOut } =
        await standThrower();
    windUp();
    night.step(0.3);
    hit(5);
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(true);
    expect(thrower.has(ShadeFlinchTrait)).toBe(false);
    expect(isBraced(thrower)).toBe(false);
    throwOut();
    expect(countBrands()).toBe(1);
});

it("throws no brand from a thrower a hit kills mid-wind-up, braced or not", async () => {
    for (const isBracedFirst of [false, true]) {
        const { night, thrower, windUp, hit, countBrands, throwOut } =
            await standThrower();
        if (isBracedFirst) {
            windUp();
            night.step(0.3);
            hit(10);
            night.step(0.5);
            expect(isBraced(thrower)).toBe(true);
        }
        windUp();
        night.step(1.1);
        hit(40);
        night.step(1 / 60);
        //  Its death answers the hit, never a shrug or a cry.
        expect(
            readHeldEvents(night.world, ThrowHitEvent, { entity: thrower }),
        ).toEqual([]);
        throwOut();
        expect(countBrands()).toBe(0);
    }
});

it("ends a thrower's brace with its own wind-up, though another starts in the same step", async () => {
    const { night, thrower, windUp, replaceWindUp, hit } = await standThrower();
    windUp();
    night.step(0.3);
    hit(10);
    night.step(0.5);
    windUp();
    night.step(1 / 60);
    expect(isBraced(thrower)).toBe(true);
    replaceWindUp();
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(true);
    expect(isBraced(thrower)).toBe(false);
    //  The new wind-up is unbraced, so a quarter of its health breaks it.
    hit(10);
    night.step(1 / 60);
    expect(thrower.has(CastingTrait)).toBe(false);
});

//  The room breaks a throw a step after it judges the shot, so every page
//  plays the thrower's answer to a hit from this verdict, never from the
//  state it draws.
it("tells every page whether a thrower's throw went on through each hit, a break ending it for the step", async () => {
    const { night, thrower, windUp, hit } = await standThrower();
    const verdicts = () =>
        readHeldEvents(night.world, ThrowHitEvent, { entity: thrower }).map(
            ({ isShrugged }) => isShrugged,
        );
    windUp();
    night.step(0.3);
    const request = thrower.get(CastingTrait)?.request;
    //  An eighth of its 40 health: the throw goes on.
    hit(5);
    night.step(1 / 60);
    expect(verdicts()).toEqual([true]);
    //  It names the cast that went on, so a page flares that one's brand.
    expect(
        readHeldEvents(night.world, ThrowHitEvent, { entity: thrower })[0]
            ?.request,
    ).toBe(request);
    //  A quarter breaks it, and a light hit after it in the step is no
    //  shrug.
    hit(10);
    hit(5);
    night.step(1 / 60);
    expect(verdicts().slice(-2)).toEqual([false, false]);
    night.step(0.6);
    //  Out of a wind-up, a hit's verdict is a cry.
    hit(5);
    night.step(1 / 60);
    expect(verdicts().at(-1)).toBe(false);
});

//  A recorded hit clip shows the creature recoiling on still feet, so the
//  room holds a runner and a thrower, and a common on a hard hit. The
//  heavy and a guardian flinch and keep coming: a stumble once a window
//  slows them, a hit inside it slows them less, and none stands them. The
//  Warden, which only a stopped strike staggers, never stumbles from a hit.

/** A creature of `kind` as a night spawns it, at `health`, walking from
 *  30 m at the lantern, the metres it walks over the next seconds, and a
 *  hit on it from its side. */
async function openWalker(kind: ShadeKind, health: number) {
    const night = await openNight({ second: nightStart + 10 });
    night.step(1 / 60);
    const [lantern] = night.world.query(lanternQuery);
    const writer = requireAuthority(night.world);
    const creature = spawn(writer, {
        position: [30, 0, 0],
        scale: readShadeScale(kind),
        traits: [
            ...createShadeTraits(kind, lantern),
            HealthTrait({ current: health, maximum: health }),
            ChaseTrait({
                speed: ashenSpeeds.common,
                reach: 1,
                target: lantern,
            }),
        ],
    });
    night.step(0.5);
    const sources = [
        spawn(writer, { position: [30, 0, 5], traits: [] }),
        spawn(writer, { position: [30, 0, -5], traits: [] }),
    ];
    const readPlace = () => creature.get(TransformTrait)!.position.clone();
    return {
        creature,
        sources,
        night,
        /** Metres it walks over the next `seconds`. */
        walk: (seconds: number) => {
            const from = readPlace();
            night.step(seconds);
            return readPlace().distanceTo(from);
        },
        /** A hit of `amount` from the first shooter, or the second, read
         *  on the room's next step, which still walks it: its clip starts
         *  on the tick after. */
        hit: (amount: number, shooter = 0) => {
            dealDamage(requireAuthority(night.world), creature, {
                amount,
                source: sources[shooter],
            });
            night.step(1 / 60);
        },
    };
}

it("stands a thrower still through a light hit's clip, then walks on", async () => {
    const { walk, hit } = await openWalker(ShadeKind.Caster, 60);
    //  A twelfth of its health: too light for the flinch rule.
    hit(5);
    expect(walk(0.45)).toBeLessThan(0.01);
    walk(0.1);
    expect(walk(0.3)).toBeGreaterThan(0.5);
});

it("stands a flame-biter still on a light body hit on its way to the lantern", async () => {
    const { creature, night, hit } = await openWalker(ShadeKind.Shade, 30);
    addTrait(requireAuthority(night.world), creature, SiegeShadeTrait, {
        isFlameBiter: true,
    });
    hit(5);
    night.step(0.1);
    expect(creature.get(ChaseTrait)?.speed).toBe(0);
    expect(creature.get(OneShotClipTrait)?.name).toMatch(/^hit-(left|right)$/);
    expect(creature.has(UpperBodyClipTrait)).toBe(false);
    night.step(0.5);
    expect(creature.get(ChaseTrait)?.speed).toBeGreaterThan(0);
});

it("keeps full pace through a body hit that takes no health", async () => {
    const { creature, night, hit } = await openWalker(ShadeKind.Shade, 60);
    hit(0);
    night.step(0.1);
    expect(creature.get(ChaseTrait)?.speed).toBeCloseTo(ashenSpeeds.common);
});

it("keeps walking through two players' body hits on one step", async () => {
    const { creature, sources, night, walk } = await openWalker(
        ShadeKind.Shade,
        60,
    );
    for (const source of sources)
        dealDamage(requireAuthority(night.world), creature, {
            amount: 15,
            source,
        });
    night.step(1 / 60);
    expect(creature.get(ChaseTrait)?.speed).toBeCloseTo(
        ashenSpeeds.common * 0.4,
    );
    expect(creature.get(OneShotClipTrait)?.name).toBeFalsy();
    expect(walk(0.4)).toBeGreaterThan(0.5);
});

it("does not extend a slow or start one early", async () => {
    const { creature, night, hit } = await openWalker(ShadeKind.Shade, 60);
    hit(5);
    const start = creature.get(ShadeFlinchTrait)?.slowedAtSeconds;
    night.step(0.2);
    hit(5);
    night.step(0.2);
    hit(5);
    expect(creature.get(ShadeFlinchTrait)?.slowedAtSeconds).toBe(start);
    expect(creature.get(ChaseTrait)?.speed).toBeCloseTo(ashenSpeeds.common);
});

it("stops at half full health during the rest after a head hit", async () => {
    const { creature, night, hit } = await openWalker(ShadeKind.Shade, 60);
    hit(5);
    night.step(0.9);
    dealDamage(requireAuthority(night.world), creature, {
        amount: 10,
        zone: CreatureZone.Core,
        baseAmount: 5,
        appliedZoneScale: 2,
    });
    //  The recoil has ended but the longer flinch rest has not.
    night.step(0.9);
    hit(30);
    night.step(0.1);
    expect(creature.get(HealthTrait)?.current).toBe(15);
    expect(creature.get(ChaseTrait)?.speed).toBe(0);
    expect(creature.get(OneShotClipTrait)?.name).toMatch(/^hit-(left|right)$/);
});

it("stops on a light head hit even during a body hit's rest", async () => {
    const { creature, night, hit } = await openWalker(ShadeKind.Shade, 60);
    hit(5);
    dealDamage(requireAuthority(night.world), creature, {
        amount: 3,
        zone: CreatureZone.Core,
        baseAmount: 3,
        appliedZoneScale: 1,
    });
    night.step(1 / 60);
    expect(creature.get(ChaseTrait)?.speed).toBe(0);
});

/** Metres a heavy at its pace covers in `seconds` at `share` of it. */
const heavyMetres = (seconds: number, share = 1) =>
    ashenSpeeds.heavy * share * seconds;
const stumble = heavyKnocks[HeavyKnock.Stumble];
const glance = heavyKnocks[HeavyKnock.Glance];

it.each([ShadeKind.Breaker, ShadeKind.Guardian])(
    "flinches a %s on a light hit's stumble and keeps it coming, slowed, then at its pace",
    async (kind) => {
        const { walk, hit } = await openWalker(kind, 900);
        hit(10);
        const slowed = walk(0.4);
        //  Never stood: it keeps coming through the flinch.
        expect(slowed).toBeGreaterThan(
            heavyMetres(0.4, stumble.paceShare) * 0.8,
        );
        expect(slowed).toBeLessThan(heavyMetres(0.4, stumble.paceShare) * 1.2);
        walk(0.2);
        expect(walk(0.3)).toBeCloseTo(heavyMetres(0.3), 1);
    },
);

it("ends a heavy's stumble once its flinch has shown, so every page and its zones walk it on", async () => {
    const { creature, walk, hit } = await openWalker(ShadeKind.Breaker, 900);
    hit(10);
    expect(creature.get(ShadeHitTrait)?.atSeconds ?? -1).toBeGreaterThan(0);
    walk(heavyFlinchSeconds + 0.05);
    expect(creature.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
});

it("stumbles a heavy once a window: a hit inside it slows it a little, one after stumbles it again", async () => {
    const { creature, walk, hit } = await openWalker(ShadeKind.Breaker, 900);
    hit(10);
    walk(0.9);
    hit(10);
    //  Inside the window: no stumble noted, a glance's slight check.
    expect(creature.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
    const glanced = walk(0.3);
    expect(glanced).toBeGreaterThan(heavyMetres(0.3, glance.paceShare) * 0.9);
    expect(glanced).toBeLessThan(heavyMetres(0.3) * 0.95);
    walk(heavyStumbleSeconds - 1.2);
    hit(10);
    expect(walk(0.4)).toBeLessThan(heavyMetres(0.4, stumble.paceShare) * 1.2);
});

it("stumbles a heavy once a window however many shoot it", async () => {
    const { creature, walk, hit } = await openWalker(ShadeKind.Breaker, 900);
    hit(10, 0);
    walk(0.9);
    //  A second player's hit inside the first's window glances too.
    hit(10, 1);
    expect(creature.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
    expect(walk(0.3)).toBeGreaterThan(heavyMetres(0.3, glance.paceShare) * 0.9);
});

it("stumbles a heavy on a hit the flinch rule checks it for, inside the window, slowed and never stood, and starts the window again", async () => {
    const { walk, hit } = await openWalker(ShadeKind.Breaker, 900);
    hit(10);
    walk(0.9);
    //  A third of its health: the flinch rule's check, 0.6 s of it.
    hit(300);
    const checked = walk(0.55);
    expect(checked).toBeGreaterThan(heavyMetres(0.55, stumble.paceShare) * 0.8);
    expect(checked).toBeLessThan(heavyMetres(0.55, stumble.paceShare) * 1.2);
    walk(heavyStumbleSeconds - 1.2);
    //  Its own window, from the checked hit: this one glances.
    hit(10);
    expect(walk(0.3)).toBeGreaterThan(heavyMetres(0.3, glance.paceShare) * 0.9);
});

it("walks a heavy under steady start-revolver fire at most of its pace", async () => {
    const { walk, hit } = await openWalker(ShadeKind.Breaker, 9000);
    let travel = 0;
    for (let shot = 0; shot < 6; shot++) {
        hit(10);
        travel += walk(0.8 - 1 / 60);
    }
    //  4.8 s of fire: one stumble and two glances each 2.4 s window.
    expect(travel).toBeGreaterThan(heavyMetres(4.8) * 0.75);
    expect(travel).toBeLessThan(heavyMetres(4.8) * 0.95);
});

it("walks the Warden on through every hit: only a stopped strike staggers it", async () => {
    const { creature, walk, hit } = await openWalker(ShadeKind.Warden, 900);
    hit(10);
    expect(walk(0.4)).toBeGreaterThan(0.6);
    //  No stumble noted, so no page plays one and its zones stand as drawn.
    expect(creature.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
});

/** A common on the beat `away` metres past its plant from a player, and
 *  a light hit's step, as `openWalker` deals it. */
async function standHunter(away: number) {
    const { night, common, run } = await standOnBeat();
    run((step) => {
        editTrait(step, common, TransformTrait).position.x += away;
        editTrait(step, common, ChaseTrait).speed = ashenSpeeds.common;
    });
    const readPlace = () => common.get(TransformTrait)!.position.clone();
    return {
        walk: (seconds: number) => {
            const start = readPlace();
            night.step(seconds);
            return readPlace().distanceTo(start);
        },
        hit: () => {
            dealDamage(requireAuthority(night.world), common, { amount: 5 });
            night.step(1 / 60);
        },
    };
}

it("keeps a common circling at its plant through a light hit", async () => {
    const { walk, hit } = await standHunter(0);
    walk(1);
    hit();
    expect(walk(0.45)).toBeGreaterThan(0.1);
});

it("walks a common on between its recoils under a 0.4 s gun, from one shooter or two", async () => {
    const { walk, hit } = await openWalker(ShadeKind.Shade, 6000);
    let travel = 0;
    //  2.4 s of hits 0.2 s apart from two shooters in turn, as two
    //  double-action revolvers fire: it recoils once each 0.8 s window.
    for (let shot = 0; shot < 12; shot++) {
        hit(5, shot % 2);
        travel += walk(0.2 - 1 / 60);
    }
    //  Repeated hits never extend the slow. Even excluding each hit's
    //  step the walker covers over two thirds of its usual distance.
    expect(travel).toBeGreaterThan((2.4 * 3.2 * 2) / 3);
});

it("recoils a common on each hit of a gun whose cycle is its recoil window", async () => {
    const { creature, night, hit } = await openWalker(ShadeKind.Shade, 6000);
    const starts = new Set<number>();
    for (let shot = 0; shot < 4; shot++) {
        hit(5);
        night.step(1 / 60);
        starts.add(creature.get(ShadeFlinchTrait)?.slowedAtSeconds ?? -1);
        night.step(recoilRestSeconds - 2 / 60);
    }
    expect(starts.size).toBe(4);
});

it("stumbles a heavy again on the hit that lands as its window ends, under a gun whose cycle divides it", async () => {
    const { creature, walk, hit } = await openWalker(ShadeKind.Breaker, 900);
    const notes = new Set<number>();
    //  The start revolver's 0.8 s cycle: the fourth hit lands 2.4 s on.
    for (let shot = 0; shot < 4; shot++) {
        hit(10);
        const noted = creature.get(ShadeHitTrait)?.atSeconds ?? -1;
        if (noted >= 0) notes.add(noted);
        walk(0.8 - 1 / 60);
    }
    expect(notes.size).toBe(2);
});
