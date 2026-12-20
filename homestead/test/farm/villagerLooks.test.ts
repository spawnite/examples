// @vitest-environment node
import { expect, it } from "vitest";
import {
    CharacterPreset,
    defineCharacterSheet,
} from "../../src/kits/diorama-village/characters";
import type { Schedule } from "../../src/kits/diorama-village/schedule";
import { handName } from "../../src/farm/farmJob";
import { handSeed } from "../../src/farm/NeighbourFigure";
import {
    bramDay,
    jobDays,
    marigoldDay,
    tobinDay,
    wrenDay,
} from "../../src/farm/days";
import { giverLooks } from "../../src/farm/givers";
import { greeters } from "../../src/farm/greeters";
import { shopKeepers, smith } from "../../src/farm/HarbourCraftStreet";
import { hillHouseRules } from "../../src/farm/hill";
import { houseRules, type HouseRules } from "../../src/farm/houses";
import { FarmMap } from "../../src/farm/maps";
import { HarbourGiver, RequestGiver } from "../../src/farm/requests";

/** A named villager, its look and the maps it stands on. */
interface CastMember {
    name: string;
    kind: CharacterPreset | `${CharacterPreset}`;
    seed: number;
    /** The scenes it stands on, by their `FarmMap` names. */
    maps: string[];
}

/** The maps `schedule`'s stops name beside `home`. */
const readMaps = (home: FarmMap, schedule?: Schedule): string[] => [
    ...new Set([
        home,
        ...(schedule?.stops.flatMap(({ place }) =>
            place.scene ? [place.scene] : [],
        ) ?? []),
    ]),
];

/** Each named villager's day that is no job's, by their name. */
const ownDays: Partial<Record<string, Schedule>> = {
    [RequestGiver.Marigold]: marigoldDay,
    [RequestGiver.Bram]: bramDay,
    [RequestGiver.Wren]: wrenDay,
    Tobin: tobinDay,
};
const harbourGivers: readonly string[] = Object.values(HarbourGiver);

/** The villagers who move into `houses` on `home`. */
const readHouses = (
    home: FarmMap,
    houses: Record<string, HouseRules>,
): CastMember[] =>
    Object.values(houses).map((rules) => ({
        name: rules.villager,
        kind: rules.villagerKind ?? CharacterPreset.Villager,
        seed: rules.villagerSeed,
        maps: readMaps(
            home,
            ownDays[rules.villager] ??
                (rules.job ? jobDays[rules.job] : undefined),
        ),
    }));

/** Every named villager of Homestead, read from the tables that draw
 *  them. */
const cast: CastMember[] = [
    ...Object.entries(giverLooks).map(([name, look]) => ({
        name,
        ...look,
        maps: [
            ...readMaps(
                harbourGivers.includes(name) ? FarmMap.Harbour : FarmMap.Farm,
                ownDays[name],
            ),
            //  Merrow stands at the village's gate while he offers the
            //  order.
            ...(name === HarbourGiver.Merrow ? [FarmMap.Village] : []),
        ],
    })),
    {
        name: handName,
        kind: CharacterPreset.Villager,
        seed: handSeed,
        maps: [FarmMap.Farm],
    },
    ...readHouses(FarmMap.Village, houseRules),
    ...readHouses(FarmMap.Harbour, hillHouseRules),
    ...[...Object.values(shopKeepers), smith].map((keeper) => ({
        ...keeper,
        maps: [FarmMap.Harbour],
    })),
    ...Object.entries(greeters).map(([map, greeter]) => ({
        ...greeter,
        maps: [map as FarmMap],
    })),
];

//  Stardew Valley draws each villager a sheet of their own; here a
//  drawing is shared, so its top's colour tells two apart on one map.
it("dresses no two villagers on one map in the same drawing and colour", () => {
    for (const map of Object.values(FarmMap)) {
        const worn = new Map<string, string>();
        for (const { name, kind, seed, maps } of cast) {
            if (!maps.includes(map)) continue;
            const sheet = defineCharacterSheet({ preset: kind, seed });
            const look = `${sheet.name} in ${sheet.parts.topColor}`;
            //  One villager may stand in two tables, as Merrow the
            //  harbour's giver and its greeter.
            expect(
                worn.get(look) ?? name,
                `${name} wears ${look} on the ${map} map`,
            ).toBe(name);
            worn.set(look, name);
        }
    }
});

it("reads every villager the farm names", () => {
    expect(cast.map(({ name }) => name)).toEqual(
        expect.arrayContaining([
            "Marigold",
            "Perrin",
            "Hollis",
            "Rowan",
            "Alder",
            handName,
            "Ivy",
            "Elsie",
            "Tobin",
            "Merrow",
            "Dunstan",
            "Posy",
            "Corin",
            "Isla",
        ]),
    );
    //  A day over two maps counts on each, as the cart's driver's does.
    expect(cast.find(({ name }) => name === "Tobin")?.maps).toEqual(
        expect.arrayContaining([FarmMap.Village, FarmMap.Farm]),
    );
    expect(cast.find(({ name }) => name === HarbourGiver.Merrow)?.maps).toEqual(
        expect.arrayContaining([FarmMap.Harbour, FarmMap.Village]),
    );
});

//  The player wears the adventurer, so a villager in it reads as the
//  player's double, and its sheet has no Santa hat for the season.
it("dresses no villager in the player's own adventurer", () => {
    const doubles = cast
        .filter(({ kind }) => kind === CharacterPreset.Adventurer)
        .map(({ name }) => name);
    expect(doubles).toEqual([]);
});
