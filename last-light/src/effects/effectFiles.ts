import brandSmokeFile from "./brand-smoke.json";
import brandCoreFile from "./brand-core.json";
import brandWakeFile from "./brand-wake.json";
import coalPopFile from "./coal-pop.json";
import shadeDeathAshFile from "./shade-death-ash.json";
import shadeDeathEmbersFile from "./shade-death-embers.json";
import shadeHitEmbersFile from "./shade-hit-embers.json";
import shadeHitFlashFile from "./shade-hit-flash.json";
import shadeWoundEmbersFile from "./shade-wound-embers.json";
import wardenEmbersFile from "./warden-embers.json";
import impactDustFile from "./impact-dust.json";

//  The effects whose sprites are PNGs beside them, each image named by its
//  file, as the library's effect files name theirs before they are packed.
//  The build serves each sprite as a file, so the first load's code carries
//  no picture, and the effects that share one, such as the spark, fetch it
//  once. Its request starts with the effect's parse under the loading
//  screen, which waits on it as on a data URI.

//  ponytail: an effect is handed to the engine with its images as URLs, so
//  each folder's sprites resolve here; the engine reading an effect's named
//  sprites itself would let the game use the installed files directly.

/** The images of an effect file: each a data URI, or the file name of a
 *  sprite beside it, such as `spark.png`. */
interface EffectImages {
    images: readonly { uuid: string; url: string }[];
}

/** `effect` with each image it names by a sprite's file at the URL the
 *  build serves that file at, from `sprites`, the folder's glob of its
 *  PNGs: a new record, the imported file left as it is. */
export function resolveEffectSprites<Effect extends EffectImages>(
    effect: Effect,
    sprites: Record<string, string>,
): Effect {
    return {
        ...effect,
        images: effect.images.map((image) => {
            if (image.url.startsWith("data:")) return image;
            const url = sprites[`./${image.url}`];
            if (url === undefined)
                throw new Error(
                    `An effect names the sprite ${image.url}, which is no PNG beside it: save the sprite in the effect's folder.`,
                );
            return { ...image, url };
        }),
    };
}

//  `no-inline`, since Vite puts a file under 4 kB in the code as base64,
//  which the spark's 1.9 kB is.
const sprites = import.meta.glob<string>("./*.png", {
    eager: true,
    query: "?url&no-inline",
    import: "default",
});

export const brandSmoke = resolveEffectSprites(brandSmokeFile, sprites);
export const brandCore = resolveEffectSprites(brandCoreFile, sprites);
/** The brand's wake, which takes the brand's shadow-wisps and spark. */
export const brandWake = resolveEffectSprites(brandWakeFile, sprites);
export const coalPop = resolveEffectSprites(coalPopFile, sprites);
export const shadeDeathAsh = resolveEffectSprites(shadeDeathAshFile, sprites);
export const shadeDeathEmbers = resolveEffectSprites(
    shadeDeathEmbersFile,
    sprites,
);
/** A shot's embers on every creature but the common, as the file cuts
 *  them; the brand's burst and the common's are cut from them. */
export const shadeHitEmbers = resolveEffectSprites(shadeHitEmbersFile, sprites);
export const shadeHitFlash = resolveEffectSprites(shadeHitFlashFile, sprites);
export const shadeWoundEmbers = resolveEffectSprites(
    shadeWoundEmbersFile,
    sprites,
);
/** The embers rising off the Pine's Warden while it stands, a few a
 *  second, `PineBossLight.tsx`'s. */
export const wardenEmbers = resolveEffectSprites(wardenEmbersFile, sprites);

/** What `recutBurst` changes of an effect: its particles' start colour,
 *  their size and each burst's count. */
interface BurstFields {
    object: {
        uuid: string;
        name?: string;
        matrix?: number[];
        ps: {
            shape?: unknown;
            startLife?: unknown;
            startColor: unknown;
            startSize: unknown;
            startSpeed: unknown;
            emissionBursts: { count: unknown }[];
        };
    };
}

/** How `recutBurst` cuts a burst: its start colour, in linear light past
 *  the bloom's threshold, its count, its particles' size, their speed,
 *  which sprays them over a wider sphere, and their life.
 *  `coneHalfAngleRadians` sprays them in a cone of that half-angle down the
 *  effect's -z, the way a burst's `direction` points it, in place of its
 *  sphere. */
interface BurstCut {
    color?: { r: number; g: number; b: number };
    count: number;
    size?: number;
    speed?: number;
    life?: number;
    coneHalfAngleRadians?: number;
}

/** `effect` recut for a burst of its own, such as the thrower's brand's:
 *  its particles start in `color` where given, `count` of them in one
 *  burst, at `size` times their size, `speed` times their speed and `life`
 *  times their life.
 *  Its uuid is its own, so the engine keeps it apart from the effect it is
 *  cut from.
 *  ponytail: a copy per look, since `SpellLook`'s impact takes no colour,
 *  count or spread of each effect as a burst's spawn does; options there
 *  would lift it. */
function recutBurst<Effect extends BurstFields>(
    effect: Effect,
    name: string,
    {
        color,
        count,
        size = 1,
        speed = 1,
        life = 1,
        coneHalfAngleRadians: angle,
    }: BurstCut,
): Effect {
    const recut = structuredClone(effect);
    recut.object.uuid = `${effect.object.uuid}-${name}`;
    const { ps } = recut.object;
    if (angle !== undefined) {
        ps.shape = {
            type: "cone",
            radius: 0.04,
            arc: Math.PI * 2,
            thickness: 1,
            angle,
            mode: 0,
            spread: 0,
            speed: { type: "ConstantValue", value: 1 },
        };
        //  A cone throws down its +z: turned half round about the upright,
        //  as the library's impact sparks are.
        recut.object.matrix = [
            -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1,
        ];
    }
    if (color) {
        const start = { ...color, a: 1 };
        ps.startColor = { type: "ColorRange", a: start, b: start };
    }
    scaleValue(ps.startSize, size);
    scaleValue(ps.startSpeed, speed);
    scaleValue(ps.startLife, life);
    ps.emissionBursts = ps.emissionBursts.slice(0, 1).map((burst) => ({
        ...burst,
        count: { type: "ConstantValue", value: count },
    }));
    return recut;
}

/** Scales a value of an effect's particles by `by`: a constant's, or
 *  each end of an interval's. */
function scaleValue(value: unknown, by: number) {
    if (by === 1 || typeof value !== "object" || value === null) return;
    const read = value as { a?: number; b?: number; value?: number };
    if (read.a !== undefined) read.a *= by;
    if (read.b !== undefined) read.b *= by;
    if (read.value !== undefined) read.value *= by;
}

/** The deep red a brand bursts in where it lands, a flash and embers past
 *  the bloom's threshold, as a hit's are: the tell's red, not a hit's
 *  orange, so it stays red at 25 m by day. */
const brandRed = { r: 3.4, g: 0.32, b: 0.07 };

/** The brand's burst: the hit's flash and embers in the brand's red, 90
 *  embers sprayed 1.6 times as fast, and the death's shreds of shadow, 10
 *  of them at under half their size. */
export const brandFlash = recutBurst(shadeHitFlash, "brand", {
    color: brandRed,
    count: 1,
});
export const brandEmbers = recutBurst(shadeHitEmbers, "brand", {
    color: brandRed,
    count: 90,
    speed: 1.6,
});
export const brandAsh = recutBurst(shadeDeathAsh, "brand", {
    count: 10,
    size: 0.45,
});

/** A shot's embers where it strikes a common: the file's at half their
 *  speed and 0.6 of their life, so the fastest ends within 1.3 m of the
 *  point, falling, where the file's reached 3.8 m and clouded a common's
 *  whole torso at 3 m, and 1.6 times their size, so fourteen read as
 *  flecks of fire at 15 m where two dozen of the file's read as dust.
 *  Thrown out of the wound in a cone 80 degrees round its facing, where
 *  the file's sphere started half of them inside the body, so they spread
 *  over the silhouette and never fly straight at the shooter alone.
 *  Every other kind keeps the file's. Estimates for the play check. */
export const commonHitEmbers = recutBurst(shadeHitEmbers, "common", {
    count: 14,
    size: 1.6,
    speed: 0.5,
    life: 0.6,
    coneHalfAngleRadians: 1.4,
});

/** The white-hot heart of a hit on an Ashen, in front of its orange
 *  flash: a little over half the flash's size and outlasting it, out by
 *  0.14 s, so the point the shot struck still shows as a spark of brighter
 *  fire than any the body burns once the muzzle's flash has gone. */
export const shadeHitCore = recutBurst(shadeHitFlash, "core", {
    color: { r: 4.2, g: 2.6, b: 1.25 },
    count: 1,
    size: 0.6,
    life: 1.3,
});

/** The core on a weak spot, which the hit's gold tints: a third larger
 *  than a body hit's, as the head's hit is the bigger answer. An estimate
 *  for the play check. */
export const shadeWeakSpotCore = recutBurst(shadeHitFlash, "weak-core", {
    color: { r: 4.2, g: 2.6, b: 1.25 },
    count: 1,
    size: 0.8,
    life: 1.3,
});

/** The core a kill opens its death with, the hit's answer larger: twice a
 *  body hit's core, as large as the flash, and outlasting it by half
 *  again, so the kill's ash bursts from a white-hot heart. An estimate for
 *  the play check. */
export const shadeDeathCore = recutBurst(shadeHitFlash, "death-core", {
    color: { r: 4.2, g: 2.6, b: 1.25 },
    count: 1,
    size: 1.2,
    life: 1.5,
});

/** The white of a hit's core, past the flash's orange. */
const coreWhite = { r: 4.2, g: 2.6, b: 1.25 };

//  A shot's mark on a creature, which the scene's `<Impacts>` plays where
//  the shot touched: a small sharp flash, a white-hot point, and a tight
//  jet of sparks and char thrown back out of the wound toward the
//  shooter, all from the point and gone in about a third of a second.
//  Hunt: Showdown's and Rust's hits read this way, a small spurt out of
//  the entry point rather than a cloud round the body (from memory, both).
//  No light, and about half the particles of the hit's burst before it.

/** A shot's flash: the hit's flash at three fifths of its size, briefer. */
export const shotFlash = recutBurst(shadeHitFlash, "shot", {
    count: 1,
    size: 0.6,
    life: 0.8,
});

/** A shot's white-hot point in front of its flash, smaller than it and
 *  outlasting it, so the spot struck still burns once the flash is gone. */
export const shotCore = recutBurst(shadeHitFlash, "shot-core", {
    color: coreWhite,
    count: 1,
    size: 0.4,
    life: 1.3,
});

/** The point on a weak spot, which the hit's gold tints: larger again. */
export const shotWeakSpotCore = recutBurst(shadeHitFlash, "shot-weak-core", {
    color: coreWhite,
    count: 1,
    size: 0.55,
    life: 1.3,
});

/** A shot's sparks: a tight cone out of the wound down the burst's -z,
 *  toward the shooter, falling within about a metre. */
export const shotEmbers = recutBurst(shadeHitEmbers, "shot", {
    count: 10,
    size: 1.3,
    speed: 0.6,
    life: 0.5,
    coneHalfAngleRadians: 0.5,
});

/** A shot's char flakes, the same cone's few, under half a second. */
export const shotAsh = recutBurst(shadeDeathAsh, "shot", {
    count: 4,
    size: 0.4,
    life: 0.4,
    coneHalfAngleRadians: 0.5,
});

/** What `groundShotDust` changes of each of the library dust's emitters. */
interface PresetEmitter {
    uuid: string;
    name: string;
    ps: {
        shape: { angle?: number };
        startLife: unknown;
        startSize: unknown;
        startSpeed: unknown;
        emissionBursts: { count: unknown }[];
        behaviors: {
            type: string;
            size?: { functions: { function: Record<string, number> }[] };
        }[];
    };
}

/** A shot's dust where it strikes the ground or a rock: the library's
 *  impact dust cut small, short and narrow, three puffs that grow to under
 *  twice their start in place of seven that swelled to over a metre, and
 *  its grit in the same cone. The engine's scuff or hole stays under it. */
export const groundShotDust = (() => {
    const dust = structuredClone(resolveEffectSprites(impactDustFile, sprites));
    dust.object.uuid = `${impactDustFile.object.uuid}-shot`;
    dust.object.name = "impact-dust:shot";
    for (const child of dust.object.children as unknown as PresetEmitter[]) {
        child.uuid = `${child.uuid}-shot`;
        const { ps } = child;
        ps.shape.angle = 0.35;
        if (child.name === "impact-dust:dust") {
            scaleValue(ps.startSize, 0.6);
            scaleValue(ps.startSpeed, 0.6);
            scaleValue(ps.startLife, 0.5);
            ps.emissionBursts = [
                {
                    ...ps.emissionBursts[0],
                    count: { type: "ConstantValue", value: 3 },
                },
            ];
            const grow = ps.behaviors.find(
                ({ type }) => type === "SizeOverLife",
            );
            if (grow?.size)
                grow.size.functions[0].function = {
                    p0: 0.8,
                    p1: 1.3,
                    p2: 1.6,
                    p3: 1.8,
                };
        } else {
            scaleValue(ps.startLife, 0.7);
            ps.emissionBursts = [
                {
                    ...ps.emissionBursts[0],
                    count: { type: "ConstantValue", value: 8 },
                },
            ];
        }
    }
    return dust;
})();

/** The flakes of char a hit knocks off an Ashen: the death's shreds at
 *  under half their size, a few thrown in a cone out of the wound toward
 *  the shooter, gone in under half a second, so the body reads as broken
 *  where the shot went in. */
export const shadeHitAsh = recutBurst(shadeDeathAsh, "hit", {
    count: 6,
    size: 0.45,
    life: 0.55,
    coneHalfAngleRadians: 0.75,
});

/** The brand's drawn halo: its core's spark at 2.8 times the size, in a
 *  pure ember orange, its blue none, so the glow round the brand reads at
 *  every quality level, never waits on the bloom and never pales to pink.
 *  Its own uuid keeps it apart from the core. */
export const brandHalo = (() => {
    const halo = structuredClone(brandCore);
    halo.object.uuid = `${brandCore.object.uuid}-halo`;
    halo.object.name = "brand:halo";
    const { ps } = halo.object;
    scaleValue(ps.startSize, 2.8);
    const start = { r: 0.8, g: 0.24, b: 0, a: 1 };
    ps.startColor = { type: "ColorRange", a: start, b: start };
    return halo;
})();

/** The runner's trail: the brand's wake recut as green fire streaming off
 *  its back as it sprints, its wisps added to the frame as flame where the
 *  brand's darken it as smoke, and its flecks green sparks. Both are left
 *  where they rise, so a runner draws a line of fire behind it; it gives
 *  off most per metre it runs and a little where it stands. Its colours
 *  pass the bloom threshold, as a hit's do, so the line reads at 30 m. */
export const runnerTrail = (() => {
    const trail = structuredClone(brandWake);
    const wisps = trail.object;
    const [flecks] = wisps.children;
    wisps.uuid = `${brandWake.object.uuid}-runner`;
    wisps.name = "runner:trail";
    flecks.uuid = `${flecks.uuid}-runner`;
    flecks.name = "runner:trail-sparks";
    //  The wisps' sprite, added to the frame rather than laid over it.
    const smoke = trail.materials.find(
        ({ uuid }) => uuid === wisps.ps.material,
    );
    if (!smoke) throw new Error("The brand's wake names no wisps' material.");
    const flame = { ...smoke, uuid: `${smoke.uuid}-runner`, blending: 2 };
    trail.materials.push(flame);
    wisps.ps.material = flame.uuid;
    const green = (r: number, g: number, b: number) => ({ r, g, b, a: 1 });
    //  Tongues a hand to a forearm long and short-lived, so the trail is
    //  a streak off the back and not a cloud round the body, as the first
    //  board's larger, longer wisps read at 10 m.
    wisps.ps.startColor = {
        type: "ColorRange",
        a: green(0.5, 2, 0.05),
        b: green(0.7, 2.6, 0.06),
    };
    wisps.ps.startLife = { type: "IntervalValue", a: 0.25, b: 0.4 };
    wisps.ps.startSize = { type: "IntervalValue", a: 0.2, b: 0.34 };
    wisps.ps.shape.radius = 0.12;
    wisps.ps.emissionOverTime = { type: "ConstantValue", value: 14 };
    wisps.ps.emissionOverDistance = { type: "ConstantValue", value: 30 };
    flecks.ps.startColor = {
        type: "ColorRange",
        a: green(0.6, 2.6, 0.06),
        b: green(0.9, 3.2, 0.08),
    };
    flecks.ps.shape.radius = 0.2;
    //  Larger than the brand's, so a spark still covers a pixel at 30 m.
    flecks.ps.startSize = { type: "IntervalValue", a: 0.1, b: 0.17 };
    flecks.ps.emissionOverTime = { type: "ConstantValue", value: 6 };
    flecks.ps.emissionOverDistance = { type: "ConstantValue", value: 16 };
    return trail;
})();

/** The runner's burst's flash: the hit's flash in the runner's green, four
 *  times its size and two and a half times its life, so the burst opens
 *  with a flash the eye catches beside its sparks, where a hit's tenth of a
 *  second at a third of a metre went unseen. */
export const runnerFlash = (() => {
    const flash = recutBurst(shadeHitFlash, "runner", {
        color: { r: 0.9, g: 3.2, b: 0.08 },
        count: 1,
        size: 4,
    });
    flash.object.name = "runner:flash";
    scaleValue(flash.object.ps.startLife, 2.5);
    return flash;
})();

/** Seconds the slowest spark of a runner's ring lives. */
const runnerRingLife = 0.55;

/** A runner's burst's ring: the hit's embers recut as a flat ring of green
 *  sparks spreading over the ground from where it burst, its slowest
 *  `reach` metres out by the end of its life. The circle the engine's
 *  particles emit on stands upright, so the effect is turned a quarter
 *  about x to lie on the ground. */
function cutRunnerRing(reach: number, name: string) {
    const ring = recutBurst(shadeHitEmbers, name, {
        color: { r: 0.9, g: 3.2, b: 0.08 },
        count: 110,
        size: 1.4,
    });
    const { object } = ring;
    object.name = `runner:${name}`;
    object.matrix = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
    object.ps.shape = {
        type: "circle",
        radius: 0.25,
        arc: Math.PI * 2,
        thickness: 1,
        mode: 0,
        spread: 0,
        speed: { type: "ConstantValue", value: 1 },
    };
    const slowest = reach / runnerRingLife;
    object.ps.startSpeed = {
        type: "IntervalValue",
        a: slowest,
        b: slowest * 1.12,
    };
    object.ps.startLife = {
        type: "IntervalValue",
        a: runnerRingLife,
        b: runnerRingLife * 1.13,
    };
    //  The embers' fall would pull the ring back into the grass before the
    //  post: it flies flat.
    object.ps.behaviors = object.ps.behaviors.filter(
        (behavior) => behavior.type !== "ApplyForce",
    );
    return ring;
}

/** The runner's rings, each with the metres its slowest spark goes, the
 *  nearest first. A burst plays the first that passes its post by the
 *  margin, or the largest where none does, since a burst's options grow
 *  an effect's shape and never its speed. 2.75 m
 *  passes it from the farthest plant, 2 m. The next cover a runner the
 *  crowd parted from another after it planted, or a player pushed.
 *  The farthest, the largest ring, passes it from runners packed in a
 *  line to 20.2 m out, the test's cautious count of 27, which sums every
 *  wave's runners before the cap on those alive. Its sparks' least
 *  travel, the slowest at the shortest life, is 21 m, so it keeps the
 *  0.25 m margin past the post to 20.75 m out.
 *  ponytail: a ring per band, as a burst cannot scale its sparks' speed.
 *  A speed scale on `ParticleBurst` lifts it to one ring that reaches the
 *  post from any distance. */
export const runnerRings = [2.75, 3.75, 5, 7, 10, 14, 21].map(
    (reach, index) => ({
        reach,
        effect: cutRunnerRing(
            reach,
            index === 0 ? "runner-ring" : `runner-ring-${reach}`,
        ),
    }),
);

/** The nearest of the runner's rings. */
export const runnerRing = runnerRings[0].effect;
