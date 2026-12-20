// @vitest-environment node
import { holdInput, stepSeconds } from "@spawnite/engine";
import { CharacterTrait, MapObjectTrait } from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { expect } from "vitest";
import { holdSeason } from "../seasonHold";
import glade from "../../src/maps/glade.json";
import { openGladeAtDummy } from "./dummyYard";
import { it, readPosition, standAt } from "./farmyard";

//  The glade's bench stands a seat's height, 0.52 m, and its crates 0.6,
//  both under the character's step, so the kit's pieces refuse a step-up
//  and a walk along them slides along their faces rather than climbing
//  onto the bench, over the sword on it.

const [crateX = 0, crateZ = 0] = glade.props["workbench-crates"].position;
const [benchX = 0, benchZ = 0] = glade.props.workbench.position;

it("keeps a walk west along the bench's crates on the ground", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    await standAt(yard, [crateX + 2, 1.5, benchZ]);
    const ground = readPosition(yard.character).y;

    holdInput(yard.farm, characters.inputs.move, { x: -1, y: 0 });
    const climbed: string[] = [];
    for (let second = 0; second < 4; second += 0.1) {
        stepSeconds(yard.farm, 0.1);
        const under = yard.character
            .get(CharacterTrait)
            ?.standingOn?.get(MapObjectTrait)?.kind;
        const { x, y } = readPosition(yard.character);
        if (under === "crate" || under === "bench" || y > ground + 0.2)
            climbed.push(
                `${under ?? "ground"} at x ${x.toFixed(2)}, y ${y.toFixed(2)}`,
            );
    }

    expect(climbed).toEqual([]);
    //  It walked the length of the line, past the crates and the bench.
    expect(readPosition(yard.character).x).toBeLessThan(benchX);
}, 180_000);

//  Out of the Christmas season the crates' south side is open ground. In
//  it a heap of presents stands solid 1.6 m south of them, so that walk
//  starts on the free ground between the heap and the crates.
for (const [name, x, z, from, isChristmas] of [
    ["bench", benchX, benchZ, 2, false],
    ["crates out of the season", crateX, crateZ, 2, false],
    ["crates in the season", crateX, crateZ, 0.85, true],
] as const)
    it(`stops a walk north at the face of the ${name}`, async ({ scene }) => {
        holdSeason(isChristmas);
        const yard = await openGladeAtDummy(scene);
        await standAt(yard, [x, 1.5, z + from]);
        const ground = readPosition(yard.character).y;

        holdInput(yard.farm, characters.inputs.move, { x: 0, y: 1 });
        stepSeconds(yard.farm, 2);

        const stopped = readPosition(yard.character);
        expect(stopped.y).toBeLessThan(ground + 0.2);
        //  At the face: up to the prop, and not into it.
        expect(stopped.z - z).toBeGreaterThan(0.25);
        expect(stopped.z - z).toBeLessThan(1);
    }, 180_000);
