// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MathUtils } from "three";
import {
    CrosshairStyle,
    projectSpreadPixels,
    WeaponReadiness,
    useSettings,
    WeaponCrosshair,
    type CrosshairProps,
    type CrosshairWeaponState,
} from "@spawnite/engine";
import { readSpreadRadians, type SpreadStance } from "@spawnite/engine/weapons";
import { weaponData, WeaponId, weaponIds } from "../../src/weapons/arms";
import { forestEdgeCamera } from "../../src/scenes/forestEdgeCamera";
import { GunCrosshair } from "../../src/weapons/GunCrosshair";

//  Last Light's crosshair is the engine's, a steady dot with the gun's real
//  cone as a solid white ring once it aims or fires, drawn whole at
//  any width, after Arc Raiders'. Each size names the frame of its gameplay
//  video it was read off at 1080 rows, as mm:ss:ff.

afterEach(() => {
    cleanup();
    useSettings.getState().resetSettings();
});

/** Degrees across 16:9 of a reference lens the sizes below are read
 *  through. The cones are Arc Raiders' published angles, so the
 *  drawn ring follows whichever lens is in use, as the lens test pins. */
const fittedFieldOfView = 72;

/** The reference lens at 16:9: its field of view across, as the vertical
 *  one three.js projects through. */
const lens = {
    fov: MathUtils.radToDeg(
        2 *
            Math.atan(
                Math.tan(MathUtils.degToRad(fittedFieldOfView / 2)) * (9 / 16),
            ),
    ),
    zoom: 1,
};

/** The pixels `gun`'s cone draws at on a 1080-row screen, as `stance`,
 *  through `through`, the reference lens unless named. */
function readSpreadPixels(
    gun: WeaponId,
    stance: SpreadStance,
    through: { fov: number; zoom: number } = lens,
) {
    return projectSpreadPixels(through, {
        radians: readSpreadRadians(weaponData[gun].spread, {
            bloom: null,
            nowSeconds: 0,
            stance,
        }),
        heightPixels: 1080,
    });
}

/** The crosshair's props for `gun` drawing `spreadPixels` across, as
 *  `state` adds. */
function propsFor(
    gun: WeaponId,
    spreadPixels: number,
    state: Partial<CrosshairWeaponState> = {},
): CrosshairProps {
    return {
        weapon: {
            weapon: gun,
            spreadRadians: 0,
            style: CrosshairStyle.Ring,
            ...state,
        },
        spreadPixels,
        widthPixels: 1920,
        heightPixels: 1080,
        blocked: null,
    };
}

const findSpread = () =>
    document.querySelector<SVGElement>('[data-crosshair-part="spread"]');
const isSpreadShown = () => findSpread()?.dataset.shown === "true";
/** The drawn ring's diameter, off its light circle. */
const readDiameter = () =>
    2 *
    Number(
        findSpread()
            ?.querySelector('circle[stroke="#ffffff"]')
            ?.getAttribute("r"),
    );

describe("Last Light's crosshair", () => {
    it("draws the same cone smaller through the wider play lens, as the angle covers fewer pixels", () => {
        const cone = weaponData[WeaponId.Revolver].spread.hipRadians;
        const through = (fieldOfView: number) =>
            projectSpreadPixels(
                {
                    fov: MathUtils.radToDeg(
                        2 *
                            Math.atan(
                                Math.tan(MathUtils.degToRad(fieldOfView / 2)) *
                                    (9 / 16),
                            ),
                    ),
                    zoom: 1,
                },
                { radians: cone, heightPixels: 1080 },
            );
        //  The pixels a radian covers at the screen's middle: f, 1080 rows.
        const focal = (fieldOfView: number) =>
            960 / Math.tan(MathUtils.degToRad(fieldOfView / 2));
        for (const fieldOfView of [72, forestEdgeCamera.fieldOfView])
            expect(through(fieldOfView)).toBeCloseTo(
                Math.tan(cone) * focal(fieldOfView),
                6,
            );
        //  At 90 across a ring draws 0.73 of its size at 72.
        expect(through(90) / through(72)).toBeCloseTo(0.7265, 3);
    });

    it("holds each gun's hip cone at rest inside the clamp", () => {
        for (const gun of weaponIds) {
            const pixels = readSpreadPixels(gun, { isAimed: false });
            render(<WeaponCrosshair {...propsFor(gun, pixels)} />);
            expect(findSpread()?.dataset.broken).toBe("false");
            cleanup();
        }
    });

    it("draws the rifle's whole cone at the hip in a jump, past the engine's clamp, never cut short", () => {
        const pixels = readSpreadPixels(WeaponId.Rifle, {
            isAimed: false,
            isInAir: true,
        });
        expect(pixels).toBeGreaterThan(0.07 * 1080);
        render(
            <GunCrosshair
                {...propsFor(WeaponId.Rifle, pixels, { isBlooming: true })}
            />,
        );
        const spread = findSpread();
        expect(spread?.dataset.broken).toBe("false");
        expect(Number(spread?.dataset.radius)).toBeCloseTo(pixels);
    });

    it.each([WeaponId.Revolver, WeaponId.Rifle])(
        "draws the aimed %s's solid white 2.5 px ring with no gaps, round a white dot a head shot is aimed with",
        (gun) => {
            const still = readSpreadPixels(gun, { isAimed: true });
            render(
                <GunCrosshair {...propsFor(gun, still, { isAimed: true })} />,
            );
            expect(findSpread()?.dataset.shape).toBe(CrosshairStyle.Ring);
            const ring = findSpread()?.querySelector(
                'circle[stroke="#ffffff"]',
            );
            expect(ring?.getAttribute("stroke-dasharray")).toBeNull();
            expect(Number(ring?.getAttribute("stroke-width"))).toBe(2.5);
            expect(Number(findSpread()?.getAttribute("opacity"))).toBe(1);
            const dots = [
                ...(document
                    .querySelector('[data-crosshair-part="centre"]')
                    ?.querySelectorAll("circle") ?? []),
            ];
            expect(dots).toHaveLength(1);
            expect(dots[0]?.getAttribute("fill")).toBe("#ffffff");
        },
    );

    it("keeps the dot as the aim raises the ring round it and lowers it, both white with no dark edge", () => {
        const still = readSpreadPixels(WeaponId.Revolver, { isAimed: false });
        const hip = <GunCrosshair {...propsFor(WeaponId.Revolver, still)} />;
        const aimed = (
            <GunCrosshair
                {...propsFor(WeaponId.Revolver, still, { isAimed: true })}
            />
        );
        const findDots = () => [
            ...(document
                .querySelector('[data-crosshair-part="centre"]')
                ?.querySelectorAll("circle") ?? []),
        ];
        const { rerender } = render(hip);
        expect(isSpreadShown()).toBe(false);
        expect(findDots()).toHaveLength(1);
        expect(findDots()[0]?.getAttribute("fill")).toBe("#ffffff");
        expect(Number(findDots()[0]?.getAttribute("r"))).toBe(1);
        rerender(aimed);
        expect(isSpreadShown()).toBe(true);
        expect(findDots()).toHaveLength(1);
        expect(Number(findDots()[0]?.getAttribute("r"))).toBe(1);
        const rings = [...(findSpread()?.querySelectorAll("circle") ?? [])];
        expect(rings).toHaveLength(1);
        expect(rings[0]?.getAttribute("stroke")).toBe("#ffffff");
        rerender(hip);
        expect(isSpreadShown()).toBe(false);
        expect(findDots()).toHaveLength(1);
        //  The player's Outline row still draws a dark edge under each.
        act(() => useSettings.getState().changeSetting("crosshairOutline", 1));
        expect(findDots()).toHaveLength(2);
        expect(findDots()[0]?.getAttribute("fill")).toBe("rgba(0, 0, 0, 0.85)");
        rerender(aimed);
        expect(findDots()).toHaveLength(2);
        const edged = [...(findSpread()?.querySelectorAll("circle") ?? [])];
        expect(edged).toHaveLength(2);
        expect(edged[0]?.getAttribute("stroke")).toBe("rgba(0, 0, 0, 0.85)");
        expect(Number(edged[0]?.getAttribute("stroke-width"))).toBe(4.5);
    });

    it.each([
        ["standing", {}],
        ["walking", { isWalking: true }],
        ["crouched", { isCrouched: true }],
        ["in the air", { isInAir: true }],
    ])(
        "shows every weapon's dot alone at the hip %s, as Arc Raiders' with the gun carried",
        (_, stance) => {
            //  Arc Raiders' Kettle at cover, 07:10:00, and its Anvil at
            //  rest, 00:29:20: the dot alone.
            for (const gun of weaponIds) {
                const pixels = readSpreadPixels(gun, {
                    isAimed: false,
                    ...stance,
                });
                const isMoving = "isWalking" in stance || "isInAir" in stance;
                render(
                    <GunCrosshair {...propsFor(gun, pixels, { isMoving })} />,
                );
                expect(isSpreadShown()).toBe(false);
                expect(
                    document.querySelector('[data-crosshair-part="centre"]'),
                ).not.toBeNull();
                cleanup();
            }
        },
    );

    it("swells the revolver's hip shot over 0.3 s from its cone, as the Anvil's does from 12:22:06", () => {
        vi.useFakeTimers();
        try {
            const { spread } = weaponData[WeaponId.Revolver];
            const hip = spread.hipRadians;
            const still = readSpreadPixels(WeaponId.Revolver, {
                isAimed: false,
            });
            const { rerender } = render(
                <GunCrosshair
                    {...propsFor(WeaponId.Revolver, still, {
                        spreadRadians: hip,
                        bloomRadians: 0,
                        shotCount: 0,
                    })}
                />,
            );
            const bloom = spread.bloom?.perShotRadians ?? 0;
            const shot = projectSpreadPixels(lens, {
                radians: hip + bloom,
                heightPixels: 1080,
            });
            rerender(
                <GunCrosshair
                    {...propsFor(WeaponId.Revolver, shot, {
                        spreadRadians: hip + bloom,
                        bloomRadians: bloom,
                        shotCount: 1,
                        isBlooming: true,
                    })}
                />,
            );
            //  The cone at once, as the Anvil's 103 px at its shot.
            const atShot = readDiameter();
            expect(atShot).toBeCloseTo(2 * shot, 0);
            act(() => {
                vi.advanceTimersByTime(300);
            });
            //  Its widest near the Anvil's 160 px at +0.33 s.
            expect(readDiameter()).toBeGreaterThan(atShot + 25);
        } finally {
            vi.useRealTimers();
        }
    });

    it("shows the dot alone at full white in a sprint, as the Anvil's at 01:04:20", () => {
        const still = readSpreadPixels(WeaponId.Revolver, { isAimed: false });
        render(
            <GunCrosshair
                {...propsFor(WeaponId.Revolver, still, {
                    isMoving: true,
                    readiness: WeaponReadiness.Unavailable,
                })}
            />,
        );
        expect(isSpreadShown()).toBe(false);
        const dot = document.querySelector(
            '[data-crosshair-part="centre"] circle[fill="#ffffff"]',
        );
        expect(dot?.getAttribute("opacity")).toBeNull();
    });

    /** The lens `across` degrees across 16:9, zoomed `zoom` times. */
    const lensAcross = (across: number, zoom: number) => ({
        fov: MathUtils.radToDeg(
            2 * Math.atan(Math.tan(MathUtils.degToRad(across / 2)) * (9 / 16)),
        ),
        zoom,
    });

    it.each([
        ["the play camera's 72 degrees", 72, 1],
        ["the camera's least 50 degrees", 50, 1],
        ["a 90-degree play lens", 90, 1],
        ["the player's widest 120 degrees", 120, 1],
        ["an aim lens 1.4 times narrower", 72, 1.4],
        ["the scope's 1.5x at the widest", 120, 1.5],
    ])(
        "draws each gun's ring at its true cone through %s, aimed and in a hip shot's bloom, still, walking and crouched, never wider",
        (_, across, zoom) => {
            const through = lensAcross(across, zoom);
            for (const gun of weaponIds)
                for (const isAimed of [true, false])
                    for (const stance of [
                        {},
                        { isWalking: true },
                        { isCrouched: true },
                    ]) {
                        const pixels = readSpreadPixels(
                            gun,
                            { isAimed, ...stance },
                            through,
                        );
                        //  A bloom keeps a hip ring drawn; no shot is
                        //  counted, so no pulse widens it.
                        render(
                            <GunCrosshair
                                {...propsFor(gun, pixels, {
                                    isAimed,
                                    isBlooming: !isAimed,
                                })}
                            />,
                        );
                        expect(isSpreadShown()).toBe(true);
                        expect(readDiameter()).toBeCloseTo(2 * pixels, 1);
                        cleanup();
                    }
        },
    );

    it("throws the aimed revolver's ring past its bloomed cone on a shot, then holds at that cone while the bloom holds", () => {
        //  The Anvil's aimed shot throws its ring at once and closes it by
        //  +0.3 s to where its bloom holds (00:34:41 and five shots alike).
        vi.useFakeTimers();
        try {
            const { spread } = weaponData[WeaponId.Revolver];
            const aimed = { isAimed: true };
            const settled = readSpreadPixels(WeaponId.Revolver, aimed);
            const { rerender } = render(
                <GunCrosshair
                    {...propsFor(WeaponId.Revolver, settled, {
                        ...aimed,
                        spreadRadians: spread.aimedRadians ?? 0,
                        bloomRadians: 0,
                        shotCount: 0,
                    })}
                />,
            );
            const bloom = spread.bloom?.perShotRadians ?? 0;
            const cone = (spread.aimedRadians ?? 0) + bloom;
            const shot = projectSpreadPixels(lens, {
                radians: cone,
                heightPixels: 1080,
            });
            rerender(
                <GunCrosshair
                    {...propsFor(WeaponId.Revolver, shot, {
                        ...aimed,
                        spreadRadians: cone,
                        bloomRadians: bloom,
                        shotCount: 1,
                        isBlooming: true,
                    })}
                />,
            );
            //  The pulse throws it past the bloomed cone by a sizeable step.
            expect(readDiameter()).toBeGreaterThan(2 * shot + 20);
            act(() => {
                vi.advanceTimersByTime(300);
            });
            //  The pulse is gone; the bloom still holds the true cone.
            expect(readDiameter()).toBeGreaterThan(2 * shot - 1);
            expect(readDiameter()).toBeLessThan(2 * shot + 8);
        } finally {
            vi.useRealTimers();
        }
    });

    it("draws the Anvil's reload ring alone, 26 px across and 3 px wide, filling over a faint track", () => {
        //  The Anvil's reload circle: 01:09:40, 11:04:00.
        render(
            <GunCrosshair
                {...propsFor(WeaponId.Revolver, 30, {
                    readiness: WeaponReadiness.Reloading,
                    reloadShare: 0.5,
                })}
            />,
        );
        const ring = document.querySelector(
            '[data-crosshair-part="reload"] circle[stroke="#ffffff"]:not([data-track])',
        );
        expect(Number(ring?.getAttribute("r"))).toBe(13);
        expect(Number(ring?.getAttribute("stroke-width"))).toBe(3);
        expect(
            document.querySelector(
                '[data-crosshair-part="reload"] [data-track]',
            ),
        ).not.toBeNull();
        expect(isSpreadShown()).toBe(false);
        expect(
            document.querySelector('[data-crosshair-part="centre"]'),
        ).toBeNull();
    });
});
