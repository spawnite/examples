// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PaintKey, paintColors } from "../../../src/car/carLook";
import {
    PreviewScheme,
    readShowroomLook,
} from "../../../src/hud/carPreview/showroomLook";
import { CarBody } from "../../../src/views/car/carBodies";
import { nightTide, apexGt } from "../../../src/views/carEffects/carSkins";
import { courtColors } from "../../../src/views/court/courtMaterials";
import { sidePaint } from "../../../src/views/car/sidePaint";

//  The showroom's car for each preview, as the game draws the car: the
//  side's color takes the body, and the paint takes the marks and the
//  trim, with the door number.

describe("readShowroomLook", () => {
    it("previews only the two sides, orange first, as the lobby and a match draw the car", () => {
        expect(Object.values(PreviewScheme)).toEqual([
            PreviewScheme.Orange,
            PreviewScheme.Blue,
        ]);
    });

    it("takes the side's color on the body and the paint on the marks, the trim and the number", () => {
        for (const [scheme, body, glow] of [
            [PreviewScheme.Orange, sidePaint.orange, courtColors.orange],
            [PreviewScheme.Blue, sidePaint.blue, courtColors.blue],
        ] as const) {
            const look = readShowroomLook({
                bodyKey: "stock",
                paint: PaintKey.Lilac,
                number: 7,
                scheme,
            });
            expect(look.bodyColor).toBe(body);
            expect(look.glowColor).toBe(glow);
            expect(look.paintColor).toBe(paintColors[PaintKey.Lilac]);
            expect(look.markColor).toBe(paintColors[PaintKey.Lilac]);
            expect(look.number).toBe(7);
            expect(look.body).toBe(CarBody.RallyBuggy);
        }
    });

    it("draws each skin's own body in the side's color, as a match draws the car that wears it", () => {
        for (const [bodyKey, body] of [
            ["nightTide", CarBody.NightTide],
            ["predator", CarBody.ApexGt],
        ] as const)
            for (const [scheme, color] of [
                [PreviewScheme.Orange, sidePaint.orange],
                [PreviewScheme.Blue, sidePaint.blue],
            ] as const) {
                const look = readShowroomLook({
                    bodyKey,
                    paint: PaintKey.Cream,
                    number: 27,
                    scheme,
                });
                expect(look.body).toBe(body);
                expect(look.bodyColor).toBe(color);
                expect(look.markColor).toBe(paintColors[PaintKey.Cream]);
            }
    });
});

it.each([
    ["nightTide", "stream", nightTide.plume, nightTide.core],
    ["predator", "afterburner", apexGt.sheath, apexGt.core],
] as const)(
    "previews the %s boost in the same colors as a blue car on court",
    (bodyKey, kind, glow, core) => {
        const look = readShowroomLook({
            bodyKey,
            scheme: PreviewScheme.Blue,
            paint: PaintKey.Cream,
            number: 27,
        });
        expect(look).toMatchObject({
            plumeKind: kind,
            glowColor: glow,
            plumeCore: core,
        });
    },
);
