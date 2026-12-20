// @vitest-environment node
import { Color } from "three";
import { expect, it } from "vitest";
import forestEdge from "../../src/maps/forest-edge.json";
import valley from "../../src/maps/valley.json";

//  The field's grass reads one colour near and far by day. Near the eye
//  the ground between the blades takes their root's colour, and past the
//  blades it takes the field's own, the blades' body turned by their dry
//  share (the engine's `readGroundBlend` and `readFarFieldColour`). A root
//  of another hue draws the near field in it: a green root under a golden
//  field read green near the camera against an orange-yellow far.

/** A colour's hue in degrees. */
const readHue = (colour: string | Color) => {
    const hsl = { h: 0, s: 0, l: 0 };
    new Color(colour).getHSL(hsl);
    return hsl.h * 360;
};

it.each([
    ["forest-edge", forestEdge],
    ["valley", valley],
])(
    "keeps %s's field grass root in the hue of the field's body and dry share",
    (_name, map) => {
        const { cover } = map.materials["edge-grass"];
        const field = new Color(cover.colour).lerp(
            new Color(cover.dryColour),
            cover.dryShare,
        );
        expect(
            Math.abs(readHue(cover.rootColour) - readHue(field)),
        ).toBeLessThan(6);
    },
);
