// @vitest-environment node
import { PerspectiveCamera, Scene, Texture } from "three";
import {
    BatchedRenderer,
    IntervalValue,
    ParticleSystem,
    type ParticleEmitter,
} from "three.quarks";
import { describe, expect, it, vi } from "vitest";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    readAirStreaks,
    readCourtEffects,
    readFanDust,
    readFanGrit,
    readFanStreaks,
    readRippleGrains,
} from "../../../src/views/effects/courtEffects";
import {
    PointEffectName,
    pointEffects,
    type PlayedPoint,
} from "../../../src/views/effects/pointEffectDefinitions";
import {
    createSandFanCards,
    fanCounts,
    isAirPoint,
    sandFanCards,
    writeSandFanCards,
} from "../../../src/views/effects/sandFan";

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
const fanEffects = [
    readFanStreaks,
    readAirStreaks,
    readFanGrit,
    readRippleGrains,
    readFanDust,
];
const onSand: PlayedPoint = {
    side: Side.Blue,
    x: -8,
    y: ballRadius,
    z: 2,
    speed: 9,
    ballRadius,
    pauseSeconds: tuningDefaults.betweenPointsSeconds,
};

/** Frames of 1/120 s through the fan's whole life. */
const quickFrames = Array.from({ length: 132 }, () => 1 / 120);

/** Flies one burst of `read`'s real system from the origin through
 *  `frames`, as the court's batch steps it, with a fixed sequence of
 *  random draws: the highest particle at each frame's end, the furthest
 *  from the origin, and whether every place stayed a number. */
function fly(read: () => ParticleEmitter, frames: readonly number[]) {
    let seed = 7;
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    });
    try {
        const effect = read();
        const source = effect.system;
        if (!(source instanceof ParticleSystem))
            throw new Error("a fan effect is no particle system");
        const system = source.clone();
        //  Turned as the effect is, which the spawn copies.
        system.emitter.quaternion.copy(effect.quaternion);
        const scene = new Scene();
        const batch = new BatchedRenderer();
        scene.add(batch, system.emitter);
        batch.addSystem(system);
        scene.updateMatrixWorld(true);
        const heights: number[] = [];
        const reaches: number[] = [];
        const times: number[] = [];
        let seconds = 0;
        let isFinite = true;
        for (const frame of frames) {
            batch.update(frame);
            seconds += frame;
            let height = 0;
            let reach = 0;
            for (let index = 0; index < system.particleNum; index++) {
                const { position } = system.particles[index];
                isFinite &&= Number.isFinite(position.length());
                height = Math.max(height, position.y);
                reach = Math.max(reach, position.length());
            }
            heights.push(height);
            reaches.push(reach);
            times.push(seconds);
        }
        return {
            heights,
            reaches,
            isFinite,
            heightAt: (at: number) =>
                heights[times.findIndex((time) => time >= at - 1e-9)] ?? 0,
        };
    } finally {
        random.mockRestore();
    }
}

describe("the sand fan", () => {
    const fan = pointEffects[PointEffectName.SandFan];

    it("plays about a second, and takes the ball in its flash", () => {
        expect(fan.seconds).toBeGreaterThanOrEqual(0.9);
        expect(fan.seconds).toBeLessThanOrEqual(1.2);
        expect(fan.ballHideSeconds).toBeGreaterThan(0);
        expect(fan.ballHideSeconds).toBeLessThan(0.1);
    });

    it("keeps the side's colour in the fan through the first second", () => {
        const cards = createSandFanCards();
        const fanIndex = sandFanCards.findIndex((card) => card.name === "fan");
        const body = sandFanCards[fanIndex];
        expect(body.tint).toBe("side");
        expect(body.heat).toBeLessThan(0.1);
        writeSandFanCards(cards, { age: 0.9, point: onSand });
        expect(cards[fanIndex].opacity).toBeGreaterThan(0.1);
    });

    it("flashes a warm-white core at the contact for under 100 ms", () => {
        const cards = createSandFanCards();
        const core = sandFanCards.findIndex((card) => card.name === "core");
        writeSandFanCards(cards, { age: 0.01, point: onSand });
        expect(cards[core]?.opacity).toBeGreaterThan(0.8);
        writeSandFanCards(cards, { age: 0.1, point: onSand });
        expect(cards[core]?.opacity).toBe(0);
    });

    it("throws its fan net high, near its top by 250 ms, and lets it fall back", () => {
        //  The fan was sized against a 5 m net and stays the same height when the net moves.
        const netHeight = 5;
        const flight = fly(readFanStreaks, quickFrames);
        const top = Math.max(...flight.heights);
        expect(top).toBeGreaterThan(netHeight * 0.8);
        expect(top).toBeLessThan(netHeight * 1.3);
        expect(flight.heightAt(0.25)).toBeGreaterThan(top * 0.85);
        expect(flight.heightAt(0.9)).toBeLessThan(top * 0.8);
    });

    it.each([
        { name: "streaks", read: readFanStreaks },
        { name: "streaks in the air", read: readAirStreaks },
        { name: "grit", read: readFanGrit },
        { name: "ripple's grains", read: readRippleGrains },
    ])(
        "flies its $name the same through a slow frame as through quick ones",
        ({ read }) => {
            const quick = fly(read, quickFrames);
            //  A tenth of a second, a hitch on the frame after the point's.
            const slow = fly(read, [1 / 120, 0.1, ...quickFrames.slice(13)]);
            const quickReach = Math.max(...quick.reaches);
            const slowReach = Math.max(...slow.reaches);
            expect(slow.isFinite).toBe(true);
            expect(slowReach).toBeGreaterThan(quickReach * 0.85);
            //  A long step overshoots a little, as any step does, never far.
            expect(slowReach).toBeLessThan(quickReach * 1.25);
        },
    );

    it("draws nothing past its seconds", () => {
        const cards = createSandFanCards();
        writeSandFanCards(cards, { age: fan.seconds, point: onSand });
        for (const card of cards) expect(card.opacity).toBe(0);
        for (const read of fanEffects) {
            const system = read().system;
            if (
                !(system instanceof ParticleSystem) ||
                !(system.startLife instanceof IntervalValue)
            )
                throw new Error("a fan effect lives no interval");
            expect(system.startLife.b).toBeLessThanOrEqual(fan.seconds);
        }
    });

    it("holds its flash over the ball on the frame that takes the ball, though a long frame passed the flash's end", () => {
        const cards = createSandFanCards();
        const core = sandFanCards.findIndex((card) => card.name === "core");
        //  A frame from 33 ms to 100 ms, past the core's life.
        writeSandFanCards(cards, { age: 0.1, point: onSand });
        expect(cards[core]?.opacity).toBe(0);
        writeSandFanCards(cards, {
            age: 0.1,
            point: onSand,
            flashAgeLimit:
                pointEffects[PointEffectName.SandFan].ballHideSeconds ?? 0,
        });
        expect(cards[core]?.opacity).toBeGreaterThan(0.5);
        expect(cards[core]?.y).toBeCloseTo(onSand.y, 6);
    });

    it("reads the scoring ball's own radius: its floor cards on the sand, its core at the ball", () => {
        const small = 0.4;
        const floor = { ...onSand, y: small, ballRadius: small };
        //  A fault 0.8 m over the sand, under the default's air line.
        const fault = { ...floor, y: 1.2 };
        expect(isAirPoint(floor)).toBe(false);
        expect(isAirPoint(fault)).toBe(true);
        const cards = createSandFanCards();
        writeSandFanCards(cards, { age: 0.05, point: floor });
        sandFanCards.forEach((card, index) => {
            const drawn = cards[index];
            if (!drawn) throw new Error(`no card for ${card.name}`);
            if (card.name === "core") expect(drawn.y).toBeCloseTo(floor.y, 6);
            else if (card.isFooted)
                expect(drawn.y - drawn.height / 2).toBeCloseTo(0, 6);
            else expect(drawn.y).toBeGreaterThanOrEqual(0);
        });
    });

    it("reads a point called in the air, and keeps its ripple on the sand under it", () => {
        expect(isAirPoint(onSand)).toBe(false);
        const high = { ...onSand, y: 3 };
        expect(isAirPoint(high)).toBe(true);
        const cards = createSandFanCards();
        const read = (name: string) => {
            const drawn =
                cards[sandFanCards.findIndex((card) => card.name === name)];
            if (!drawn) throw new Error(`no card for ${name}`);
            return { ...drawn };
        };
        //  The flash bursts at the ball.
        writeSandFanCards(cards, { age: 0.05, point: high });
        const core = read("core");
        expect(core.opacity).toBeGreaterThan(0.5);
        expect(core.y).toBeCloseTo(high.y, 6);
        writeSandFanCards(cards, { age: 0.2, point: high });
        const airRipple = read("ripple");
        sandFanCards.forEach((card, index) => {
            const drawn = cards[index];
            if (!drawn) throw new Error(`no card for ${card.name}`);
            if (card.facing === "ground") expect(drawn.y).toBeLessThan(0.1);
            //  No base flare or fan stands on the sand under a ball in the
            //  air.
            if (card.name === "flare" || card.isFooted)
                expect(drawn.opacity).toBe(0);
        });
        //  Its ripple shows on the sand, smaller and fainter than a point
        //  on the sand throws.
        writeSandFanCards(cards, { age: 0.2, point: onSand });
        const sandRipple = read("ripple");
        expect(airRipple.opacity).toBeGreaterThan(0.1);
        expect(airRipple.opacity).toBeLessThan(sandRipple.opacity);
        expect(airRipple.width).toBeLessThan(sandRipple.width);
    });

    it("throws half the particles at Low", () => {
        for (const counts of Object.values(fanCounts))
            expect(counts.low).toBeLessThanOrEqual(counts.full / 2 + 1);
    });

    it("draws in batches the court's other effects already draw", () => {
        const fan = fanEffects.map((read) => read());
        const effects = readCourtEffects(new PerspectiveCamera());
        for (const effect of fan) expect(effects).toContain(effect);
        const kindOf = (effect: (typeof effects)[number]) =>
            effect.system instanceof ParticleSystem
                ? `${effect.system.material.uuid}:${effect.system.renderMode}`
                : "";
        const others = new Set(
            effects.filter((effect) => !fan.includes(effect)).map(kindOf),
        );
        for (const effect of fan) expect(others).toContain(kindOf(effect));
    });
});
