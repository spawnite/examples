import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { buildNodeShaders, nodeBackends } from "@spawnite/testing/node-build";
import { DataTexture } from "three";
import { uniform } from "three/tsl";
import { describe, expect, it } from "vitest";
import { ashenGlow, ashenPaintedFire } from "../../src/creatures/ashenGlow";
import { createAshenCoreMaterial } from "../../src/creatures/ashenMaterials";
import { ashenFile, creatureFiles } from "../../src/creatures/kinds";
import { ShadeKind } from "../../src/night/shades";

//  The common's chest crack, drawn from its own map: the body's painted
//  network redrawn bolder over the chest by scripts/creatures/crack.py,
//  which the shader stands on the chest by each fragment's rest position.

//  Paths from this file, since the DOM's URL is not node's.
const here = dirname(fileURLToPath(import.meta.url));
/** An 8-bit RGBA PNG's alpha values: its IDAT stream inflated, each row
 *  unfiltered as the PNG format's five filters say. The game keeps no PNG
 *  decoder among its dependencies. */
function readAlpha(png: Buffer) {
    const columns = png.readUInt32BE(16);
    const rows = png.readUInt32BE(20);
    //  8 bits a channel, RGBA, and no interlacing, the one layout read here.
    expect([png[24], png[25], png[28]]).toEqual([8, 6, 0]);
    const parts: Buffer[] = [];
    for (let at = 8; at < png.length;) {
        const length = png.readUInt32BE(at);
        if (png.toString("ascii", at + 4, at + 8) === "IDAT")
            parts.push(png.subarray(at + 8, at + 8 + length));
        at += length + 12;
    }
    const data = inflateSync(Buffer.concat(parts));
    const stride = columns * 4;
    const pixels = new Uint8Array(rows * stride);
    for (let row = 0; row < rows; row++) {
        const filter = data[row * (stride + 1)];
        for (let x = 0; x < stride; x++) {
            const raw = data[row * (stride + 1) + 1 + x];
            const left = x >= 4 ? pixels[row * stride + x - 4] : 0;
            const up = row > 0 ? pixels[(row - 1) * stride + x] : 0;
            const corner =
                row > 0 && x >= 4 ? pixels[(row - 1) * stride + x - 4] : 0;
            const guess = left + up - corner;
            const nearest =
                Math.abs(guess - left) <= Math.abs(guess - up) &&
                Math.abs(guess - left) <= Math.abs(guess - corner)
                    ? left
                    : Math.abs(guess - up) <= Math.abs(guess - corner)
                      ? up
                      : corner;
            const predicted = [0, left, up, (left + up) >> 1, nearest][filter];
            pixels[row * stride + x] = (raw + predicted) & 255;
        }
    }
    return pixels.filter((_, index) => index % 4 === 3);
}

describe("the common's chest crack", () => {
    it("keeps its alpha off zero, so a premultiplied decode keeps the line", async () => {
        //  A browser that decodes the image premultiplied loses a texel's
        //  other channels as its alpha nears 0, and the alpha is the
        //  distance from the heart, so the hottest texels would go dark.
        const alpha = readAlpha(
            await readFile(resolve(here, `../../public/${ashenFile.crack}`)),
        );
        const least = Math.min(...alpha);
        expect(least).toBe(Math.round(ashenGlow.chestCrack.tipAlpha * 255));
        expect(Math.max(...alpha)).toBe(255);
    });

    it("is the common's alone: no kind on another body reads its map", () => {
        for (const [kind, file] of Object.entries(creatureFiles)) {
            if (kind === ShadeKind.Shade) continue;
            expect(file.crack, kind).toBeUndefined();
        }
    });

    it("burns out from the heart at rest, to its tips at the notice, and whole and brighter at range with less wash", () => {
        const { reach, far } = ashenPaintedFire;
        //  At rest the heart's part of the network, at the notice all of it.
        expect(reach.value.x).toBeLessThan(1);
        expect(reach.value.y).toBeGreaterThanOrEqual(1);
        //  A fresh read took the torso's round wash at 25 m for a lamp a
        //  player carries: the seam carries the range instead.
        expect(far.value.x).toBeGreaterThan(1);
        expect(far.value.y).toBeLessThan(1);
    });

    it("sets the hand-back to the segment crack between the card's reach and 25 m", () => {
        //  Fresh reads scored the map's averaged glow at 25 m under the
        //  base's segment crack: a round glow reads as a carried lamp.
        const { washBack } = ashenPaintedFire;
        expect(washBack.value.x).toBeGreaterThan(ashenGlow.card.reach);
        expect(washBack.value.y).toBeLessThan(25);
    });

    it.each(nodeBackends)(
        "builds on %s, sampling the crack's map once more than the body without it",
        (_, webgl) => {
            const bones = new DataTexture();
            const map = new DataTexture();
            const crack = { map: new DataTexture(), ready: uniform(0) };
            const samples = (withCrack: boolean) => {
                const material = createAshenCoreMaterial(
                    bones,
                    map,
                    ashenFile,
                    withCrack ? crack : null,
                );
                const built = buildNodeShaders(material, { webgl });
                material.dispose();
                return (
                    built.fragment.match(
                        /\b(texture|textureSample\w*|textureLoad|texelFetch)\(/g,
                    )?.length ?? 0
                );
            };
            expect(samples(true) - samples(false)).toBe(1);
            bones.dispose();
            map.dispose();
            crack.map.dispose();
        },
    );
});
