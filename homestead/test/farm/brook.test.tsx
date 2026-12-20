// @vitest-environment node
import {
    holdInput,
    requireAuthority,
    stepSeconds,
    walkTo,
    type Position,
} from "@spawnite/engine";
import {
    CharacterTrait,
    MapObjectTrait,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { Vector3 } from "three";
import { expect } from "vitest";
import village from "../../src/maps/village.json";
import { it, openVillage, readPosition, standAt } from "./farmyard";

//  The village's brook is crossed only at its three bridges: its banks
//  stand a wall, since the kit's water is never solid, and the navmesh
//  routes the same way, for the player and for every villager.

/** The block village.json lays under the ground point (x, z). */
function readBlock(x: number, z: number) {
    const rows = village.cells;
    const row = rows[Math.floor(z + rows.length / 2)];
    const character = row?.[Math.floor(x + (row?.length ?? 0) / 2)];
    const legend: Record<string, string> = village.legend;
    return character === undefined ? undefined : legend[character];
}

/** The map's bridges, each by its name. */
const bridges = Object.entries(village.props).flatMap(([name, prop]) =>
    prop.kind === "bridge" && "end" in prop ? [{ name, prop }] : [],
);

/** Whether `character` stands on the deck of the bridge `name`: the
 *  entity under it is a bridge, and its feet stand over that bridge's
 *  footprint. */
const isOnDeck = (name: string, character: Entity) => {
    const bridge = bridges.find((candidate) => candidate.name === name);
    const under = character.get(CharacterTrait)?.standingOn;
    if (!bridge || under?.get(MapObjectTrait)?.kind !== "bridge") return false;
    const { prop } = bridge;
    const [x0 = 0, z0 = 0] = prop.position;
    const [x1 = 0, z1 = 0] = prop.end;
    const half =
        "fields" in prop && prop.fields && "width" in prop.fields
            ? prop.fields.width / 2
            : 1;
    const length = Math.hypot(x1 - x0, z1 - z0);
    const { x, z } = readPosition(character);
    const along = ((x - x0) * (x1 - x0) + (z - z0) * (z1 - z0)) / length;
    const across =
        Math.abs((x - x0) * (z1 - z0) - (z - z0) * (x1 - x0)) / length;
    return along >= 0 && along <= length && across <= half;
};

/** Whether `character` stands on one of the map's bridges' decks. */
const isOnBridge = (character: Entity) =>
    bridges.some(({ name }) => isOnDeck(name, character));

/** West of the brook on the woods' lane, two cells from its bank. */
const westOfBrook: Position = [-17.5, 1.5, 3];

it("stops the player at the brook's bank", async ({ scene }) => {
    const yard = await openVillage(scene);
    await standAt(yard, westOfBrook);

    holdInput(yard.farm, characters.inputs.move, { x: 1, y: 0 });
    stepSeconds(yard.farm, 3);

    //  The bank's wall stands from x -16, a cell short of the water.
    const at = readPosition(yard.character);
    expect(at.x).toBeGreaterThan(westOfBrook[0] + 0.5);
    expect(at.x).toBeLessThan(-16);
}, 180_000);

it("walks from the fields' bank to the square over a bridge", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await standAt(yard, westOfBrook);
    const square = new Vector3(4, 1, 5.5);

    const walk = walkTo(
        requireAuthority(yard.farm.world),
        square,
        yard.character,
    );
    expect(walk.refusal ?? null).toBeNull();
    const overWater: [number, number][] = [];
    for (let second = 0; second < 60; second += 0.25) {
        stepSeconds(yard.farm, 0.25);
        const { x, z } = readPosition(yard.character);
        if (readBlock(x, z) === "riverbed" && !isOnBridge(yard.character))
            overWater.push([x, z]);
        if (Math.hypot(x - square.x, z - square.z) < 1) break;
    }

    const at = readPosition(yard.character);
    expect(Math.hypot(at.x - square.x, at.z - square.z)).toBeLessThan(1);
    expect(overWater).toEqual([]);
}, 180_000);

//  A bridge whose landing a bank narrows below about 2 m drops off the
//  navmesh, which erodes the walker's radius from each wall, and the
//  villagers then walk round by another bridge.
it("walks over each bridge on the navmesh, both ways", async ({ scene }) => {
    const yard = await openVillage(scene);
    expect(bridges.map(({ name }) => name).sort()).toEqual([
        "cart-bridge",
        "lower-bridge",
        "middle-bridge",
    ]);
    const crossings: string[] = [];
    for (const { name, prop } of bridges) {
        const [x0 = 0, z0 = 0] = prop.position;
        const [x1 = 0, z1 = 0] = prop.end;
        const length = Math.hypot(x1 - x0, z1 - z0);
        //  A metre and a half off each end, on the bank.
        const off = (x: number, z: number, sign: number) =>
            new Vector3(
                x + (sign * 1.5 * (x1 - x0)) / length,
                1,
                z + (sign * 1.5 * (z1 - z0)) / length,
            );
        const ends = [off(x0, z0, -1), off(x1, z1, 1)];
        for (const [from, to] of [ends, [...ends].reverse()]) {
            await standAt(yard, [from.x, 1.5, from.z]);
            walkTo(requireAuthority(yard.farm.world), to, yard.character);
            let isOnIt = false;
            let isWet = false;
            for (let second = 0; second < length + 4; second += 0.1) {
                stepSeconds(yard.farm, 0.1);
                const { x, z } = readPosition(yard.character);
                if (isOnDeck(name, yard.character)) isOnIt = true;
                else if (readBlock(x, z) === "riverbed") isWet = true;
            }
            const at = readPosition(yard.character);
            const isThere = Math.hypot(at.x - to.x, at.z - to.z) < 1;
            if (isThere && isOnIt && !isWet) crossings.push(name);
        }
    }
    expect(crossings).toEqual(bridges.flatMap(({ name }) => [name, name]));
}, 180_000);
