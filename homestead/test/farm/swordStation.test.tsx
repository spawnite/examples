// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { act } from "react";
import { expect, onTestFinished } from "vitest";
import { WorldProvider, type Position } from "@spawnite/engine";
import {
    findCharacter,
    InteractChoiceTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { holdKey, releaseKey } from "@spawnite/engine/testing/page";
import {
    BenchWeaponTrait,
    isSwordCrafted,
    SwordCraftedTrait,
    swordWoodCost,
} from "../../src/farm/benchWeapons";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { WeaponName } from "../../src/combat/weapons";
import { WeaponCardBody } from "../../src/farm/WorkbenchWeapons";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { Glade } from "../../src/scenes/Glade";
import { give, it, loadFarmWorld, press, standAt } from "./farmyard";

//  The sword's card opens wherever a player stops at the bench, and the
//  farm's own press key, Space, makes the sword there through the card.

//  The glade mounted in jsdom takes some seconds on a cold worker.
const timeout = 120_000;

/** A new farm's glade with its player's character, as a new player wakes
 *  on it. */
async function openNewGlade(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character =
        findCharacter(world, player) ??
        expect.unreachable("no character on the glade");
    return { farm, character, player };
}

/** A spot `[east, south]` metres from the sword's middle, on the ground. */
const besideSword = ([east, south]: readonly [number, number]): Position => {
    const [x, y, z] = gladePlaces.benchSword;
    return [x + east, y, z + south];
};

//  The bench runs 2 m east and west, its front 0.22 m south of the sword
//  and its seat too high to step onto, so a character stops a little south
//  of its front or a little west of its west end. Crates close its east
//  end.
const stops = {
    "the front's middle, from the south": [0, 0.6],
    "the front's west end": [-0.9, 0.6],
    "the front's east end, from the east": [0.9, 0.6],
    "the west end, from the west": [-1.35, 0],
} as const;

it.for(Object.entries(stops))(
    "opens the sword's card where a player stops at %s",
    { timeout },
    async ([, spot], { scene }) => {
        const glade = await openNewGlade(scene);
        await standAt(glade, besideSword(spot));
        const chosen = glade.player.get(InteractChoiceTrait)?.interactable;
        expect(chosen?.get(BenchWeaponTrait)?.weapon).toBe(WeaponName.Sword);
    },
);

it(
    "keeps the card shut for a player walking by two metres south of the bench",
    { timeout },
    async ({ scene }) => {
        const glade = await openNewGlade(scene);
        await standAt(glade, besideSword([0, 2.4]));
        const chosen = glade.player.get(InteractChoiceTrait)?.interactable;
        expect(chosen?.has(BenchWeaponTrait) ?? false).toBe(false);
    },
);

it(
    "makes one sword at one press of Space from the front's east end, the key its button shows",
    { timeout },
    async ({ scene }) => {
        const glade = await openNewGlade(scene);
        give(glade, { [FarmItem.Wood]: swordWoodCost });
        await standAt(
            glade,
            besideSword(stops["the front's east end, from the east"]),
        );
        //  A first tap before the card opens puts the game's key table on,
        //  as the game's page has it, and nothing answers it here.
        holdKey(glade.farm, "Space");
        releaseKey(glade.farm, "Space");
        const view = render(
            <WorldProvider world={glade.farm.world}>
                <WeaponCardBody weapon={WeaponName.Sword} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const craft = screen.getByRole("button", {
            name: "Craft wooden sword",
        });
        expect(craft.getAttribute("aria-keyshortcuts")).toBe("Space");
        expect(isSwordCrafted(glade.farm.world)).toBe(false);

        //  Space goes through the table to every page action bound to it,
        //  as a key on the game's page does.
        await act(async () => holdKey(glade.farm, "Space"));
        releaseKey(glade.farm, "Space");
        stepSeconds(glade.farm, 0.5);

        expect(glade.farm.world.get(SwordCraftedTrait)?.crafts).toBe(1);
        expect(countItem(glade.character, FarmItem.Wood)).toBe(0);
    },
);

it(
    "spends no wood at a press of the sword itself, which a click on it sends",
    { timeout },
    async ({ scene }) => {
        const glade = await openNewGlade(scene);
        give(glade, { [FarmItem.Wood]: swordWoodCost });
        await standAt(
            glade,
            besideSword(stops["the front's middle, from the south"]),
        );
        const sword =
            glade.player.get(InteractChoiceTrait)?.interactable ??
            expect.unreachable("no press chosen at the bench");
        press(glade, sword);
        stepSeconds(glade.farm, 0.5);

        expect(isSwordCrafted(glade.farm.world)).toBe(false);
        expect(countItem(glade.character, FarmItem.Wood)).toBe(swordWoodCost);
    },
);
