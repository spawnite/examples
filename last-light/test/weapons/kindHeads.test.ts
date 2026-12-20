// @vitest-environment node
import { expect, it } from "vitest";
import {
    addOrSetTrait,
    type AuthoritativeStep,
    dealDamage,
    HealthTrait,
    HitZonesTrait,
    readGameSeconds,
    requireAuthority,
    setTrait,
    spawn,
    TargetableTrait,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    createShadeTraits,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { readGroundHeight } from "../../src/night/ground";
import {
    isKindZonedAt,
    KindPose,
    KindTimeline,
    readKindPose,
    readKindTimelinePose,
} from "../../src/weapons/cores";
import { PineBossTrait, PineBossTurnTrait } from "../../src/pine/eventTrait";
import {
    AbilitiesTrait,
    nameAbilityCooldown,
} from "@spawnite/engine/abilities";
import { startCooldown } from "@spawnite/engine/cooldowns";
import {
    guardianSlamBlow,
    heartSlamBlow,
    heavyClaw,
    pineBossSlam,
    readStepClawSeconds,
} from "../../src/night/claw";
import { ShadeHitTrait } from "../../src/creatures/flinch";
import { HitSide } from "../../src/creatures/shadeHits";
import { SiegeShadeTrait } from "../../src/night/siege";
import { isKindBlowShown } from "../../src/weapons/rules";
import { pineKneel } from "../../src/pine/bossRules";
import { openNight } from "../night/scene";

//  The room sets a heavy's head zone to its noticing pose through the
//  notice's hold, and to its stand once the hold ends; the warden's to
//  each frame of its kneel.

it("holds a heavy's head in its noticing pose through the notice's hold", async () => {
    const night = await openNight({ second: 300 });
    const heavy = spawn(requireAuthority(night.world), {
        position: [0, readGroundHeight(night.world, 0, 12), 12],
        traits: [
            ...createShadeTraits(ShadeKind.Breaker, null),
            HealthTrait({ current: 1000, maximum: 1000 }),
            TargetableTrait,
            ShadeNoticeTrait,
        ],
    });
    night.step(1 / 60);
    const pose = () =>
        readKindPose(ShadeKind.Breaker, heavy.get(HitZonesTrait) ?? []);
    expect(pose()).toBe(KindPose.Standing);
    const noticedAt = readGameSeconds(night.world);
    setTrait(requireAuthority(night.world), heavy, ShadeNoticeTrait, {
        atSeconds: noticedAt,
    });
    for (const seconds of [0.1, 0.2, 0.3]) {
        night.step(seconds - (readGameSeconds(night.world) - noticedAt));
        expect(pose(), `${seconds} s`).toBe(KindPose.Noticing);
    }
    night.step(0.5);
    expect(pose()).toBe(KindPose.Standing);
}, 60_000);

/** A warden standing 12 m out at the origin's x, facing -z, and the zones'
 *  pose the room holds it in. */
async function openWarden(isBoss = false) {
    const night = await openNight({ second: 300 });
    const authority = requireAuthority(night.world);
    const warden = spawn(authority, {
        position: [0, readGroundHeight(night.world, 0, 12), 12],
        traits: [
            ...createShadeTraits(ShadeKind.Warden, null),
            HealthTrait({ current: 100_000, maximum: 100_000 }),
            TargetableTrait,
            SiegeShadeTrait,
            ...(isBoss ? [PineBossTrait] : []),
        ],
    });
    night.step(1 / 60);
    const pose = () =>
        readKindPose(ShadeKind.Warden, warden.get(HitZonesTrait) ?? []);
    /** Whether the room holds the warden's zones of `timeline`'s frame
     *  `since` seconds in, or of one up to a room step before: the room
     *  reads its step's start. */
    const isAt = (timeline: KindTimeline, since: number) =>
        [0, 0.01, 0.02, 0.03, 0.04, 0.05].some((back) => {
            const at = since - back;
            const wanted = readKindTimelinePose(ShadeKind.Warden, timeline, at);
            return (
                wanted !== null &&
                isKindZonedAt(
                    ShadeKind.Warden,
                    warden.get(HitZonesTrait) ?? [],
                    wanted,
                )
            );
        });
    return { night, authority, warden, pose, isAt };
}

it("follows the Pine's boss's kneel frame by frame from its start, holds its last, and stands at its end", async () => {
    const { night, authority, warden, pose, isAt } = await openWarden(true);
    const startAt = readGameSeconds(night.world);
    setTrait(authority, warden, PineBossTrait, {
        kneelEndsAtSeconds: startAt + pineKneel.seconds,
        kneels: 1,
    });
    let last = -1;
    for (const seconds of [0.1, 0.3, 0.5, 2, 10]) {
        night.step(seconds - (readGameSeconds(night.world) - startAt));
        const since = readGameSeconds(night.world) - startAt;
        expect(isAt(KindTimeline.Kneel, since), `${seconds} s: ${pose()}`).toBe(
            true,
        );
        const index = Number(String(pose()).split(":")[1]);
        expect(index, `${seconds} s`).toBeGreaterThanOrEqual(last);
        last = index;
    }
    setTrait(authority, warden, PineBossTrait, {
        kneelEndsAtSeconds: -1,
        kneels: 1,
    });
    night.step(0.1);
    expect(pose()).toBe(KindPose.Standing);
}, 60_000);

/** The night's world as the room's step reads it, for a read alone. */
const readStep = (night: { world: unknown }) =>
    night.world as AuthoritativeStep;

//  The Warden never stumbles from a hit, so no page plays a flinch on one
//  and the room keeps its zones standing: only a stopped strike staggers it.
it.each([-10, 10])(
    "keeps the warden's zones standing through a hit %s m across it",
    async (x) => {
        const { night, authority, warden, pose } = await openWarden();
        const shooter = spawn(authority, {
            position: [x, readGroundHeight(night.world, x, 12), 12],
            traits: [TransformTrait],
        });
        expect(pose()).toBe(KindPose.Standing);
        dealDamage(authority, warden, { amount: 1, source: shooter });
        const hitAt = readGameSeconds(night.world);
        for (const seconds of [0.1, 0.3, 0.5]) {
            night.step(seconds - (readGameSeconds(night.world) - hitAt));
            expect(pose(), `${seconds} s`).toBe(KindPose.Standing);
        }
        expect(warden.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
    },
    60_000,
);

//  Nor in the rest after its blow's clip ends.
it("notes no flinch from a hit in the warden's rest once its blow's clip has ended", async () => {
    const { night, authority, warden, pose } = await openWarden();
    const held = warden.get(AbilitiesTrait)?.grants[0]?.ability;
    const blow = [
        heavyClaw,
        guardianSlamBlow,
        heartSlamBlow,
        pineBossSlam,
    ].find((each) => each.name === held);
    expect(blow, held).toBeDefined();
    startCooldown(authority, warden, {
        key: nameAbilityCooldown(blow!),
        seconds: blow!.settings.cooldownSeconds,
    });
    night.step(0.1);
    expect(isKindBlowShown(readStep(night), warden, ShadeKind.Warden)).toBe(
        true,
    );
    night.step(0.6);
    //  Its rest still runs, as a slam's 1.2 s does, past the clip's end.
    expect(readStepClawSeconds(readStep(night), warden)).toBeGreaterThan(0);
    expect(isKindBlowShown(readStep(night), warden, ShadeKind.Warden)).toBe(
        false,
    );
    const shooter = spawn(authority, {
        position: [-10, readGroundHeight(night.world, -10, 12), 12],
        traits: [TransformTrait],
    });
    dealDamage(authority, warden, { amount: 1, source: shooter });
    night.step(0.2);
    expect(warden.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
    expect(pose()).toBe(KindPose.Standing);
}, 60_000);

it("notes no flinch from a hit while the warden strikes the tree", async () => {
    const { night, authority, warden } = await openWarden(true);
    setTrait(authority, warden, SiegeShadeTrait, {
        wardBlowAtSeconds: readGameSeconds(night.world) + 0.3,
    });
    night.step(1 / 60);
    expect(isKindBlowShown(readStep(night), warden, ShadeKind.Warden)).toBe(
        true,
    );
    const shooter = spawn(authority, {
        position: [-10, readGroundHeight(night.world, -10, 12), 12],
        traits: [TransformTrait],
    });
    dealDamage(authority, warden, { amount: 1, source: shooter });
    night.step(1 / 60);
    expect(warden.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
}, 60_000);

//  The heavy's zones follow its hit clip, which every page plays on a hit,
//  so the room notes the hit's record.
it("notes the flinch record of a hit on a heavy", async () => {
    const night = await openNight({ second: 300 });
    const authority = requireAuthority(night.world);
    const heavy = spawn(authority, {
        position: [0, readGroundHeight(night.world, 0, 12), 12],
        traits: [
            ...createShadeTraits(ShadeKind.Breaker, null),
            HealthTrait({ current: 1000, maximum: 1000 }),
            TargetableTrait,
        ],
    });
    const shooter = spawn(authority, {
        position: [-10, readGroundHeight(night.world, -10, 12), 12],
        traits: [TransformTrait],
    });
    night.step(1 / 60);
    dealDamage(authority, heavy, { amount: 1, source: shooter });
    night.step(1 / 60);
    expect(heavy.has(ShadeHitTrait)).toBe(true);
}, 60_000);

//  The kneel is the warden's answer to the hit that meets its meter: its
//  zones follow the fall from the kneel's start, and no hit before or
//  through it notes a flinch, as no page plays one (`flinch.ts`,
//  `ShadeHerd.tsx`).
it("follows the warden's kneel from its start over the threshold's hit, and notes no flinch", async () => {
    const { night, authority, warden, isAt } = await openWarden(true);
    const shooter = spawn(authority, {
        position: [-10, readGroundHeight(night.world, -10, 12), 12],
        traits: [TransformTrait],
    });
    //  A hit, then the threshold's hit and the kneel it starts.
    dealDamage(authority, warden, { amount: 1, source: shooter });
    night.step(0.2);
    expect(warden.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
    dealDamage(authority, warden, { amount: 1, source: shooter });
    const startAt = readGameSeconds(night.world);
    setTrait(authority, warden, PineBossTrait, {
        kneelEndsAtSeconds: startAt + pineKneel.seconds,
        kneels: 1,
    });
    for (const seconds of [0.3, 0.6, 1.2]) {
        night.step(seconds - (readGameSeconds(night.world) - startAt));
        expect(
            isAt(KindTimeline.Kneel, readGameSeconds(night.world) - startAt),
            `${seconds} s`,
        ).toBe(true);
        dealDamage(authority, warden, { amount: 0, source: shooter });
    }
    night.step(0.1);
    expect(warden.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
}, 60_000);

//  Only the Pine's Warden roars on its notice: the Heart's guardian, the
//  same kind, notices as any heavy does, for the short hold its room
//  keeps it still for.
it.each([
    [true, true],
    [false, false],
] as const)(
    "holds a warden that is the Pine's boss %s in its roar through a notice: %s",
    async (isBoss, roars) => {
        const { night, authority, warden, pose, isAt } =
            await openWarden(isBoss);
        const noticedAt = readGameSeconds(night.world);
        addOrSetTrait(authority, warden, ShadeNoticeTrait, {
            atSeconds: noticedAt,
        });
        night.step(0.6);
        expect(
            isAt(KindTimeline.Roar, readGameSeconds(night.world) - noticedAt),
            String(pose()),
        ).toBe(roars);
    },
    60_000,
);

//  A hit cuts the Pine's Warden's roar on every page, so its zones never
//  return to the roar once the flinch ends, and its next roar plays again.
it.each([0.15, 0.45])(
    "leaves the warden's roar for good on a hit %s s into it",
    async (hitAfter) => {
        const { night, authority, warden, isAt } = await openWarden(true);
        const noticeAt = readGameSeconds(night.world);
        addOrSetTrait(authority, warden, ShadeNoticeTrait, {
            atSeconds: noticeAt,
        });
        night.step(hitAfter);
        addOrSetTrait(authority, warden, ShadeHitTrait, {
            atSeconds: readGameSeconds(night.world),
            side: HitSide.Left,
        });
        for (const since of [1.05, 1.2, 1.3]) {
            night.step(since - (readGameSeconds(night.world) - noticeAt));
            expect(
                isAt(
                    KindTimeline.Roar,
                    readGameSeconds(night.world) - noticeAt,
                ),
                `${since} s`,
            ).toBe(false);
        }
        night.step(0.5);
        const againAt = readGameSeconds(night.world);
        addOrSetTrait(authority, warden, ShadeNoticeTrait, {
            atSeconds: againAt,
        });
        night.step(0.3);
        expect(
            isAt(KindTimeline.Roar, readGameSeconds(night.world) - againAt),
        ).toBe(true);
    },
    60_000,
);

//  A hit that meets its meter mid-roar or mid-turn kneels the Warden
//  there and then: its zones follow the fall from the kneel's start, as
//  every page draws it.
it.each(["roar", "turn"] as const)(
    "follows the warden's kneel from its start over its %s",
    async (doing) => {
        const { night, authority, warden, isAt } = await openWarden(true);
        const doingAt = readGameSeconds(night.world);
        if (doing === "roar")
            addOrSetTrait(authority, warden, ShadeNoticeTrait, {
                atSeconds: doingAt,
            });
        else
            addOrSetTrait(authority, warden, PineBossTurnTrait, {
                atSeconds: doingAt,
                quarters: 2,
            });
        night.step(0.2);
        expect(
            isAt(
                doing === "roar" ? KindTimeline.Roar : KindTimeline.TurnLeft,
                readGameSeconds(night.world) - doingAt,
            ),
        ).toBe(true);
        const startAt = readGameSeconds(night.world);
        setTrait(authority, warden, PineBossTrait, {
            kneelEndsAtSeconds: startAt + pineKneel.seconds,
            kneels: 1,
        });
        for (const seconds of [0.1, 0.4, 0.8]) {
            night.step(seconds - (readGameSeconds(night.world) - startAt));
            expect(
                isAt(
                    KindTimeline.Kneel,
                    readGameSeconds(night.world) - startAt,
                ),
                `${seconds} s`,
            ).toBe(true);
        }
    },
    60_000,
);
