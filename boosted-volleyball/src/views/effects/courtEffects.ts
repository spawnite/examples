import {
    setExposureWeight,
    type StretchedBillboardSettings,
} from "@spawnite/engine";
import {
    AdditiveBlending,
    CustomBlending,
    MeshBasicMaterial,
    OneFactor,
    OneMinusSrcAlphaFactor,
    MeshStandardMaterial,
    type Camera,
    type Material,
    type Texture,
} from "three";
import {
    ApplyForce,
    Bezier,
    ColorOverLife,
    ConeEmitter,
    ConstantColor,
    ConstantValue,
    Gradient,
    IntervalValue,
    ParticleSystem,
    PiecewiseBezier,
    RenderMode,
    SizeOverLife,
    SphereEmitter,
    CircleEmitter,
    Vector3,
    Vector4,
    type ParticleEmitter,
} from "three.quarks";
import { tuningDefaults } from "../../tuning/defaults";
import { BoostStreak } from "../carEffects/boostTrail";
import { readGreyFireLick } from "../carEffects/carFireSprite";
import { readPuff, readSoftDot } from "./effectSprites";
import {
    bloomBeadLife,
    bloomBurstLife,
    bloomCounts,
    bloomDust,
    VelocitySwirl,
} from "./pearlBloom";
import { createFanLimit, fanFlight, SpeedHold } from "./sandFan";

//  The court's particle effects, built in code from three.quarks'
//  constructors, as Depthfield's sparks are. The glowing ones are white and
//  take their colour from the burst or the follow, a side's colour above 1
//  so the bloom takes it, held through the frame's exposure so a glow reads
//  the same under any hour the court is lit for. Each is built at its first
//  read, which a page makes and a room never does: its sprite is painted
//  on a canvas.

/** Additive and held through the exposure, so a particle fades as its
 *  colour falls to black and glows as authored at any hour. */
function glowMaterial(map: Texture): Material {
    const material = new MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
    });
    setExposureWeight(material, 0);
    return material;
}

let sparkMaterial: Material | undefined;
let hitSparkMaterial: MeshBasicMaterial | undefined;
let flameMaterial: Material | undefined;

/** The one material every spark effect draws with, so their particles
 *  share one batch and one draw. */
function readSparkMaterial() {
    sparkMaterial ??= glowMaterial(readSoftDot());
    return sparkMaterial;
}

/** A hit's sparks: blended, so hot metal's orange holds over the pale sand
 *  and the ball's white panels, where an added glow would be white. */
function readHitSparkMaterial() {
    if (!hitSparkMaterial) {
        hitSparkMaterial = new MeshBasicMaterial({
            map: readSoftDot(),
            transparent: true,
            depthWrite: false,
            toneMapped: false,
        });
        setExposureWeight(hitSparkMaterial, 0);
    }
    return hitSparkMaterial;
}

/** The flame puffs' material: the car's lick of fire, so each puff has the
 *  fire's white core and torn edge. Drawn over what is behind it with its
 *  colour premultiplied by its cover, whole where the lick is whole, so it
 *  keeps its orange over the sand where an added glow alone pales to a
 *  peach, and its colour past 1 still glows. Held through the exposure, as
 *  the glows are. */
function readFlameMaterial() {
    if (!flameMaterial) {
        const made = new MeshBasicMaterial({
            map: readGreyFireLick(),
            transparent: true,
            depthWrite: false,
            blending: CustomBlending,
            blendSrc: OneFactor,
            blendDst: OneMinusSrcAlphaFactor,
            toneMapped: false,
        });
        setExposureWeight(made, 0);
        flameMaterial = made;
    }
    return flameMaterial;
}

/** Colour and cover from whole to none over a particle's life after
 *  `hold`, together, as a premultiplied flame goes out: one that went to
 *  black and kept its cover would darken what is behind it. */
function burnOut(hold: number) {
    return new ColorOverLife(
        new Gradient(
            [
                [new Vector3(1, 1, 1), 0],
                [new Vector3(1, 1, 1), hold],
                [new Vector3(0, 0, 0), 1],
            ],
            [
                [1, 0],
                [1, hold],
                [0, 1],
            ],
        ),
    );
}

/** White to black over a particle's life after `hold` of it, its alpha
 *  held: an additive particle's colour times this fades it out. */
function fadeOut(hold: number) {
    return new ColorOverLife(
        new Gradient(
            [
                [new Vector3(1, 1, 1), 0],
                [new Vector3(1, 1, 1), hold],
                [new Vector3(0, 0, 0), 1],
            ],
            [
                [1, 0],
                [1, 1],
            ],
        ),
    );
}

/** Alpha from whole to none over a particle's life after `hold`, its
 *  colour held: a blended particle's fade. */
function alphaOut(hold: number) {
    return new ColorOverLife(
        new Gradient(
            [
                [new Vector3(1, 1, 1), 0],
                [new Vector3(1, 1, 1), 1],
            ],
            [
                [1, 0],
                [1, hold],
                [0, 1],
            ],
        ),
    );
}

/** Size from `start` to `end` of the start size over a particle's life. */
function sizeOver(start: number, end: number) {
    const step = (end - start) / 3;
    return new SizeOverLife(
        new PiecewiseBezier([
            [new Bezier(start, start + step, start + 2 * step, end), 0],
        ]),
    );
}

/** A stretched spark `lengthFactor` widths long along its flight, and
 *  at least 2 across the view, so one flying at the camera keeps a streak. */
function stretched(
    speedFactor: number,
    lengthFactor: number,
): StretchedBillboardSettings {
    return { speedFactor, lengthFactor, minLengthFactor: 2 };
}

/** One burst at the effect's start of `count` particles. */
function burstOf(count: number) {
    return [
        {
            time: 0,
            count: new ConstantValue(count),
            cycle: 1,
            interval: 1,
            probability: 1,
        },
    ];
}

/** The batch checks only its emitter's own visibility. Follow the mounted
 *  jet's parents while the ball camera hides a passing car. Keep stepping
 *  the flame so it reappears at its current age. */
class JetCone extends ConeEmitter {
    override update(system: ParticleSystem, delta: number) {
        super.update(system, delta);
        const { emitter } = system;
        emitter.visible = true;
        for (let node = emitter.parent; node; node = node.parent) {
            if (!node.visible) {
                emitter.visible = false;
                break;
            }
        }
    }

    override clone() {
        const { radius, angle, thickness } = this;
        return new JetCone({ radius, angle, thickness });
    }
}

/** The boost's flame: small hot licks that stream down the jet from the
 *  nozzle, so the jet reads as a column of flame, and go out about where
 *  it ends and the beads take over. Round: stretched, a turn's licks thrown
 *  out sideways smear into a cloud. Carried with the car, so at speed they
 *  stay in the jet and leave the world's chain to the beads; a batch draws
 *  a system in its emitter's space, so they share the beads' batch. */
function buildBoostFlame(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 1,
        looping: true,
        shape: new JetCone({ radius: 0.04, angle: 0.06, thickness: 1 }),
        startLife: new IntervalValue(0.08, 0.16),
        startSpeed: new IntervalValue(1.5, 3),
        startSize: new IntervalValue(0.12, 0.2),
        startRotation: new IntervalValue(0, 2 * Math.PI),
        emissionOverTime: new ConstantValue(110),
        behaviors: [burnOut(0.45), sizeOver(1, 2.2)],
        material: readFlameMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: false,
    });
    emitter.name = "boost-flame";
    return emitter;
}

/** The hit's particles' lives against their authored ones: the default
 *  Hit effect life, baked in at the effect's build.
 *  ponytail: a burst takes no life of its own, so the setting moves the
 *  hit's cards, ring and light live and these only at the default; a
 *  per-burst life scale in the engine's particles lifts it. */
const hitParticleLife = tuningDefaults.hitEffectLife;

/** The sparks where a car strikes the ball: thrown along the ball's new
 *  heading in a wide cone, falling under a little gravity. A burst's
 *  `direction` points the cone, and its `count` sets how many. */
function buildHitSparks(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({ radius: 0.3, angle: 0.75, thickness: 1 }),
        startLife: new IntervalValue(
            0.14 * hitParticleLife,
            0.24 * hitParticleLife,
        ),
        startSpeed: new IntervalValue(6, 17),
        startSize: new IntervalValue(0.08, 0.15),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(32),
        behaviors: [
            alphaOut(0.6),
            sizeOver(1, 0.5),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(9)),
        ],
        material: readHitSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: stretched(0.16, 4),
        worldSpace: true,
    });
    emitter.name = "hit-sparks";
    //  The cone opens along the emitter's +z, and a burst's direction
    //  turns the authored -z, so the effect is turned to open down -z.
    emitter.rotation.y = Math.PI;
    return emitter;
}

/** Where a point lands: sparks thrown up and out of the ball's spot in a
 *  wide fountain that falls back, in the scoring side's colour. */
function buildPointSparks(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({ radius: 0.6, angle: 1.05, thickness: 1 }),
        startLife: new IntervalValue(0.45, 1.1),
        startSpeed: new IntervalValue(7, 17),
        startSize: new IntervalValue(0.07, 0.14),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(70),
        behaviors: [
            fadeOut(0.45),
            sizeOver(1, 0.25),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(14)),
        ],
        material: readSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: stretched(0.04, 2.5),
        worldSpace: true,
    });
    emitter.name = "point-sparks";
    //  The cone opens along +z: turned to open up.
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

/** The confetti over the winners' line-up: flecks of colour thrown
 *  softly out of a wide sphere over the pair, falling slowly through the
 *  line-up and the board. Blended, not added, so its colour holds over
 *  the pale sand. It shares the hit sparks' material and draw mode, so
 *  the two batch into one draw. */
function buildEndConfetti(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new SphereEmitter({ radius: 2.8, thickness: 1 }),
        startLife: new IntervalValue(2, 2.6),
        startSpeed: new IntervalValue(0.3, 1),
        startSize: new IntervalValue(0.06, 0.1),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(12),
        behaviors: [
            alphaOut(0.75),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(0.5)),
        ],
        material: readHitSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: stretched(0.02, 2),
        worldSpace: true,
    });
    emitter.name = "end-confetti";
    return emitter;
}

let sandMaterial: Material | undefined;

/** The sand a car throws, lit by the court's lights as the floor is: one
 *  material, so every spray and puff of it shares one draw. */
function readSandMaterial() {
    sandMaterial ??= new MeshStandardMaterial({
        map: readPuff(),
        color: "#f4d9ae",
        transparent: true,
        depthWrite: false,
        roughness: 1,
    });
    return sandMaterial;
}

/** The sand a car lifts, a share of the material's pale one: a step
 *  lighter than the floor, so it shows over it. */
const liftedTone = [1, 0.74, 0.39] as const;
/** The sand a landing kicks up: paler and whiter than the lifted sand,
 *  so it stands off the floor in the car's own shadow. */
const kickedTone = [1.4, 1.22, 0.95] as const;

/** Sand of `tone`, at `alpha` of its cover. */
function liftedSand(
    alpha: number,
    tone: readonly [red: number, green: number, blue: number] = liftedTone,
) {
    return new ConstantColor(new Vector4(...tone, alpha));
}

/** The sand a driven tyre throws: a low fan back along its mount's +z that
 *  swells and falls, laid in the world so it stays behind the car. */
function buildWheelSpray(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 1,
        looping: true,
        shape: new ConeEmitter({ radius: 0.06, angle: 0.4, thickness: 1 }),
        startLife: new IntervalValue(0.25, 0.6),
        startSpeed: new IntervalValue(1.5, 6),
        startSize: new IntervalValue(0.08, 0.2),
        startRotation: new IntervalValue(0, 2 * Math.PI),
        startColor: liftedSand(0.28),
        emissionOverTime: new ConstantValue(110),
        behaviors: [
            alphaOut(0.1),
            sizeOver(0.6, 1.6),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(8)),
        ],
        material: readSandMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = "wheel-spray";
    return emitter;
}

/** The clods in the spray: small, whole and falling fast, so it reads as
 *  thrown sand and not as smoke. */
function buildWheelGrit(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 1,
        looping: true,
        shape: new ConeEmitter({ radius: 0.07, angle: 0.5, thickness: 1 }),
        startLife: new IntervalValue(0.25, 0.5),
        startSpeed: new IntervalValue(3, 8),
        startSize: new IntervalValue(0.02, 0.05),
        startColor: liftedSand(1),
        emissionOverTime: new ConstantValue(60),
        behaviors: [
            alphaOut(0.7),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(16)),
        ],
        material: readSandMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = "wheel-grit";
    return emitter;
}

/** The sand a car's weight throws out as it jumps and lands: a low ring that opens and settles. */
function buildSandKick(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({ radius: 0.45, angle: 1.35, thickness: 0.4 }),
        startLife: new IntervalValue(0.35, 0.8),
        startSpeed: new IntervalValue(1.5, 4.5),
        startSize: new IntervalValue(0.16, 0.45),
        startRotation: new IntervalValue(0, 2 * Math.PI),
        startColor: liftedSand(0.6),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(20),
        behaviors: [
            alphaOut(0.1),
            sizeOver(0.6, 2.6),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(3)),
        ],
        material: readSandMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = "sand-kick";
    //  The cone opens along +z: turned to open up.
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

/** The ring of sand a flip's strike blows out along the floor: fast, low and
 *  wider than the ball that hides the car. */
function buildStrikeRing(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({ radius: 0.9, angle: 1.45, thickness: 0.15 }),
        startLife: new IntervalValue(0.35, 0.7),
        startSpeed: new IntervalValue(6, 11),
        startSize: new IntervalValue(0.3, 0.6),
        startRotation: new IntervalValue(0, 2 * Math.PI),
        startColor: liftedSand(0.7),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(84),
        behaviors: [
            alphaOut(0.15),
            sizeOver(0.7, 2.2),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(2)),
        ],
        material: readSandMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = "strike-ring";
    //  The cone opens along +z: turned to open up.
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

/** Short overlapping streaks beyond the solid jet. They drift along
 *  the exhaust axis, narrowing as they cool. Laying them by the metre
 *  keeps the streaks joined through turns, including at Low. */
function buildBoostBeads(camera: Camera, cover: number): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 1,
        looping: true,
        shape: new ConeEmitter({ radius: 0.035, angle: 0.09, thickness: 1 }),
        startLife: new IntervalValue(0.29, 0.38),
        startSpeed: new IntervalValue(0.3, 0.8),
        startSize: new IntervalValue(0.17, 0.26),
        emissionOverTime: new ConstantValue(8),
        emissionOverDistance: new ConstantValue(8),
        behaviors: [
            new ColorOverLife(
                new Gradient(
                    //  Its colour falls with its cover, as a premultiplied
                    //  flame's must, cooling toward a red as it goes.
                    [
                        [new Vector3(cover, cover, cover), 0],
                        [
                            new Vector3(0.9, 0.72, 0.55).multiplyScalar(cover),
                            0.55,
                        ],
                        [new Vector3(0, 0, 0), 1],
                    ],
                    [
                        [cover, 0],
                        [0.9 * cover, 0.55],
                        [0, 1],
                    ],
                ),
            ),
            sizeOver(1, 0.55),
            new BoostStreak(camera),
        ],
        material: readFlameMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = "boost-beads";
    return emitter;
}

let boostFlame: ParticleEmitter | undefined;
let hitSparks: ParticleEmitter | undefined;
let pointSparks: ParticleEmitter | undefined;
let endConfetti: ParticleEmitter | undefined;
let wheelSpray: ParticleEmitter | undefined;
let wheelGrit: ParticleEmitter | undefined;
let sandKick: ParticleEmitter | undefined;
let strikeRing: ParticleEmitter | undefined;
const boostBeads = new WeakMap<Camera, ParticleEmitter>();
const garageBeads = new WeakMap<Camera, ParticleEmitter>();

/** The sand off a driven tyre, which each rear wheel follows with. */
export function readWheelSpray() {
    wheelSpray ??= buildWheelSpray();
    return wheelSpray;
}

/** The clods in that spray, followed beside it. */
export function readWheelGrit() {
    wheelGrit ??= buildWheelGrit();
    return wheelGrit;
}

/** The sand a jump or a landing throws out, for a burst on the
 *  floor. */
export function readSandKick() {
    sandKick ??= buildSandKick();
    return sandKick;
}

/** The ring a flip's strike blows out, for a burst on the floor. */
export function readStrikeRing() {
    strikeRing ??= buildStrikeRing();
    return strikeRing;
}

/** The boost's flame puffs, which the plume follows its exhaust with. */
export function readBoostFlame() {
    boostFlame ??= buildBoostFlame();
    return boostFlame;
}

/** The sparks of a hit, for a burst at the ball. */
export function readHitSparks() {
    hitSparks ??= buildHitSparks();
    return hitSparks;
}

/** The sparks where a point lands, for a burst on the sand. */
export function readPointSparks() {
    pointSparks ??= buildPointSparks();
    return pointSparks;
}

/** The confetti over the winners, for a fall through the match's end. */
export function readEndConfetti() {
    endConfetti ??= buildEndConfetti();
    return endConfetti;
}

/** The court and its cars share the template for this camera. */
export function readBoostBeads(camera: Camera, faded = false) {
    const cache = faded ? garageBeads : boostBeads;
    let trail = cache.get(camera);
    if (!trail) {
        trail = buildBoostBeads(camera, faded ? 0.5 : 1);
        cache.set(camera, trail);
    }
    return trail;
}

/** Every effect the court plays, for its `Particles`. */
export function readCourtEffects(camera: Camera) {
    return [
        readBoostFlame(),
        readHitSparks(),
        readPointSparks(),
        readEndConfetti(),
        readWheelSpray(),
        readWheelGrit(),
        readSandKick(),
        readStrikeRing(),
        readBoostBeads(camera),
        readJumpDust(),
        readTyreDust(),
        readLiftWashDust(),
        readLiftFlame(),
        readHitGlints(),
        readFlightSparks(),
        readFanStreaks(),
        readAirStreaks(),
        readFanGrit(),
        readRippleGrains(),
        readFanDust(),
        readBloomBeads(),
        readBloomBurst(),
        readBloomDust(),
    ];
}

/** A dust of sand a car's tyres throw along the floor: its puffs' size at
 *  the start, metres, and how many times that each grows over its life. */
export interface FloorDust {
    size: readonly [least: number, most: number];
    growth: number;
}

/** How high over the floor `dust` is thrown, metres: half its largest
 *  puff, so the floor never cuts one along a hard line. */
export function readDustLift({ size, growth }: FloorDust) {
    return (size[1] * growth) / 2;
}

/** The sand a jump blows out from under the car: a low ring of small puffs
 *  that opens fast along the floor and hangs where the car left it, as
 *  Rocket League's brown jump dust stays at the launch. */
export const jumpDust: FloorDust = { size: [0.12, 0.22], growth: 1.6 };
/** The dust a landing tyre squeezes out: a pale kick of small low puffs
 *  thrown out round it, past its side where the chase camera sees them,
 *  under the fenders, as Rocket League's pale tyre dust is. */
export const tyreDust: FloorDust = { size: [0.14, 0.19], growth: 1.5 };

/** Where a dust is thrown from and how its puffs fly: the ring's radius,
 *  metres, their speed, m/s, their life, seconds, and how much of the
 *  floor each covers, thin, so the dust reads as a haze of the lifted
 *  sand's colour. */
interface DustThrow {
    radius: number;
    cover: number;
    /** The sand's tone, the lifted sand's without it. */
    tone?: readonly [red: number, green: number, blue: number];
    speed: readonly [least: number, most: number];
    life: readonly [least: number, most: number];
}

/** A dust of sand thrown out along the floor in a flat ring, at `dust`'s
 *  sizes. */
function buildFloorDust(
    name: string,
    dust: FloorDust,
    { radius, speed, life, cover, tone }: DustThrow,
): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({ radius, angle: 1.5, thickness: 0.5 }),
        startLife: new IntervalValue(...life),
        startSpeed: new IntervalValue(...speed),
        startSize: new IntervalValue(...dust.size),
        startRotation: new IntervalValue(0, 2 * Math.PI),
        startColor: liftedSand(cover, tone),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(20),
        behaviors: [alphaOut(0.15), sizeOver(1, dust.growth)],
        material: readSandMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = name;
    //  The cone opens along +z: turned to open up, so it opens flat.
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

let jumpDustEmitter: ParticleEmitter | undefined;
let tyreDustEmitter: ParticleEmitter | undefined;

/** A jump's dust, for a burst on the floor under the car. */
export function readJumpDust() {
    jumpDustEmitter ??= buildFloorDust("jump-dust", jumpDust, {
        radius: 0.4,
        cover: 0.35,
        speed: [1.5, 4],
        life: [0.3, 0.5],
    });
    return jumpDustEmitter;
}

/** A landing tyre's dust, for a burst under the tyre. */
export function readTyreDust() {
    tyreDustEmitter ??= buildFloorDust("tyre-dust", tyreDust, {
        radius: 0.6,
        cover: 0.7,
        tone: kickedTone,
        speed: [0.3, 0.7],
        life: [0.3, 0.45],
    });
    return tyreDustEmitter;
}

/** The beads' rate at the higher levels and at Low, as multipliers of
 *  their own: kept near whole at Low, where the chain is the boost's whole
 *  cue through a turn. */
export const beadRates = { full: 1, low: 0.8 };

/** The dust the lift's jet blows out of the sand under it: a thin haze of
 *  the lifted sand thrown out along the floor, so the jet reads as a
 *  thruster pushing on the sand. */
export const liftWashDust: FloorDust = { size: [0.16, 0.28], growth: 1.8 };

let liftWashDustEmitter: ParticleEmitter | undefined;

/** The lift's wash, for a burst where its jet meets the sand. */
export function readLiftWashDust() {
    liftWashDustEmitter ??= buildFloorDust("lift-wash-dust", liftWashDust, {
        radius: 0.5,
        cover: 0.3,
        speed: [2, 4],
        life: [0.3, 0.5],
    });
    return liftWashDustEmitter;
}

/** The lift's jet past its short solid shells: licks of the boost's own
 *  flame that leave the nozzle fast, swell as they fall and burn out
 *  about a metre down, so the jet breaks into uneven gas along its length
 *  with no outline, in the boost flame's batch. */
function buildLiftFlame(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 1,
        looping: true,
        shape: new JetCone({ radius: 0.06, angle: 0.35, thickness: 1 }),
        startLife: new IntervalValue(0.12, 0.24),
        startSpeed: new IntervalValue(2, 5),
        startSize: new IntervalValue(0.1, 0.26),
        startRotation: new IntervalValue(0, 2 * Math.PI),
        emissionOverTime: new ConstantValue(90),
        behaviors: [burnOut(0.2), sizeOver(1, 3)],
        material: readFlameMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: false,
    });
    emitter.name = "lift-flame";
    return emitter;
}

let liftFlame: ParticleEmitter | undefined;

/** The lift's jet of licks, for a stream along its mount's +z. */
export function readLiftFlame() {
    liftFlame ??= buildLiftFlame();
    return liftFlame;
}

/** How a glint or a lit ball's spark streaks along its flight: longer than
 *  the point's sparks, so a streak a few centimetres across still reads
 *  from the chase camera. The two share a batch. */
const glintStretch = stretched(0.07, 3.5);

/** A hit's glints: thin streaks of light flying out every way from the
 *  contact and gone in a few frames, as Rocket League Sideswipe's contact
 *  throws them. Added light, so a glint's colour, the side's lifted toward
 *  white, glows over the sand. A
 *  burst's `count` sets how many. */
function buildHitGlints(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new SphereEmitter({ radius: 0.15, thickness: 1 }),
        startLife: new IntervalValue(
            0.06 * hitParticleLife,
            0.14 * hitParticleLife,
        ),
        startSpeed: new IntervalValue(12, 28),
        startSize: new IntervalValue(0.07, 0.15),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(28),
        behaviors: [fadeOut(0.3), sizeOver(1, 0.4)],
        material: readSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: glintStretch,
        worldSpace: true,
    });
    emitter.name = "hit-glints";
    return emitter;
}

/** The sparks a lit ball sheds as it flies: thrown slowly off its outline
 *  and left behind in the world, so the striker's camera, which the tail
 *  hides behind the ball, sees them stream round it. The follow's rate is
 *  sparks a second, its scale the ball's radius and its colour the
 *  side's. */
function buildFlightSparks(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 1,
        looping: true,
        shape: new SphereEmitter({ radius: 1, thickness: 0.15 }),
        startLife: new IntervalValue(
            0.18 * hitParticleLife,
            0.36 * hitParticleLife,
        ),
        startSpeed: new IntervalValue(2, 6),
        startSize: new IntervalValue(0.13, 0.26),
        emissionOverTime: new ConstantValue(1),
        behaviors: [
            fadeOut(0.25),
            sizeOver(1, 0.3),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(3)),
        ],
        material: readSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: glintStretch,
        worldSpace: true,
    });
    emitter.name = "flight-sparks";
    return emitter;
}

let hitGlints: ParticleEmitter | undefined;
let flightSparks: ParticleEmitter | undefined;

/** A hit's glints, for a burst at the contact. */
export function readHitGlints() {
    hitGlints ??= buildHitGlints();
    return hitGlints;
}

/** A lit ball's sparks, for a follow on the ball at its glow's rate. */
export function readFlightSparks() {
    flightSparks ??= buildFlightSparks();
    return flightSparks;
}

/** The point's fan, held back as `sandFan.ts`'s flight says: its limit on
 *  speed and the gravity on it. */
function readFanFall() {
    return [
        new ApplyForce(
            new Vector3(0, -1, 0),
            new ConstantValue(fanFlight.gravity),
        ),
        new SpeedHold(createFanLimit(), fanFlight.holdRate),
    ];
}

/** The sand fan's streaks: thin and hot, in the scoring side's colour,
 *  thrown up in a wide cone from the contact, cresting net high and
 *  falling back as they fade. They draw with the point's sparks, in the
 *  batch those and the hit's glints already draw. */
function buildFanStreaks(shape: ConeEmitter | SphereEmitter): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape,
        startLife: new IntervalValue(fanFlight.life.min, fanFlight.life.max),
        startSpeed: new IntervalValue(fanFlight.speed.min, fanFlight.speed.max),
        startSize: new IntervalValue(0.16, 0.26),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(200),
        behaviors: [fadeOut(0.55), sizeOver(1, 0.75), ...readFanFall()],
        material: readSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: stretched(0.1, 4),
        worldSpace: true,
    });
    return emitter;
}

/** The fan's grit: fine gold sand thrown with the streaks, slower and
 *  more uneven, blended so its gold holds over the pale sand. It draws
 *  with the hit's sparks. */
function buildFanGrit(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({
            radius: 1,
            angle: fanFlight.coneAngle,
            thickness: 1,
        }),
        startLife: new IntervalValue(0.8, fanFlight.life.max),
        startSpeed: new IntervalValue(12, fanFlight.speed.max - 2),
        startSize: new IntervalValue(0.06, 0.11),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(110),
        behaviors: [alphaOut(0.5), ...readFanFall()],
        material: readHitSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: stretched(0.02, 1.5),
        worldSpace: true,
    });
    emitter.name = "fan-grit";
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

/** The ripple's sand: low puffs pushed out across the court from the
 *  contact under the rings, slowing as they spread. They draw with the
 *  wheels' spray. */
function buildRippleGrains(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new CircleEmitter({
            radius: 0.7,
            thickness: 0.2,
            arc: Math.PI * 2,
        }),
        startLife: new IntervalValue(0.45, 0.7),
        startSpeed: new IntervalValue(8, 13),
        startSize: new IntervalValue(0.3, 0.5),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(48),
        behaviors: [
            alphaOut(0.3),
            sizeOver(0.7, 1.6),
            new SpeedHold(
                new PiecewiseBezier([[new Bezier(13, 6, 2, 1), 0]]),
                12,
            ),
        ],
        material: readSandMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = "ripple-grains";
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

/** The haze at the fan's foot: a few puffs of sand lifted a metre or two
 *  round the contact. They draw with the wheels' spray. */
function buildFanDust(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({ radius: 1, angle: 0.7, thickness: 1 }),
        startLife: new IntervalValue(0.55, 0.9),
        startSpeed: new IntervalValue(2, 5),
        startSize: new IntervalValue(0.7, 1.2),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(14),
        behaviors: [
            alphaOut(0.3),
            sizeOver(0.8, 1.7),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(4)),
        ],
        material: readSandMaterial(),
        renderMode: RenderMode.BillBoard,
        worldSpace: true,
    });
    emitter.name = "fan-dust";
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

let fanStreaks: ParticleEmitter | undefined;
let airStreaks: ParticleEmitter | undefined;
let fanGrit: ParticleEmitter | undefined;
let rippleGrains: ParticleEmitter | undefined;
let fanDust: ParticleEmitter | undefined;

/** The sand fan's streaks, for a point on the sand: a cone opening up. */
export function readFanStreaks() {
    if (!fanStreaks) {
        fanStreaks = buildFanStreaks(
            new ConeEmitter({
                radius: 1,
                angle: fanFlight.coneAngle,
                thickness: 1,
            }),
        );
        fanStreaks.name = "fan-streaks";
        //  The cone opens along +z: turned to open up.
        fanStreaks.rotation.x = -Math.PI / 2;
    }
    return fanStreaks;
}

/** The sand fan's streaks for a point called in the air: every way out
 *  of the ball. */
export function readAirStreaks() {
    if (!airStreaks) {
        airStreaks = buildFanStreaks(
            new SphereEmitter({ radius: 1, thickness: 1 }),
        );
        airStreaks.name = "air-streaks";
    }
    return airStreaks;
}

/** The sand fan's gold grit. */
export function readFanGrit() {
    fanGrit ??= buildFanGrit();
    return fanGrit;
}

/** The sand the fan's ripple pushes out across the court. */
export function readRippleGrains() {
    rippleGrains ??= buildRippleGrains();
    return rippleGrains;
}

/** The haze of sand at the fan's foot. */
export function readFanDust() {
    fanDust ??= buildFanDust();
    return fanDust;
}

/** The pearl bloom's beads: small round pearls thrown up and out of the
 *  pearl in a cone, curling round it as they rise, then arcing out and
 *  down over the petals. They draw with the point's sparks, in the batch
 *  the fan's streaks draw, held near round. */
function buildBloomBeads(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new ConeEmitter({ radius: 0.9, angle: 0.75, thickness: 0.3 }),
        startLife: new IntervalValue(bloomBeadLife.min, bloomBeadLife.max),
        startSpeed: new IntervalValue(5, 9),
        startSize: new IntervalValue(0.12, 0.2),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(bloomCounts.beads.full),
        behaviors: [
            fadeOut(0.6),
            sizeOver(1, 0.6),
            new VelocitySwirl(
                new PiecewiseBezier([[new Bezier(7, 5, 2.5, 1), 0]]),
            ),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(7)),
        ],
        material: readSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: {
            speedFactor: 0.015,
            lengthFactor: 1,
            minLengthFactor: 1,
        },
        worldSpace: true,
    });
    emitter.name = "bloom-beads";
    //  The cone opens along +z: turned to open up.
    emitter.rotation.x = -Math.PI / 2;
    return emitter;
}

/** The pearl's burst: bright pearl sprites thrown every way out of it,
 *  held back fast, so they hang round where it stood as the petals fold
 *  out. They draw with the point's sparks. */
function buildBloomBurst(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new SphereEmitter({ radius: 1, thickness: 0.4 }),
        startLife: new IntervalValue(bloomBurstLife.min, bloomBurstLife.max),
        startSpeed: new IntervalValue(8, 18),
        startSize: new IntervalValue(0.12, 0.24),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(bloomCounts.burst.full),
        behaviors: [
            fadeOut(0.4),
            sizeOver(1, 0.5),
            new SpeedHold(
                new PiecewiseBezier([
                    [new Bezier(18, 8, 3, 1.5), 0],
                    [new Bezier(1.5, 1.5, 1.5, 1.5), 0.4],
                ]),
                20,
            ),
            new ApplyForce(new Vector3(0, -1, 0), new ConstantValue(3)),
        ],
        material: readSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: stretched(0.05, 2),
        worldSpace: true,
    });
    emitter.name = "bloom-burst";
    return emitter;
}

/** The bloom's pearl dust: fine grains lifted out round the pearl in
 *  waves, rising slowly and curling as they drift out over the court,
 *  into the air above the landing. They draw with the point's sparks. */
function buildBloomDust(): ParticleEmitter {
    const { emitter } = new ParticleSystem({
        duration: 0.1,
        looping: false,
        shape: new SphereEmitter({ radius: 1.6, thickness: 1 }),
        startLife: new IntervalValue(bloomDust.life.min, bloomDust.life.max),
        startSpeed: new IntervalValue(0.6, 2.4),
        startSize: new IntervalValue(0.06, 0.13),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: burstOf(bloomCounts.dust.full),
        behaviors: [
            fadeOut(0.5),
            sizeOver(1, 0.5),
            new VelocitySwirl(
                new PiecewiseBezier([[new Bezier(2, 1.6, 1.2, 0.8), 0]]),
            ),
            new ApplyForce(new Vector3(0, 1, 0), new ConstantValue(2.5)),
        ],
        material: readSparkMaterial(),
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: {
            speedFactor: 0.015,
            lengthFactor: 1,
            minLengthFactor: 1,
        },
        worldSpace: true,
    });
    emitter.name = "bloom-dust";
    return emitter;
}

let bloomBeads: ParticleEmitter | undefined;
let bloomBurst: ParticleEmitter | undefined;
let bloomDustEffect: ParticleEmitter | undefined;

/** The pearl bloom's swirl of beads, for a burst at the pearl. */
export function readBloomBeads() {
    bloomBeads ??= buildBloomBeads();
    return bloomBeads;
}

/** The pearl bloom's burst of sprites, for a burst at the pearl. */
export function readBloomBurst() {
    bloomBurst ??= buildBloomBurst();
    return bloomBurst;
}

/** The pearl bloom's pearl dust, for a wave at the pearl. */
export function readBloomDust() {
    bloomDustEffect ??= buildBloomDust();
    return bloomDustEffect;
}
