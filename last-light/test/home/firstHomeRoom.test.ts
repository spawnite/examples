// @vitest-environment node
import { expect, it } from "vitest";
import { blockCells, type HomeCell } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { findLightHolding, isOverPostBlock } from "../../src/home/rules";
import { readLightRadius, type LanternLight } from "../../src/lantern/lantern";

//  The room a first home has. At level 1 a home of 4 by 4 floors and a
//  porch row stands round the lantern, its post in a gap of the floor, in
//  several layouts wherever the floors' 4 m grid falls under the post, so
//  a player never hunts for the one spot that fits.

/** Metres a floor block is across. */
const blockMetres = 4;

/** A light of `radius` at `x`, `z`: all the build rule reads of one. */
function lightAt(x: number, z: number, radius: number): LanternLight {
    return { position: { x, y: 0, z }, radius } as LanternLight;
}

/** How many homes of `across` by `deep` floors, in either turn, stand in a
 *  light of `radius` round a lantern at `x`, `z`: every floor whole in the
 *  light but those the post's clear space refuses, and at least one of
 *  those, so the post stands inside the home. */
function countLayouts(
    x: number,
    z: number,
    radius: number,
    across: number,
    deep: number,
): number {
    const light = lightAt(x, z, radius);
    const post = { x, y: 0, z };
    const blockX = Math.floor(x / blockMetres);
    const blockZ = Math.floor(z / blockMetres);
    const turns =
        across === deep
            ? [[across, deep]]
            : [
                  [across, deep],
                  [deep, across],
              ];
    let layouts = 0;
    for (const [wide, long] of turns)
        for (let fromX = blockX - wide; fromX <= blockX + 1; fromX++)
            for (let fromZ = blockZ - long; fromZ <= blockZ + 1; fromZ++) {
                let isWhole = true;
                let gaps = 0;
                for (let bx = fromX; bx < fromX + wide && isWhole; bx++)
                    for (let bz = fromZ; bz < fromZ + long && isWhole; bz++) {
                        const cell: HomeCell = [
                            bx * blockCells,
                            0,
                            bz * blockCells,
                        ];
                        const placed = {
                            piece: HomePiece.Floor,
                            cell,
                            quarterTurns: 0,
                        };
                        if (isOverPostBlock(placed, post)) gaps++;
                        else
                            isWhole =
                                findLightHolding([light], placed) !== null;
                    }
                if (isWhole && gaps > 0) layouts++;
            }
    return layouts;
}

/** Every place a lantern can stand on one 4 m block, a quarter metre
 *  apart. */
const spots = Array.from({ length: 16 * 16 }, (_, index) => ({
    x: 152 + (index % 16) / 4,
    z: 148 + Math.floor(index / 16) / 4,
}));

/** The fewest layouts of `across` by `deep` floors any spot leaves. */
const readFewest = (radius: number, across: number, deep: number) =>
    Math.min(
        ...spots.map(({ x, z }) => countLayouts(x, z, radius, across, deep)),
    );

it("stands a home of 4 by 4 floors and a porch row round a level-1 lantern in several layouts, wherever the grid falls", () => {
    const radius = readLightRadius(1);
    expect(readFewest(radius, 4, 4)).toBeGreaterThanOrEqual(4);
    expect(readFewest(radius, 4, 5)).toBeGreaterThanOrEqual(4);
});

it("leaves some spots no 4 by 4 home at all at a 12 m light", () => {
    expect(readFewest(12, 4, 4)).toBe(0);
});
