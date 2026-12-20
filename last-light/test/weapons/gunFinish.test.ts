// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GunFamily } from "../../src/weapons/gunFamily";
import {
    bonePanels,
    emberLines,
    emberSideLines,
    readPartLining,
    revolverCylinder,
    type SidePoint,
} from "../../src/weapons/gunFinish";
import { readRevolverRefits } from "../../src/weapons/HeldRevolver";
import { WeaponId } from "../../src/weapons/arms";
import {
    revolverModel,
    rifleModel,
    type GunModelPart,
} from "../../src/weapons/gunModels";

//  The Ember Line's copper line runs on parts that stay still against
//  each other, so no animation breaks it: off the revolver's cylinder, and
//  along the rifle from muzzle to butt. The revolver's hammer, which moves
//  alone, wears its copper whole. Boxes read from the heartwood tiers'
//  side views in the gun's axes.

/** Points every millimetre along `points`. */
function sample(points: readonly SidePoint[]): SidePoint[] {
    const out: SidePoint[] = [];
    for (let index = 1; index < points.length; index++) {
        const [az, ay] = points[index - 1];
        const [bz, by] = points[index];
        const steps = Math.ceil(Math.hypot(bz - az, by - ay) / 0.001);
        for (let step = 0; step <= steps; step++) {
            const share = step / steps;
            out.push([az + (bz - az) * share, ay + (by - ay) * share]);
        }
    }
    return out;
}

/** Whether the faces within `reach` of `point` reach into a box. */
function reaches(
    [z, y]: SidePoint,
    reach: number,
    box: { z: readonly number[]; y: readonly number[] },
) {
    return (
        z + reach > box.z[0] &&
        z - reach < box.z[1] &&
        y + reach > box.y[0] &&
        y - reach < box.y[1]
    );
}

describe("the Ember Line", () => {
    const revolver = emberLines[GunFamily.Revolver];
    const rifle = emberLines[GunFamily.Rifle];
    //  The cylinder's side as revolver-break.glb draws it, apart from the
    //  constant under test: radius 0.0275 about its axis, from its front
    //  face at z -0.074 to its back.
    const axis = revolverModel.cylinderBack[1];
    const cylinder = {
        z: [-0.074, revolverModel.cylinderBack[2]],
        y: [axis - 0.0275, axis + 0.0275],
    } as const;

    it("keeps off the revolver's cylinder", () => {
        for (const point of revolver.runs.flatMap(sample))
            expect(reaches(point, revolver.reach, cylinder), point.join()).toBe(
                false,
            );
    });

    it("carries the revolver's band over the frame's top, down its rear face and the back strap", () => {
        const points = revolver.runs.flatMap(sample);
        const nearest = ([z, y]: SidePoint) =>
            Math.min(...points.map(([pz, py]) => Math.hypot(pz - z, py - y)));
        //  The frame's top at its rear edge, its rear face beside the
        //  hammer, and the back strap's top, from revolver.glb's outline.
        for (const point of [
            [0.012, 0.0683],
            [0.0182, 0.036],
            [0.0245, 0.02],
        ] as const)
            expect(nearest(point), point.join()).toBeLessThan(revolver.reach);
    });

    it("caps the revolver's hammer whole rather than running the band onto it", () => {
        expect(
            readPartLining(GunFamily.Revolver, revolverModel.hammer),
        ).toEqual({ isLined: false, isCapped: true });
    });

    it("runs one copper line along the revolver barrel's side, ahead of the cylinder", () => {
        const side = emberSideLines[GunFamily.Revolver];
        expect(side).toBeDefined();
        if (!side) return;
        const ends = [side.from, side.to];
        for (const [z, y] of ends) {
            expect(z + side.halfWidth).toBeLessThan(cylinder.z[0]);
            expect(y).toBeGreaterThan(0.025);
            expect(y).toBeLessThan(0.06);
        }
        expect(Math.min(side.from[0], side.to[0])).toBeLessThan(-0.2);
    });

    it("keeps the break's own faces off the cylinder that rides on it", () => {
        expect(revolverCylinder.front).toBeLessThanOrEqual(cylinder.z[0]);
        expect(revolverCylinder.top).toBeGreaterThanOrEqual(cylinder.y[1]);
    });

    it("runs each gun from its muzzle to its butt", () => {
        const first = (line: typeof revolver) => line.runs[0][0];
        const last = (line: typeof revolver) => {
            const run = line.runs[line.runs.length - 1];
            return run[run.length - 1];
        };
        expect(first(revolver)[0]).toBeCloseTo(revolverModel.muzzle[2], 2);
        expect(first(rifle)[0]).toBeGreaterThan(rifleModel.muzzle[2]);
        expect(first(rifle)[0]).toBeLessThan(rifleModel.muzzle[2] + 0.04);
        //  Over the grip's heel and down the stock's butt plate.
        expect(last(revolver)[1]).toBeLessThan(-0.08);
        expect(last(rifle)[0]).toBeGreaterThan(0.4);
        expect(last(rifle)[1]).toBeLessThan(-0.1);
    });
});

/** Whether a value of a gun's model table is one of its drawn parts. */
const isPart = (value: unknown): value is GunModelPart =>
    typeof value === "object" && value !== null && "model" in value;

//  Every part either gun draws, the top tier's refits included, with where
//  it carries the line: never on a part that moves against its neighbour,
//  and on the revolver's break only off the cylinder that rides on it.
const ahead = { isLined: true, keepsOff: revolverCylinder };
const parts = [
    [
        "revolver frame",
        GunFamily.Revolver,
        revolverModel.frame,
        { isLined: true },
    ],
    [
        "revolver hammer",
        GunFamily.Revolver,
        revolverModel.hammer,
        { isLined: false, isCapped: true },
    ],
    ["revolver break", GunFamily.Revolver, revolverModel.barrelAssembly, ahead],
    ...readRevolverRefits(WeaponId.HeartwoodRevolver).map(
        (part) =>
            [
                `revolver refit ${part.model}`,
                GunFamily.Revolver,
                part,
                part.at === revolverModel.barrelAssembly.at
                    ? ahead
                    : { isLined: true },
            ] as const,
    ),
    //  Every rifle part the model names, so a part a tier adds later is
    //  classified here without a new row: the body and the heavy barrel
    //  that replaces the body's carry the line, and nothing else does.
    ...Object.entries(rifleModel).flatMap(([key, value]: [string, unknown]) =>
        isPart(value)
            ? [
                  [
                      `rifle ${key}`,
                      GunFamily.Rifle,
                      value,
                      { isLined: key === "body" || key === "heavyBarrel" },
                  ] as const,
              ]
            : [],
    ),
] as const;

it.each(parts)(
    "lines the %s as its motion allows",
    (_name, family, part, lining) => {
        expect(readPartLining(family, part)).toEqual(lining);
    },
);

describe("the Bone", () => {
    const [grip, barrel, rear] = bonePanels[GunFamily.Revolver];

    /** Whether `point` lies inside `panel`'s box. */
    const inside = (
        panel: (typeof bonePanels)[GunFamily.Revolver][number],
        [z, y]: SidePoint,
    ) => {
        const dz = z - panel.middle[0];
        const dy = y - panel.middle[1];
        const along = dz * panel.along[0] + dy * panel.along[1];
        const across = -dz * panel.along[1] + dy * panel.along[0];
        return (
            Math.abs(along) < panel.half[0] && Math.abs(across) < panel.half[1]
        );
    };

    it("dresses the revolver's grip, the barrel's sides and its rear", () => {
        expect(grip.pine).toBeDefined();
        expect(barrel.upOrBackOnly).toBeUndefined();
        expect(rear.upOrBackOnly).toBe(true);
    });

    it("carries antler onto the back strap above the hand and the hammer's spur", () => {
        //  The back strap's top and the spur's back, from revolver.glb's and
        //  revolver-hammer.glb's outlines.
        for (const point of [
            [0.0245, 0.02],
            [0.0182, 0.036],
            [0.0347, 0.0705],
        ] as const)
            expect(inside(rear, point), point.join()).toBe(true);
    });

    it("keeps the rear's antler off the cylinder", () => {
        const front = rear.middle[0] - rear.half[1];
        expect(front).toBeGreaterThan(-0.026);
    });
});
