// @vitest-environment node
import { expect, it } from "vitest";
import { farmDoors, harbourDoors, villageDoors } from "../../src/farm/days";
import harbour from "../../src/maps/harbour.json";
import homestead from "../../src/maps/homestead.json";
import village from "../../src/maps/village.json";

//  The kit refuses, as a map mounts, a house whose doorName no
//  defineDoors declares and a door two houses name; this reads Homestead's
//  own maps against its own doors, so a misspelt key fails here first.

const declared = new Set(
    [farmDoors, villageDoors, harbourDoors].flatMap((doors) =>
        Object.keys(doors),
    ),
);

const readDoorNames = (map: { props: Record<string, unknown> }) =>
    Object.values(map.props).flatMap((entry) => {
        const name = (entry as { fields?: { doorName?: string } }).fields
            ?.doorName;
        return name ? [name] : [];
    });

it.each([
    ["the farm", homestead],
    ["the village", village],
    ["the harbour", harbour],
])("names only declared doors on %s's houses, each once", (_, map) => {
    const names = readDoorNames(map);
    for (const name of names) expect(declared).toContain(name);
    expect(new Set(names).size).toBe(names.length);
});
