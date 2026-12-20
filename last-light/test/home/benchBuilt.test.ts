import { describe, expect, it } from "vitest";
import {
    benchHomeWidestBlocks,
    listBenchHomePieces,
} from "../../src/home/benchBuilt";
import {
    pieceShapes,
    PieceKind,
    readPlacedSpan,
    type PlacedPiece,
} from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import {
    readSupport,
    readSupports,
    Support,
    type GroundProbe,
} from "../../src/home/structure";

const flat: GroundProbe = (_x, y) => y <= 0.6 && y >= -1.5;

describe("a bench home's pieces", () => {
    it.each([40, 100, 200, 400])("lists %i pieces, each once", (count) => {
        const pieces = listBenchHomePieces(count);
        expect(pieces).toHaveLength(count);
        const keys = pieces.map(
            ({ piece, cell, quarterTurns }) =>
                `${piece}:${cell.join(",")}:${quarterTurns}`,
        );
        expect(new Set(keys).size).toBe(count);
    });

    it("rings each storey's floor with walls a block wide, and walls inside past four blocks", () => {
        //  A 400-piece home: 7 blocks a side, 49 floors, 28 walls on its
        //  edge and 21 on three lines inside, 98 pieces a storey.
        const pieces = listBenchHomePieces(400);
        const ground = pieces.filter(({ cell }) => cell[1] === 0);
        const walls = ground.filter(({ piece }) => piece === HomePiece.Wall);
        expect(
            ground.filter(({ piece }) => piece === HomePiece.Floor),
        ).toHaveLength(49);
        expect(walls).toHaveLength(49);
        const lines = new Set(
            walls.map((wall) => {
                const span = readPlacedSpan(wall);
                return `${span.isAlongX ? "x" : "z"}${span.line}`;
            }),
        );
        expect(lines).toEqual(
            new Set(["x-7", "x7", "z-7", "z-3", "z1", "z5", "z7"]),
        );
    });

    it.each([
        [75, benchHomeWidestBlocks],
        [100, benchHomeWidestBlocks],
        [220, benchHomeWidestBlocks],
        [400, benchHomeWidestBlocks],
        [440, benchHomeWidestBlocks],
        [600, Infinity],
    ])(
        "stands every piece of %i, at most %s blocks across, as the home's structure holds it",
        (count, widest) => {
            const pieces = listBenchHomePieces(count, widest);
            expect(
                readSupports(pieces, flat).filter(
                    (support) => support === Support.None,
                ),
            ).toHaveLength(0);
            //  Each piece stands as it is placed, on those placed before
            //  it, so the churn builds in order, and each standing piece
            //  keeps its support as the churn takes them down in reverse.
            const placed: { placed: PlacedPiece; support: Support }[] = [];
            for (const piece of pieces) {
                const support = readSupport(piece, placed, flat);
                expect(support).not.toBe(Support.None);
                placed.push({ placed: piece, support });
            }
            //  No two walls share a stretch of one edge: each is a block
            //  wide, so walls a cell apart would fill one slot twice.
            const spans = pieces
                .filter(
                    ({ piece }) => pieceShapes[piece].kind === PieceKind.Wall,
                )
                .map(readPlacedSpan);
            for (const [index, span] of spans.entries())
                for (const other of spans.slice(index + 1))
                    expect(
                        span.level === other.level &&
                            span.isAlongX === other.isAlongX &&
                            span.line === other.line &&
                            span.from < other.to &&
                            other.from < span.to,
                    ).toBe(false);
        },
    );
});
