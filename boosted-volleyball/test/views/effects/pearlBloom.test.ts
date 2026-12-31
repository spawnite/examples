// @vitest-environment node
import { PerspectiveCamera, Scene, Texture, Vector3 } from "three";
import {
    BatchedRenderer,
    ParticleSystem,
    type ParticleEmitter,
} from "three.quarks";
import { describe, expect, it, vi } from "vitest";
import { readPointEffectSeconds } from "../../../src/rules/celebration";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults, tuningEntries } from "../../../src/tuning/defaults";
import {
    readBloomBeads,
    readBloomBurst,
    readBloomDust,
    readCourtEffects,
} from "../../../src/views/effects/courtEffects";
import {
    bloomBurstLife,
    bloomCounts,
    bloomDust,
    bloomTiming,
    countDustWavesInFrame,
    createDrawnBloom,
    isBloomBurstFrame,
    readBloomPace,
    readBloomSeconds,
    readDustWaves,
    pearlBloomCards,
    petalCount,
    readPetalTip,
    ringClearShare,
    writePearlBloom,
} from "../../../src/views/effects/pearlBloom";
import {
    PointEffectName,
    pointEffects,
    type PlayedPoint,
} from "../../../src/views/effects/pointEffectDefinitions";

//  The sprites are painted on a canvas, which node has none of.
vi.mock("../../../src/views/effects/effectSprites", () => {
    const sprite = new Texture();
    return {
        readGlow: () => sprite,
        readPuff: () => sprite,
        readSoftDot: () => sprite,
        readRing: () => sprite,
        readThinRing: () => sprite,
        readHotCore: () => sprite,
        readFanRays: () => sprite,
    };
});
vi.mock("../../../src/views/carEffects/carFireSprite", () => ({
    readGreyFireLick: () => new Texture(),
}));

const ballRadius = tuningDefaults.ballRadius;
//  The bloom was sized against a 5 m net and stays the same height when the net moves.
const netHeight = 5;
const onSand: PlayedPoint = {
    side: Side.Orange,
    x: 6,
    y: ballRadius,
    z: -3,
    speed: 12,
    ballRadius,
    pauseSeconds: tuningDefaults.betweenPointsSeconds,
};
/** A point with the pause a second longer, as a match may set it. */
const longPause: PlayedPoint = { ...onSand, pauseSeconds: 3.5 };
const inAir: PlayedPoint = { ...onSand, y: ballRadius + 4 };

/** Ages through the bloom's whole life and a little past it, a frame of
 *  1/120 s apart. */
const ages = Array.from(
    { length: Math.ceil((bloomTiming.seconds + 0.1) * 120) },
    (_, index) => index / 120,
);

function drawAt(age: number, point = onSand) {
    const drawn = createDrawnBloom();
    writePearlBloom(drawn, { age, point });
    return drawn;
}

function cardAt(age: number, name: string, point = onSand) {
    const index = pearlBloomCards.findIndex((card) => card.name === name);
    const drawn = drawAt(age, point).cards[index];
    if (!drawn) throw new Error(`No card ${name}.`);
    return drawn;
}

describe("the pearl bloom", () => {
    it("is its own effect, as long as its timeline, and takes the ball on its first frame, where the pearl stands", () => {
        const bloom = pointEffects[PointEffectName.PearlBloom];
        expect(bloom.seconds).toBe(bloomTiming.seconds);
        expect(bloomTiming.seconds).toBe(
            readBloomSeconds(tuningDefaults.betweenPointsSeconds),
        );
        expect(bloom.ballHideSeconds).toBe(0);
        expect(bloom.sound.url).not.toBe(
            pointEffects[PointEffectName.SandFan].sound.url,
        );
    });

    it("stands a pearl where the ball was, at least its size, until the burst, and none after", () => {
        for (const age of ages) {
            const { pearl } = drawAt(age);
            if (age < bloomTiming.burstSeconds) {
                expect(pearl.opacity).toBe(1);
                expect(pearl.radius).toBeGreaterThanOrEqual(ballRadius);
                expect([pearl.x, pearl.y, pearl.z]).toEqual([
                    onSand.x,
                    onSand.y,
                    onSand.z,
                ]);
            } else expect(pearl.opacity).toBe(0);
        }
        //  It swells a little before it bursts.
        expect(drawAt(0.55).pearl.radius).toBeGreaterThan(
            drawAt(0.05).pearl.radius,
        );
    });

    it("buds twelve petals low through its build, opens them to about the net's height in the main bloom, and they fade by its end", () => {
        //  The petal tips rise from the center of the 1.15 m reference ball.
        const point = { ...onSand, y: 1.15, ballRadius: 1.15 };
        const petalsAt = (age: number) => drawAt(age, point).petals;
        expect(petalCount).toBe(12);
        const shut = petalsAt(0);
        expect(readPetalTip(shut, 0).y).toBeLessThan(
            point.y + point.ballRadius,
        );
        //  Budded and rising, short of open, as the build ends.
        const budded = readPetalTip(petalsAt(bloomTiming.budSeconds), 0);
        expect(budded.y).toBeGreaterThan(readPetalTip(shut, 0).y);
        expect(budded.y).toBeLessThan(netHeight * 0.8);
        const open = petalsAt(bloomTiming.openSeconds);
        expect(open.opacity).toBe(1);
        for (let index = 0; index < petalCount; index += 1) {
            const tip = readPetalTip(open, index);
            expect(tip.y).toBeGreaterThan(netHeight * 0.8);
            expect(tip.y).toBeLessThan(netHeight * 1.25);
        }
        //  They spread round the pearl, one every twelfth of a turn.
        const first = readPetalTip(open, 0);
        const second = readPetalTip(open, 1);
        const turn = (tip: Vector3) =>
            Math.atan2(tip.z - point.z, tip.x - point.x);
        const step = Math.abs(
            Math.atan2(
                Math.sin(turn(second) - turn(first)),
                Math.cos(turn(second) - turn(first)),
            ),
        );
        expect(step).toBeCloseTo((2 * Math.PI) / petalCount, 5);
        //  After the burst they fold out and fade, all gone by its end.
        const folding = bloomTiming.burstSeconds + 0.3;
        expect(petalsAt(folding).opacity).toBeLessThan(1);
        expect(petalsAt(folding).tilt).toBeGreaterThan(open.tilt);
        expect(petalsAt(bloomTiming.seconds).opacity).toBe(0);
    });

    it("draws nothing at or past its seconds", () => {
        const drawn = drawAt(bloomTiming.seconds);
        expect(drawn.pearl.opacity).toBe(0);
        expect(drawn.petals.opacity).toBe(0);
        for (const card of drawn.cards) expect(card.opacity).toBe(0);
    });

    it("rings the point in the team's colour, wide enough to read from the far end, and never covers where the ball landed", () => {
        const ringCards = pearlBloomCards.filter(
            (card) => card.facing === "ground",
        );
        expect(ringCards.length).toBeGreaterThan(0);
        for (const card of ringCards) {
            expect(card.tint).toBe("side");
            expect(["ring", "thin"]).toContain(card.sprite);
        }
        let widest = 0;
        for (const age of ages)
            for (const card of ringCards) {
                const drawn = cardAt(age, card.name);
                if (drawn.opacity <= 0) continue;
                if (card.sprite !== "ring" && card.sprite !== "thin")
                    throw new Error(`${card.name} is no ring.`);
                widest = Math.max(widest, drawn.width);
                expect([drawn.x, drawn.z]).toEqual([onSand.x, onSand.z]);
            }
        //  The clear middle of each ring holds the ball's whole footprint,
        //  with a margin, at every radius the tuning allows.
        const { min, max } = tuningEntries.ballRadius;
        for (const radius of [min, ballRadius, max]) {
            const point = { ...onSand, y: radius, ballRadius: radius };
            for (const age of ages)
                for (const card of ringCards) {
                    const drawn = cardAt(age, card.name, point);
                    if (drawn.opacity <= 0) continue;
                    if (card.sprite !== "ring" && card.sprite !== "thin")
                        throw new Error(`${card.name} is no ring.`);
                    for (const across of [drawn.width, drawn.height])
                        expect(
                            (ringClearShare[card.sprite] * across) / 2,
                        ).toBeGreaterThan(radius * 1.05);
                }
        }
        expect(widest).toBeGreaterThan(8);
        //  The team ring shows from the first frame.
        expect(cardAt(0.02, "team-ring").opacity).toBeGreaterThan(0);
    });

    it("blooms a point called in the air at its height, and keeps its ring fainter on the sand under it", () => {
        const air = drawAt(0.3, inAir);
        expect(air.pearl.y).toBe(inAir.y);
        expect(air.petals.y).toBe(inAir.y);
        const sandRing = cardAt(0.3, "team-ring");
        const airRing = cardAt(0.3, "team-ring", inAir);
        expect(airRing.y).toBe(sandRing.y);
        expect(airRing.y).toBeLessThan(0.1);
        expect(airRing.opacity).toBeGreaterThan(0);
        expect(airRing.opacity).toBeLessThan(sandRing.opacity);
    });

    it("bursts once, on the frame that reaches its moment, whatever the frames' lengths, and never past its end", () => {
        const { burstSeconds, seconds } = bloomTiming;
        const count = (frames: readonly number[]) => {
            let age = -Infinity;
            let next = 0;
            let bursts = 0;
            for (const frame of frames) {
                if (isBloomBurstFrame(age, next)) bursts += 1;
                age = next;
                next += frame;
            }
            return bursts;
        };
        expect(count(Array.from({ length: 200 }, () => 1 / 120))).toBe(1);
        expect(count(Array.from({ length: 30 }, () => 1 / 20))).toBe(1);
        //  A hitch over the moment bursts on the hitch's frame.
        expect(isBloomBurstFrame(burstSeconds - 0.01, burstSeconds + 0.1)).toBe(
            true,
        );
        expect(isBloomBurstFrame(burstSeconds, burstSeconds + 0.1)).toBe(false);
        //  A frame that lands past the bloom's end bursts nothing, and nor
        //  does one so late that a sprite would outlive the bloom.
        expect(isBloomBurstFrame(0.1, seconds)).toBe(false);
        expect(
            isBloomBurstFrame(
                burstSeconds - 0.01,
                seconds - bloomBurstLife.max,
            ),
        ).toBe(true);
        expect(
            isBloomBurstFrame(
                burstSeconds - 0.01,
                seconds - bloomBurstLife.max + 0.01,
            ),
        ).toBe(false);
        //  The first frame of a play that lands on the moment bursts.
        expect(isBloomBurstFrame(-Infinity, burstSeconds)).toBe(true);
    });

    it("draws its cards in the order the list gives, the flashes over the pearl", () => {
        const flashes = pearlBloomCards.filter((card) => card.isFlash);
        expect(flashes.map((card) => card.name)).toEqual([
            "swap-flash",
            "burst-flash",
        ]);
        for (const flash of flashes) expect(flash.isAtBall).toBe(true);
        //  The burst's flash is up on the burst's moment.
        expect(
            cardAt(bloomTiming.burstSeconds + 0.01, "burst-flash").opacity,
        ).toBeGreaterThan(0.9);
    });
});

/** Flies one burst of `read`'s real system, placed at `at` as a spawn
 *  places its copy, through `frames`, as the court's batch steps it, with
 *  a fixed sequence of random draws: the furthest any particle stood from
 *  `at`, and whether every place stayed a number. Every bloom effect flies
 *  in the world's space. */
function fly(
    read: () => ParticleEmitter,
    frames: readonly number[],
    at: Vector3,
) {
    let seed = 11;
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    });
    try {
        const effect = read();
        const source = effect.system;
        if (!(source instanceof ParticleSystem))
            throw new Error("a bloom effect is no particle system");
        const system = source.clone();
        //  Turned as the effect is and placed at the pearl, as the spawn
        //  places its copy.
        system.emitter.quaternion.copy(effect.quaternion);
        system.emitter.position.copy(at);
        const scene = new Scene();
        const batch = new BatchedRenderer();
        scene.add(batch, system.emitter);
        batch.addSystem(system);
        scene.updateMatrixWorld(true);
        let furthest = 0;
        let isFinite = true;
        for (const frame of frames) {
            batch.update(frame);
            for (let index = 0; index < system.particleNum; index++) {
                const { position } = system.particles[index];
                isFinite &&= Number.isFinite(position.length());
                furthest = Math.max(
                    furthest,
                    Math.hypot(
                        position.x - at.x,
                        position.y - at.y,
                        position.z - at.z,
                    ),
                );
            }
        }
        return { furthest, isFinite };
    } finally {
        random.mockRestore();
    }
}

describe("the pearl bloom's stages", () => {
    it("lasts until just before the next serve, read from the pause, and never shorter than two seconds", () => {
        expect(readBloomSeconds(2.5)).toBeCloseTo(2.15, 9);
        expect(readBloomSeconds(3.5)).toBeCloseTo(3.15, 9);
        expect(readBloomSeconds(tuningEntries.betweenPointsSeconds.min)).toBe(
            2,
        );
        const long = readBloomSeconds(longPause.pauseSeconds);
        //  A soft team ring lingers into the longer pause, then all goes.
        expect(
            cardAt(long - 0.2, "linger-ring", longPause).opacity,
        ).toBeGreaterThan(0);
        const end = drawAt(long, longPause);
        for (const card of end.cards) expect(card.opacity).toBe(0);
        expect(end.petals.opacity).toBe(0);
        expect(
            cardAt(bloomTiming.seconds - 0.05, "linger-ring").opacity,
        ).toBeGreaterThan(0);
    });

    it("builds a column of light over the landing before the burst, flaring at it", () => {
        const { budSeconds, burstSeconds } = bloomTiming;
        const column = cardAt(budSeconds, "column");
        expect(column.opacity).toBeGreaterThan(0);
        //  Standing on the sand and taller than the net.
        expect(column.y - column.height / 2).toBeCloseTo(
            onSand.y - ballRadius,
            5,
        );
        expect(cardAt(burstSeconds, "column").height).toBeGreaterThan(
            netHeight,
        );
        expect(
            cardAt(burstSeconds + 0.1, "column-flare").opacity,
        ).toBeGreaterThan(0);
        expect(cardAt(budSeconds, "column-flare").opacity).toBe(0);
    });

    it("sends its ripples out across the court's half after the burst", () => {
        const late = bloomTiming.burstSeconds + 0.9;
        const widest = Math.max(
            ...["ripple", "ripple-second", "ripple-third"].map(
                (name) => cardAt(late, name).width,
            ),
        );
        expect(widest).toBeGreaterThan(24);
        expect(cardAt(bloomTiming.burstSeconds - 0.05, "ripple").opacity).toBe(
            0,
        );
    });

    it("lifts its pearl dust in waves from the main bloom, each wave gone before the bloom ends, more of them in a longer pause", () => {
        //  A pause of 3.5 s leaves the last wave room for the longest frame
        //  below. In a shorter one that frame can land too late to lift it.
        const pauseSeconds = 3.5;
        const seconds = readBloomSeconds(pauseSeconds);
        const waves = readDustWaves(seconds);
        expect(waves.length).toBeGreaterThanOrEqual(2);
        expect(waves[0]).toBe(bloomTiming.budSeconds);
        for (const wave of waves)
            expect(wave + bloomDust.life.max).toBeLessThanOrEqual(seconds);
        const longer = readBloomSeconds(pauseSeconds + 1.5);
        expect(readDustWaves(longer).length).toBeGreaterThan(waves.length);
        //  Each wave lifts once, whatever the frames' lengths.
        for (const frame of [1 / 120, 1 / 20, 0.25]) {
            let age = -Infinity;
            let next = 0;
            let lifted = 0;
            while (next < seconds + 0.5) {
                lifted += countDustWavesInFrame(age, next, seconds);
                age = next;
                next += frame;
            }
            expect(lifted).toBe(waves.length);
        }
        //  A page that lands late lifts no wave that would outlive the bloom.
        expect(countDustWavesInFrame(-Infinity, seconds, seconds)).toBe(0);
    });
});

describe("the pearl bloom's particles", () => {
    const quick = Array.from({ length: 200 }, () => 1 / 120);
    const hitched = [
        ...Array.from({ length: 20 }, () => 1 / 120),
        0.1,
        ...Array.from({ length: 120 }, () => 1 / 120),
    ];
    const at = new Vector3(20, 3, -15);

    it("are the court's, so the court's batches hold them before the first point", () => {
        const effects = readCourtEffects(new PerspectiveCamera());
        expect(effects).toContain(readBloomBeads());
        expect(effects).toContain(readBloomBurst());
        expect(effects).toContain(readBloomDust());
    });

    it("spiral the beads round the pearl and burst its sprites out of it, finite and near across a hitch", () => {
        for (const read of [readBloomBeads, readBloomBurst, readBloomDust]) {
            const smooth = fly(read, quick, at);
            const rough = fly(read, hitched, at);
            expect(smooth.isFinite && rough.isFinite).toBe(true);
            expect(smooth.furthest).toBeGreaterThan(1);
            //  Within the court's reach of the pearl, a hitch or not: an
            //  orbit about the world's origin would swing them tens of
            //  metres away.
            expect(smooth.furthest).toBeLessThan(10);
            expect(rough.furthest).toBeLessThan(10);
        }
    });

    it("throw fewer at Low, within the sand fan's count at once", () => {
        for (const counts of Object.values(bloomCounts))
            expect(counts.low).toBeLessThan(counts.full);
        //  The dust's waves overlap, as many at once as fit in a life.
        const wavesAtOnce = Math.ceil(bloomDust.life.max / bloomDust.spacing);
        const low =
            bloomCounts.beads.low +
            bloomCounts.burst.low +
            bloomCounts.dust.low * wavesAtOnce;
        expect(low).toBeLessThanOrEqual(130);
    });
});

describe("a short pause", () => {
    it("plays the whole bloom faster, so it ends before the next serve", () => {
        expect(readBloomPace(longPause.pauseSeconds)).toBe(1);
        for (const pause of [tuningEntries.betweenPointsSeconds.min, 1, 2]) {
            const pace = readBloomPace(pause);
            expect(pace).toBeGreaterThan(1);
            //  The bloom's own seconds, on the match's clock.
            expect(readBloomSeconds(pause) / pace).toBeLessThanOrEqual(
                Math.max(pause - 0.35, 0.1) + 1e-9,
            );
        }
    });

    it("still bursts and lifts its dust on the winning point", () => {
        //  A pause under 2 s cuts the effect short, and with it the burst.
        const pause = readPointEffectSeconds(Side.Orange, {
            betweenPointsSeconds: 3.5,
        });
        const pace = readBloomPace(pause);
        const seconds = readBloomSeconds(pause);
        for (const framesPerSecond of [30, 60, 144]) {
            let age = -Infinity;
            let bursts = 0;
            let waves = 0;
            for (let frame = 0; frame <= 2 * framesPerSecond; frame++) {
                const next = (frame / framesPerSecond) * pace;
                if (isBloomBurstFrame(age, next, seconds, pace)) bursts += 1;
                waves += countDustWavesInFrame(age, next, seconds, pace);
                age = next;
            }
            expect(bursts).toBe(1);
            expect(waves).toBe(2);
        }
    });

    it("throws no burst whose sprites would outlive the faster bloom", () => {
        const pause = 1;
        const pace = readBloomPace(pause);
        const seconds = readBloomSeconds(pause);
        const { burstSeconds } = bloomTiming;
        //  At this pace a sprite of the longest life outlasts what is left.
        expect(burstSeconds + bloomBurstLife.max * pace).toBeGreaterThan(
            seconds,
        );
        expect(
            isBloomBurstFrame(burstSeconds - 0.01, burstSeconds, seconds, pace),
        ).toBe(false);
        expect(countDustWavesInFrame(-Infinity, seconds, seconds, pace)).toBe(
            0,
        );
    });
});
