// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MathUtils } from "three";
import {
    CrosshairStyle,
    projectSpreadPixels,
    useSettings,
    WeaponReadiness,
    type CrosshairWeaponState,
} from "@spawnite/engine";
import {
    defaultRecoilRiseSeconds,
    readSpreadBloomRadians,
    readSpreadRadians,
    type SpreadBloom,
} from "@spawnite/engine/weapons";
import {
    aimLensDegrees,
    weaponData,
    WeaponId,
    weaponIds,
} from "../../src/weapons/arms";
import { forestEdgeCamera } from "../../src/scenes/forestEdgeCamera";
import { GunCrosshair } from "../../src/weapons/GunCrosshair";

//  Every gun settles before its next shot: its view's kick, one shot's
//  bloom and the drawn ring are home by `settleShare` of the wait, so the
//  crosshair settles before the gun can fire, and a run of shots at the
//  gun's own rate never climbs the aim or stacks the spread.

afterEach(() => {
    cleanup();
    useSettings.getState().resetSettings();
    vi.useRealTimers();
});

/** The share of the wait by which a gun has settled, under 1 so the
 *  crosshair is home before the gun can fire. Provisional for the play
 *  check. */
const settleShare = 0.85;

/** Seconds from a shot until `gun` can fire again: its cycle, or the
 *  reload of a gun of one round, which starts on the shot. */
function readNextShotSeconds(gun: WeaponId) {
    const { cycleSeconds, rounds } = weaponData[gun];
    return rounds.magazine === 1
        ? Math.max(cycleSeconds, rounds.roundSeconds)
        : cycleSeconds;
}

/** The seconds after a shot by which `gun` has settled. */
const readSettleDeadlineSeconds = (gun: WeaponId) =>
    settleShare * readNextShotSeconds(gun);

/** The guns the rule holds for: every one. */
const settlingGuns = weaponIds;

/** The settling guns that keep rounds after a shot. A gun of one round is
 *  empty or reloading from its shot, and the ring hides until it is
 *  ready. */
const ringGuns = settlingGuns.filter(
    (gun) => weaponData[gun].rounds.magazine > 1,
);

/** One pixel at 1080 rows: the least step a player sees. */
const homePixels = 1;

/** A lens as three.js projects it, from its degrees across 16:9. */
const lensAcross = (degrees: number) => ({
    fov: MathUtils.radToDeg(
        2 * Math.atan(Math.tan(MathUtils.degToRad(degrees) / 2) * (9 / 16)),
    ),
    zoom: 1,
});

/** The bloom one shot at 0 s leaves. */
const createShotBloom = (gun: WeaponId): SpreadBloom => ({
    radiansAtLastShot: weaponData[gun].spread.bloom?.perShotRadians ?? 0,
    lastShotSeconds: 0,
});

/** One drawn frame of the ring: its time after the shot, whether it
 *  shows, and its radius in pixels. */
interface RingFrame {
    seconds: number;
    isShown: boolean;
    radius: number;
}

/** The ring's frames after one shot of `gun`, stepped at 60 frames a
 *  second at 1080 rows: at the hip through the play lens, or aimed through
 *  the gun's own aim lens, with the radius it settles at. */
function measureRingSettle(gun: WeaponId, isAimed: boolean) {
    vi.useFakeTimers();
    const { spread, cycleSeconds } = weaponData[gun];
    const lens = lensAcross(
        isAimed
            ? (weaponData[gun].aimLensDegrees ?? aimLensDegrees)
            : forestEdgeCamera.fieldOfView,
    );
    const stance = { isAimed };
    const bloom = createShotBloom(gun);
    const frameSeconds = 1 / 60;
    const settled = projectSpreadPixels(lens, {
        radians: readSpreadRadians(spread, {
            bloom: null,
            nowSeconds: 0,
            stance,
        }),
        heightPixels: 1080,
    });
    /** The crosshair's state `seconds` after the shot, -1 before it. */
    const stateAt = (seconds: number) => {
        const isShot = seconds >= 0;
        const radians = readSpreadRadians(spread, {
            bloom: isShot ? bloom : null,
            nowSeconds: seconds,
            stance,
        });
        const bloomRadians = isShot
            ? readSpreadBloomRadians(spread, { bloom, nowSeconds: seconds })
            : 0;
        const weapon: CrosshairWeaponState = {
            weapon: gun,
            style: CrosshairStyle.Ring,
            spreadRadians: radians,
            bloomRadians,
            isBlooming: bloomRadians > 0,
            isAimed,
            shotCount: isShot ? 1 : 0,
            readiness:
                isShot && seconds < cycleSeconds
                    ? WeaponReadiness.Cooldown
                    : WeaponReadiness.Ready,
        };
        return {
            weapon,
            spreadPixels: projectSpreadPixels(lens, {
                radians,
                heightPixels: 1080,
            }),
            widthPixels: 1920,
            heightPixels: 1080,
            blocked: null,
        };
    };
    const { rerender } = render(<GunCrosshair {...stateAt(-1)} />);
    const ring = () =>
        document.querySelector<SVGElement>('[data-crosshair-part="spread"]');
    const frames: RingFrame[] = [];
    const lastSeconds = readNextShotSeconds(gun) + 1;
    for (let frame = 0; frame * frameSeconds <= lastSeconds; frame++) {
        const seconds = frame * frameSeconds;
        rerender(<GunCrosshair {...stateAt(seconds)} />);
        frames.push({
            seconds,
            isShown: ring()?.dataset.shown === "true",
            radius: Number(ring()?.dataset.radius),
        });
        act(() => {
            vi.advanceTimersByTime(frameSeconds * 1000);
        });
    }
    cleanup();
    vi.useRealTimers();
    return { frames, settled };
}

describe("a gun's settle before its next shot", () => {
    it("holds for every revolver and long gun, the quick refits included", () => {
        expect(ringGuns).toContain(WeaponId.Revolver);
        expect(ringGuns).toContain(WeaponId.HeartwoodRevolver);
        expect(ringGuns).toContain(WeaponId.DoubleActionRevolver);
        expect(ringGuns).toContain(WeaponId.Rifle);
    });

    it.each(settlingGuns)(
        "ends %s's view return by its share of the wait",
        (gun) => {
            const { riseSeconds = defaultRecoilRiseSeconds, returnSeconds } =
                weaponData[gun].recoil;
            expect(riseSeconds + returnSeconds).toBeLessThanOrEqual(
                readSettleDeadlineSeconds(gun),
            );
        },
    );

    it.each(settlingGuns)(
        "recovers one shot's bloom of %s by its share of the wait",
        (gun) => {
            const { spread } = weaponData[gun];
            const bloom = createShotBloom(gun);
            expect(
                readSpreadBloomRadians(spread, {
                    bloom,
                    nowSeconds: readSettleDeadlineSeconds(gun),
                }),
            ).toBe(0);
        },
    );

    it.each(
        ringGuns.flatMap((gun) => [
            [gun, "hip"],
            [gun, "aimed"],
        ]),
    )(
        "draws %s's ring home at the %s by its share of the wait, and hides it only once home",
        (gun, stance) => {
            const { frames, settled } = measureRingSettle(
                gun,
                stance === "aimed",
            );
            const [shot] = frames;
            //  The shot throws the ring wide, where it shows.
            expect(shot?.isShown).toBe(true);
            expect(shot?.radius).toBeGreaterThan(settled + homePixels);
            const deadline = readSettleDeadlineSeconds(gun);
            const frameSeconds = frames[1]?.seconds ?? 0;
            frames.forEach((frame, index) => {
                //  The frame drawn at the deadline is the last one before it.
                const isHomeDue = frame.seconds + frameSeconds > deadline;
                const hidesNext = frames[index + 1]?.isShown === false;
                if (frame.isShown && (isHomeDue || hidesNext))
                    expect(
                        Math.abs(frame.radius - settled),
                        `${frame.seconds.toFixed(3)} s`,
                    ).toBeLessThanOrEqual(homePixels);
            });
            //  Aimed, the ring stays.
            if (stance === "aimed")
                expect(frames.every((frame) => frame.isShown)).toBe(true);
        },
    );
});
