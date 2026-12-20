// @vitest-environment node
import { expect, test } from "vitest";
import { sulfurRockBrokenModel } from "../../src/content/sulfur-rock";
import { readChunkLook, seatChunkPieces } from "../../src/gathering/ChunkView";
import { Material } from "../../src/gathering/kinds";

test("a sulfur chunk is pieces of its rock's broken block, an ore chunk small rocks, a wood chunk a log", () => {
    const pieceModels = (material: string) =>
        readChunkLook(material).pieces.map((piece) => piece.model);
    expect(pieceModels(Material.Ore)).toEqual(["rocks-small"]);
    expect(new Set(pieceModels(Material.Sulfur))).toEqual(
        new Set([sulfurRockBrokenModel]),
    );
    for (const wood of [Material.Wood, Material.Blackwood, Material.Heartwood])
        expect(pieceModels(wood)).toEqual(["log-fallen"]);
});

test("a sulfur chunk's pieces are smaller than a mined rock's last piece", () => {
    const { pieces } = readChunkLook(Material.Sulfur);
    expect(pieces.length).toBeGreaterThan(1);
    //  The last piece stands at 0.62 of the block across.
    for (const piece of pieces) expect(piece.scale).toBeLessThan(0.62 / 2);
});

test("each piece stands on the ground under its own place, on raised flat ground and up or down a slope", () => {
    const { pieces } = readChunkLook(Material.Sulfur);
    //  The chunk's place, 5.2 m up, and the pieces at (0, 0), (0.24, 0.1)
    //  and (-0.14, 0.2) across it.
    const at = { x: 10, y: 5.2, z: -4 };
    const flat = () => 5;
    expect(seatChunkPieces(pieces, at, 0, flat)).toEqual([
        expect.closeTo(-0.2, 6),
        expect.closeTo(-0.2, 6),
        expect.closeTo(-0.2, 6),
    ]);
    //  The valley rocks' steepest slope, 0.37 m a metre, rising along z,
    //  and the same falling along x, with a quarter turn that carries a
    //  piece's z across to x.
    const risingZ = ({ z }: { x: number; z: number }) =>
        5.2 + (z - at.z) * 0.37;
    expect(seatChunkPieces(pieces, at, 0, risingZ)).toEqual([
        expect.closeTo(0, 6),
        expect.closeTo(0.037, 6),
        expect.closeTo(0.074, 6),
    ]);
    const fallingX = ({ x }: { x: number; z: number }) =>
        5.2 - (x - at.x) * 0.37;
    expect(seatChunkPieces(pieces, at, Math.PI / 2, fallingX)).toEqual([
        expect.closeTo(0, 6),
        expect.closeTo(-0.037, 6),
        expect.closeTo(-0.074, 6),
    ]);
});
