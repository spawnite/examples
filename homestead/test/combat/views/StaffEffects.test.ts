import { holdTestTempo } from "../tempo";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { ChainAct, chainBoltTuning } from "../../../src/combat/chainBolt";
import { comboColors } from "../../../src/combat/combo";
import {
    ProjectileName,
    projectileKinds,
} from "../../../src/combat/projectiles";
import {
    CastName,
    findCast,
    readStaffHead,
    staffBoltHeads,
    staffCasts,
    staffDefaults,
    staffHeads,
    staffTuning,
} from "../../../src/combat/staff";
import staffEffectsData from "../../../src/combat/effects/staff-effects.json";
import {
    adventurerHead,
    chargeMotes,
    fireGather,
    gemEffect,
    GemClip,
    orbGroundLinger,
    orbGroundRingPixels,
    orbGroundSheet,
    readGemCast,
    readGemClip,
    readGemEffectHead,
    readGemEffectScale,
    readGemFlip,
    readGemSpeed,
    readMote,
    readMoteFlow,
    readOrbGround,
    staffEffectsSheet,
} from "../../../src/combat/views/StaffEffects";

holdTestTempo();

const castOf = (name: CastName) =>
    staffCasts.findIndex((cast) => cast.name === name) + 1;

describe("the gem's drawn effect", () => {
    it("gathers fire through the fire bolt's wind-up, and nothing after its release", () => {
        const fire = { ...staffDefaults, cast: castOf(CastName.FireBolt) };
        expect(readGemClip(fire)).toBe(GemClip.FireGather);
        expect(readGemClip({ ...fire, isReleased: true })).toBeUndefined();
    });

    it("charges from the orb's first held frame and loops once it is ready", () => {
        const held = { ...staffDefaults, isCharging: true };
        expect(readGemClip(held)).toBe(GemClip.ArcaneCharge);
        expect(readGemClip({ ...held, isOrbReady: true })).toBe(
            GemClip.ArcaneCharged,
        );
    });

    it("gathers arcane light through a bolt's and the orb's wind-up, and nothing between casts", () => {
        expect(readGemClip(staffDefaults)).toBeUndefined();
        for (const name of [CastName.Bolt, CastName.GreatBolt, CastName.Orb]) {
            const cast = { ...staffDefaults, cast: castOf(name) };
            expect(readGemClip(cast)).toBe(GemClip.ArcaneGather);
            expect(readGemClip({ ...cast, isReleased: true })).toBeUndefined();
        }
    });

    it("keeps the charged loop through the charged orb's wind-up", () => {
        const cast = { ...staffDefaults, cast: castOf(CastName.ChargedOrb) };
        expect(readGemClip(cast)).toBe(GemClip.ArcaneCharged);
    });

    it("plays a bolt's gather to its last frame on that bolt's release", () => {
        const gather = staffEffectsSheet.clips[GemClip.ArcaneGather];
        for (const name of [CastName.Bolt, CastName.GreatBolt, CastName.Orb]) {
            const cast = findCast(name);
            expect(
                gather.lengthSeconds / readGemSpeed(GemClip.ArcaneGather, cast),
            ).toBeCloseTo(cast.windupSeconds / staffTuning.tempo);
        }
    });

    it("plays the fire's gather to its last frame on the release, and the charge on the ready", () => {
        const gather = staffEffectsSheet.clips[GemClip.FireGather];
        const windup =
            findCast(CastName.FireBolt).windupSeconds / staffTuning.tempo;
        expect(
            gather.lengthSeconds / readGemSpeed(GemClip.FireGather),
        ).toBeCloseTo(windup);
        const charge = staffEffectsSheet.clips[GemClip.ArcaneCharge];
        expect(
            charge.lengthSeconds / readGemSpeed(GemClip.ArcaneCharge),
        ).toBeCloseTo(staffTuning.chargeSeconds);
    });
});

describe("the gem's effects in every facing", () => {
    const aims = Array.from({ length: 8 }, (_, index) => {
        const angle = (index / 8) * 2 * Math.PI;
        return readStaffHead(Math.cos(angle), Math.sin(angle), { x: 0, y: 0 });
    });
    const gems = [
        ...aims,
        ...Object.values(staffHeads),
        ...Object.values(staffBoltHeads).flat(),
    ];
    const clips = [
        GemClip.ArcaneGather,
        GemClip.ArcaneCharge,
        GemClip.ArcaneCharged,
    ];

    it("sets the fire's gather on the gem, its flames leaning away from the head, in every frame of the cast", () => {
        const { frame } = staffEffectsData.frames["fire-gather_0"];
        const metres = fireGather.scale / staffEffectsSheet.pixelsPerMetre;
        for (const gem of gems) {
            const at = readGemEffectHead(
                gem,
                { x: 0, y: 0 },
                GemClip.FireGather,
            );
            const isFlipped = readGemFlip(gem);
            expect(isFlipped).toBe(gem.x < adventurerHead.x);
            const across = (fireGather.gem.x + 0.5 - frame.w / 2) * metres;
            const down = (fireGather.gem.y + 0.5 - frame.h / 2) * metres;
            expect(at.x + (isFlipped ? -across : across)).toBeCloseTo(gem.x, 3);
            expect(at.y - down).toBeCloseTo(gem.y, 3);
        }
    });

    it("keeps the arcane light on the gem, and beside the face small and clear of the head, in every facing and each diagonal's fallback", () => {
        const texel = 1 / staffEffectsSheet.pixelsPerMetre;
        for (const gem of gems)
            for (const clip of clips) {
                const at = readGemEffectHead(gem, { x: 0, y: 0 }, clip);
                const frame = staffEffectsData.frames[`${clip}_0`].frame;
                const radius =
                    (frame.w / 2 / staffEffectsSheet.pixelsPerMetre) *
                    readGemEffectScale(gem, clip);
                //  The gem stands inside the light, never beside it.
                expect(
                    Math.hypot(at.x - gem.x, at.y - gem.y),
                ).toBeLessThanOrEqual(radius / 2 + 1e-9);
                expect(radius).toBeLessThanOrEqual(
                    (frame.w / 2 / staffEffectsSheet.pixelsPerMetre) *
                        gemEffect.scale +
                        1e-9,
                );
                //  Clear of the head, but for the gem's own size where the
                //  gem stands at the face.
                const clearance =
                    Math.hypot(
                        at.x - adventurerHead.x,
                        at.y - adventurerHead.y,
                    ) -
                    radius -
                    adventurerHead.radius;
                if (radius > gemEffect.faceRadius + 1e-9)
                    expect(clearance).toBeGreaterThanOrEqual(-texel);
                else expect(radius).toBeCloseTo(gemEffect.faceRadius);
            }
    });
});

describe("the energy the orb draws in from the air", () => {
    const charging = (heldSeconds: number) => ({
        ...staffDefaults,
        isCharging: true,
        heldSeconds,
        isOrbReady: heldSeconds >= staffTuning.chargeSeconds,
    });
    const shown = (heldSeconds: number) => {
        const flow = readMoteFlow(charging(heldSeconds));
        if (!flow) return [];
        const at = new Vector3();
        return Array.from({ length: flow.cap }, (_, index) =>
            readMote(flow, index, 0, at) > 0 ? at.clone() : undefined,
        ).filter((mote) => mote !== undefined);
    };

    it("starts each mote 1 to 1.5 m out, some from above, and ends it at the ball", () => {
        const flow = readMoteFlow(charging(0.2));
        expect(flow).toBeDefined();
        if (!flow) return;
        const at = new Vector3();
        let above = 0;
        for (let index = 0; index < flow.cap; index += 1) {
            const start = { ...flow, phase: index * flow.stagger + 1e-6 };
            expect(readMote(start, index, 0, at)).toBeGreaterThanOrEqual(0);
            expect(at.length()).toBeGreaterThanOrEqual(chargeMotes.near - 1e-3);
            expect(at.length()).toBeLessThanOrEqual(chargeMotes.far + 1e-3);
            if (at.y > Math.hypot(at.x, at.z)) above += 1;
            const end = { ...flow, phase: index * flow.stagger + 0.999 };
            readMote(end, index, 0, at);
            expect(at.length()).toBeLessThan(0.01);
        }
        expect(above).toBeGreaterThan(0);
        expect(above).toBeLessThan(flow.cap / 2);
    });

    it("draws more motes as the charge fills, faster toward the ready", () => {
        expect(shown(0.05).length).toBeLessThan(shown(0.25).length);
        expect(shown(0.25).length).toBeLessThan(shown(0.44).length);
        const early = readMoteFlow(charging(0.05))?.phase ?? 0;
        const middle = readMoteFlow(charging(0.1))?.phase ?? 0;
        const late = readMoteFlow(charging(0.4))?.phase ?? 0;
        const later = readMoteFlow(charging(0.45 - 1e-6))?.phase ?? 0;
        expect((later - late) / 0.05).toBeGreaterThan((middle - early) / 0.05);
    });

    it("stops at the ready flash", () => {
        expect(
            readMoteFlow(charging(staffTuning.chargeSeconds)),
        ).toBeUndefined();
        expect(readMoteFlow(staffDefaults)).toBeUndefined();
    });

    it("gathers a few, from nearer, through a tapped orb's wind-up, and none for the fire", () => {
        const orb = {
            ...staffDefaults,
            cast: castOf(CastName.Orb),
            seconds: 0.05,
        };
        const flow = readMoteFlow(orb);
        expect(flow?.cap).toBeLessThan(chargeMotes.cap);
        expect(flow?.far).toBeLessThan(chargeMotes.near);
        expect(readMoteFlow({ ...orb, isReleased: true })).toBeUndefined();
        expect(
            readMoteFlow({ ...orb, cast: castOf(CastName.FireBolt) }),
        ).toBeUndefined();
    });
});

describe("an orb's mark on the ground", () => {
    const orb = projectileKinds[ProjectileName.Orb];

    it("draws its outer ring at the burst's own radius", () => {
        const look = readOrbGround(orb.burstRadius, 0, 0);
        expect(look.frame).toBe(0);
        expect(
            (look.metres * orbGroundRingPixels) /
                orbGroundSheet.frames[0].width,
        ).toBeCloseTo(orb.burstRadius);
    });

    it("holds its last frame as the scorch did, then fades out", () => {
        {
            const length = orbGroundSheet.clips.mark.lengthSeconds;
            const held = readOrbGround(orb.burstRadius, 0, length + 0.5);
            expect(held.frame).toBe(9);
            expect(held.opacity).toBe(1);
            const { holdSeconds, fadeSeconds } = orbGroundLinger;
            const fading = readOrbGround(
                orb.burstRadius,
                0,
                length + holdSeconds + fadeSeconds / 2,
            );
            expect(fading.opacity).toBeCloseTo(0.5);
            expect(
                readOrbGround(
                    orb.burstRadius,
                    0,
                    length + holdSeconds + fadeSeconds + 0.01,
                ).frame,
            ).toBe(-1);
        }
    });

    it("takes the combo's colour at a level", () => {
        expect(readOrbGround(2, 2, 0).color).toBe(comboColors[2]);
        expect(readOrbGround(2, 0, 0).color).toBe("#ffffff");
    });
});

//  The chain bolt gathers at the gem as the staff's own casts do, the
//  gather following the gem rather than left where the press was.
describe("the chain bolt's gather", () => {
    const chain = (act: ChainAct, seconds: number) => ({
        act,
        seconds,
        rowAimX: 1,
        rowAimZ: 0,
    });

    it("gathers arcane light and motes from the air at the gem, through its whole gather", () => {
        for (const seconds of [0, 0.1, chainBoltTuning.gatherSeconds - 0.02]) {
            const gem = readGemCast(
                staffDefaults,
                chain(ChainAct.Gather, seconds),
            );
            expect(readGemClip(gem)).toBe(GemClip.ArcaneGather);
            expect(readMoteFlow(gem)).toBeDefined();
        }
    });

    it("plays the gather to its last frame on the first strike", () => {
        const gem = readGemCast(staffDefaults, chain(ChainAct.Gather, 0));
        const gather = staffEffectsSheet.clips[GemClip.ArcaneGather];
        expect(
            gather.lengthSeconds / readGemSpeed(GemClip.ArcaneGather, gem),
        ).toBeCloseTo(chainBoltTuning.gatherSeconds);
    });

    it("leaves the gem to the staff once the chain strikes", () => {
        const gem = readGemCast(staffDefaults, chain(ChainAct.Chain, 0.31));
        expect(readGemClip(gem)).toBeUndefined();
    });
});
