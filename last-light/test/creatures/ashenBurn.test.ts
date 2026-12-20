import type { Vector3Like } from "three";
import { expect, it } from "vitest";
import { ashenBurn } from "../../src/creatures/ashenGlow";
import { deathBand } from "../../src/creatures/shadeMaterials";

//  A dying Ashen burns away to embers: a thin hot line at the burn's
//  edge, an orange glow behind it, then char, where one deep red band
//  across the edge lit whole patches of the body a flat pink.

const readHue = ({ x, y, z }: Vector3Like) => ({ green: y / x, blue: z / x });

it("burns a thin hot line inside the glow, and the glow inside the char", () => {
    const { x: hot, y: glow, z: char } = ashenBurn.widths.value;
    expect(hot).toBeGreaterThan(0);
    expect(hot).toBeLessThan(glow);
    expect(glow).toBeLessThan(char);
    //  Under half the red band's width, so the glow stays a line along
    //  the edge and never fills a patch.
    expect(glow).toBeLessThan(deathBand / 2);
});

it("burns orange behind a yellower hot line, never the red that read as pink", () => {
    const hot = readHue(ashenBurn.hot.value);
    const glow = readHue(ashenBurn.glow.value);
    expect(glow.green).toBeGreaterThan(0.2);
    expect(glow.green).toBeLessThan(0.45);
    expect(hot.green).toBeGreaterThan(glow.green);
    //  Blue near 0, so the Deep's night grade spares the burn as it
    //  spares the creatures' other glows.
    expect(hot.blue).toBeLessThan(0.02);
    expect(glow.blue).toBeLessThan(0.02);
});

it("chars the body behind the glow darker without a light of its own", () => {
    const { x: char, y: embers } = ashenBurn.char.value;
    expect(char).toBeGreaterThan(0.5);
    expect(char).toBeLessThanOrEqual(1);
    //  The embers left in the char glow under the line itself.
    expect(embers).toBeGreaterThan(0);
    expect(embers).toBeLessThan(ashenBurn.light.value.y);
});

it("burns the whole body out along a moving edge before its death ends, the planted boots too", () => {
    const { x: from, y: end, z: extra } = ashenBurn.end.value;
    //  Gone before the herd lets the body go at the death's end, and
    //  sped over a stretch of it, so the edge moves rather than flashing.
    expect(end).toBeLessThan(1);
    expect(end - from).toBeGreaterThan(0.15);
    //  Past the farthest a planted foot stands from a head hit, a body's
    //  height plus the edge's noise, beyond the death's own pace at its
    //  end: 1.25 of the height against 1.15 eaten at 0.95.
    expect(extra).toBeGreaterThan(0.25);
});
