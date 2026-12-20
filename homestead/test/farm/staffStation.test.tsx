// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { expect, onTestFinished } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    findCharacter,
    InteractChoiceTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import {
    BenchWeaponTrait,
    isSwordCrafted,
    swordWoodCost,
} from "../../src/farm/benchWeapons";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { WeaponName } from "../../src/combat/weapons";
import {
    WeaponCardBody,
    weaponStations,
} from "../../src/farm/WorkbenchWeapons";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { Glade } from "../../src/scenes/Glade";
import { give, it, loadFarmWorld, standAt } from "./farmyard";

//  The staff is shown before the bench can make it: its station opens
//  its card with its skills' clip, as the sword's does, and its button
//  reads Coming soon, which nothing presses.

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

it(
    "opens the staff's card at its rack with its clip and a Coming soon button that crafts nothing",
    { timeout },
    async ({ scene }) => {
        const glade = await openNewGlade(scene);
        give(glade, { [FarmItem.Wood]: swordWoodCost });
        const [x, y, z] = gladePlaces.staffStand;
        const [pressX, , pressZ] = weaponStations[WeaponName.Staff].press;
        //  On the ground, so the character stands at once rather than falls.
        await standAt(glade, [x + pressX, y, z + pressZ]);

        //  The staff's station is the press the room chose at its rack.
        const chosen = glade.player.get(InteractChoiceTrait)?.interactable;
        expect(chosen?.get(BenchWeaponTrait)?.weapon).toBe(WeaponName.Staff);

        const view = render(
            <WorldProvider world={glade.farm.world}>
                <WeaponCardBody weapon={WeaponName.Staff} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        expect(
            view.container.querySelector("video")?.getAttribute("aria-label"),
        ).toBe("Fire bolt");
        const later = screen.getByRole("button", { name: "Coming soon" });
        expect(later).toHaveProperty("disabled", true);

        fireEvent.click(later);
        stepSeconds(glade.farm, 0.2);
        expect(isSwordCrafted(glade.farm.world)).toBe(false);
        expect(countItem(glade.character, FarmItem.Wood)).toBe(swordWoodCost);
    },
);
