// @vitest-environment node
import { expect, it } from "vitest";
import { shadeDeathSeconds } from "../../src/creatures/shadeHits";
import {
    commonHitEmbers,
    shadeDeathAsh,
    shadeDeathEmbers,
    shadeHitAsh,
    shadeDeathCore,
    shadeHitCore,
    shadeHitEmbers,
    shadeHitFlash,
    shadeWeakSpotCore,
    groundShotDust,
    shotAsh,
    shotCore,
    shotEmbers,
    shotFlash,
    shotWeakSpotCore,
} from "../../src/effects/effectFiles";
import { creatureFiles } from "../../src/creatures/kinds";
import {
    playDeathBurst,
    readBurstScale,
    shadeEffects,
    shadeImpacts,
} from "../../src/effects/shadeBursts";
import { ShadeKind, shadeSurfaces } from "../../src/night/shades";

//  What the scene's `<Impacts>` plays where a shot strikes a creature: a
//  small sharp mark from the point the shot touched, which the herd no
//  longer plays for a shot.

it("plays a common's small flash, its white-hot point, ten sparks and four flakes of char on its body, and the weak spot's gold and fuller on its head", () => {
    const body = shadeImpacts[shadeSurfaces.shade.body]?.bursts ?? [];
    expect(body.map(({ effect }) => effect)).toEqual([
        shotFlash,
        shotCore,
        shotEmbers,
        shotAsh,
    ]);
    expect(body.map(({ count }) => count)).toEqual([1, 1, 10, 4]);
    expect(body.every(({ color }) => color === undefined)).toBe(true);
    const core = shadeImpacts[shadeSurfaces.shade.core]?.bursts ?? [];
    expect(core.map(({ count }) => count)).toEqual([2, 1, 16, 6]);
    //  Gold on the fire, and the ash stays black.
    expect(core.map(({ color }) => color !== undefined)).toEqual([
        true,
        true,
        true,
        false,
    ]);
});

/** The Ashen whose hit throws the core and the ash: the common, with the
 *  runner on its body, the thrower, the heavy and the guardian. The
 *  warden and the watcher keep their flash and sparks. */
const ashenThrowers = [
    ShadeKind.Shade,
    ShadeKind.Caster,
    ShadeKind.Breaker,
    ShadeKind.Guardian,
];

it("plays every creature's shot mark on its body, and on its core where it has one, the Ashen's point and char beside the flash and sparks", () => {
    for (const kind of Object.values(ShadeKind)) {
        const { body, core } = shadeSurfaces[kind];
        const isCored = ashenThrowers.includes(kind);
        for (const [surface, heart] of [
            [body, shotCore],
            ...(core ? [[core, shotWeakSpotCore] as const] : []),
        ] as const)
            expect(
                shadeImpacts[surface]?.bursts.map(({ effect }) => effect),
                surface,
            ).toEqual(
                isCored
                    ? [shotFlash, heart, shotEmbers, shotAsh]
                    : [shotFlash, shotEmbers],
            );
    }
});

it("starts every shot's mark at the point struck, never grown to the body, so a heavy's sits where the shot landed as a common's does", () => {
    for (const kind of Object.values(ShadeKind)) {
        const { body, core } = shadeSurfaces[kind];
        for (const surface of [body, ...(core ? [core] : [])])
            for (const burst of shadeImpacts[surface]?.bursts ?? [])
                expect(burst.scale, `${surface}`).toBeUndefined();
    }
});

it("keeps a shot's mark contained: sparks in a narrow cone toward the shooter within a metre and a quarter, gone in under 0.35 s, a flash smaller and briefer than a blow's, and half a heavy's old count", () => {
    for (const effect of [shotEmbers, shotAsh]) {
        const { object } = effect;
        const ps = object.ps as unknown as {
            shape: { type: string; angle: number };
            startLife: { b: number };
        };
        expect(ps.shape.type).toBe("cone");
        expect(ps.shape.angle).toBeLessThanOrEqual(0.5);
        //  A cone throws along its +z, turned half round to the burst's -z.
        expect(object.matrix?.[10]).toBe(-1);
        expect(ps.startLife.b).toBeLessThan(0.35);
    }
    expect(readEmberReach(shotEmbers)).toBeLessThan(1.25);
    expect(readStartSize(shotFlash)).toBeLessThan(readStartSize(shadeHitFlash));
    expect(readStartSize(shotCore)).toBeLessThan(readStartSize(shotFlash));
    expect(readStartSize(shotWeakSpotCore)).toBeGreaterThan(
        readStartSize(shotCore),
    );
    const heavy = shadeImpacts[shadeSurfaces[ShadeKind.Breaker].body]?.bursts;
    const particles = (heavy ?? []).reduce(
        (sum, { count }) => sum + (count ?? 0),
        0,
    );
    //  1 + 1 + 24 + 6 before.
    expect(particles).toBeLessThanOrEqual(16);
});

/** A colour's light, as the eye weighs its three channels. */
const readLight = ({ r, g, b }: { r: number; g: number; b: number }) =>
    0.2126 * r + 0.7152 * g + 0.0722 * b;

it("burns the core whiter and brighter than the flash, smaller, and out by a seventh of a second", () => {
    const core = shadeHitCore.object.ps as unknown as {
        startColor: { a: { r: number; g: number; b: number } };
        startSize: { b: number };
        startLife: { b: number };
    };
    const flash = shadeHitFlash.object.ps as unknown as typeof core;
    expect(readLight(core.startColor.a)).toBeGreaterThan(
        1.5 * readLight(flash.startColor.a),
    );
    expect(core.startColor.a.b / core.startColor.a.r).toBeGreaterThan(0.25);
    expect(core.startSize.b).toBeLessThan(flash.startSize.b);
    expect(core.startLife.b).toBeGreaterThan(flash.startLife.b);
    expect(core.startLife.b).toBeLessThanOrEqual(0.145);
});

it("throws a hit's ash out of the wound toward the shooter, down the burst's -z, a few flakes falling within a metre and a half", () => {
    const { object } = shadeHitAsh;
    const ps = object.ps as unknown as {
        shape: { type: string; angle: number };
        emissionBursts: unknown[];
    };
    expect(ps.shape.type).toBe("cone");
    expect(ps.shape.angle).toBeLessThan(1);
    //  A cone throws along its +z; the burst points the effect's -z along
    //  the hit's normal, so the emitter turns half round.
    expect(object.matrix?.[10]).toBe(-1);
    expect(ps.emissionBursts).toHaveLength(1);
    expect(readEmberReach(shadeHitAsh)).toBeLessThan(1.5);
});

it("lists every hit and shot effect for the scene's particles", () => {
    for (const effect of [
        shadeHitFlash,
        shadeHitCore,
        shadeHitAsh,
        shotFlash,
        shotCore,
        shotWeakSpotCore,
        shotEmbers,
        shotAsh,
        groundShotDust,
    ])
        expect(shadeEffects).toContain(effect);
});

it("grows a blow's burst to each kind's body, and gives the watcher no core", () => {
    for (const kind of Object.values(ShadeKind))
        expect(shadeSurfaces[kind].core === null, kind).toBe(
            kind === ShadeKind.Watcher,
        );
    expect(readBurstScale(ShadeKind.Breaker)).toBeGreaterThan(2);
    //  The 0.9 m body the embers were tuned on is 1; the common Ashen
    //  stands about twice it.
    expect(readBurstScale(ShadeKind.Shade)).toBeCloseTo(
        creatureFiles[ShadeKind.Shade].height / 0.9,
    );
});

it("burns a death's embers out with its body rather than after it, and throws about half a hundred", () => {
    const { emissionBursts, startLife } = shadeDeathEmbers.object.ps;
    const count = emissionBursts.reduce(
        (sum, { count: { value } }) => sum + value,
        0,
    );
    const lastBurst = Math.max(...emissionBursts.map(({ time }) => time));
    //  82 embers living to 2.1 s lingered half a second past the body.
    //  The body is gone at its unravel's end.
    expect(count).toBeLessThanOrEqual(50);
    expect(lastBurst + startLife.b).toBeLessThanOrEqual(
        shadeDeathSeconds + 0.15,
    );
});

/** The farthest an ember of `effect` ends from where it was thrown: from
 *  the edge of its sphere, at its top speed for its longest life, falling
 *  under its force the whole way. */
function readEmberReach(effect: { object: { ps: unknown } }) {
    const ps = effect.object.ps as {
        shape: { radius: number };
        startSpeed: { b: number };
        startLife: { b: number };
        behaviors: { type: string; magnitude?: { value: number } }[];
    };
    const fall = Math.abs(
        ps.behaviors.find(({ type }) => type === "ApplyForce")?.magnitude
            ?.value ?? 0,
    );
    const life = ps.startLife.b;
    return ps.shape.radius + ps.startSpeed.b * life + (fall * life * life) / 2;
}

//  A shot's embers on a common stay round the point it struck, where the
//  file's clouded its torso and legs at 3 m. Every other kind keeps the
//  file's.
it("throws a common's hit embers out of the wound at most 1.3 m from the point struck, a third of the file's reach, each half again as large as the file's", () => {
    expect((commonHitEmbers.object.ps.shape as { type: string }).type).toBe(
        "cone",
    );
    expect(readEmberReach(commonHitEmbers)).toBeLessThan(1.3);
    expect(readEmberReach(shadeHitEmbers)).toBeGreaterThan(3.5);
    const size = (effect: typeof commonHitEmbers) =>
        (effect.object.ps.startSize as { a: number }).a;
    expect(size(commonHitEmbers)).toBeGreaterThanOrEqual(
        1.5 * size(shadeHitEmbers),
    );
});

/** The start size of `effect`'s particles, the most the file gives. */
function readStartSize(effect: { object: { ps: unknown } }) {
    const { startSize } = effect.object.ps as {
        startSize: { value?: number; b?: number };
    };
    return startSize.b ?? startSize.value ?? 0;
}

it("burns a weak spot's core a third larger than a body hit's, and a kill's twice it, each sprite its own size", () => {
    const body = readStartSize(shadeHitCore);
    expect(readStartSize(shadeWeakSpotCore)).toBeGreaterThanOrEqual(1.3 * body);
    expect(readStartSize(shadeDeathCore)).toBeGreaterThanOrEqual(2 * body);
    const head = shadeImpacts[shadeSurfaces.shade.core]?.bursts ?? [];
    expect(head.map(({ effect }) => effect)).toContain(shotWeakSpotCore);
    for (const effect of [shadeWeakSpotCore, shadeDeathCore])
        expect(shadeEffects).toContain(effect);
});

/** A death's spawns, as the herd plays them for `kind`. */
function readDeath(kind: ShadeKind, color?: unknown) {
    const spawns: { effect: unknown; color?: unknown }[] = [];
    const spawner = {
        spawn: (effect: unknown, options: { color?: unknown }) =>
            spawns.push({ effect, ...options }),
    };
    playDeathBurst(
        spawner as never,
        { x: 1, y: 1.2, z: 3 },
        {
            kind,
            scale: readBurstScale(kind),
            color: color as never,
        },
    );
    return spawns;
}

it("opens an Ashen's death with the kill's white-hot core, in the kind's own colour where it has one, and the warden's and the watcher's with none", () => {
    const hue = { r: 0.4, g: 2.8, b: 0.4 };
    for (const kind of [
        ShadeKind.Shade,
        ShadeKind.Caster,
        ShadeKind.Breaker,
        ShadeKind.Guardian,
    ]) {
        const spawns = readDeath(kind, hue);
        const core = spawns.find(({ effect }) => effect === shadeDeathCore);
        expect(core?.color, kind).toBe(hue);
        expect(spawns.map(({ effect }) => effect)).toEqual(
            expect.arrayContaining([shadeDeathEmbers, shadeDeathAsh]),
        );
    }
    for (const kind of [ShadeKind.Warden, ShadeKind.Watcher])
        expect(
            readDeath(kind).map(({ effect }) => effect),
            kind,
        ).not.toContain(shadeDeathCore);
});
