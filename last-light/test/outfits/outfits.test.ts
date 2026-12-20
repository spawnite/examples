// @vitest-environment node
import {
    AvatarTrait,
    ControlledTrait,
    equipProduct,
    ProductOwnership,
    readCharacterAppearance,
    readEquippedProduct,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { outfits } from "../../src/outfits/outfits.plugin";
import { keeperOutfitSlot, products } from "../../src/products";

//  A keeper wears the outfit its player equipped, which each page reads
//  from the player's slot (`KeeperView.test.tsx`): the room writes
//  nothing on the keeper for it.

it("writes no body colours on a keeper for its outfit, so its streamed look stays the file's", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins: [characters(), outfits()],
        products,
    });
    const { world, step } = made;
    const ada = addPlayer(world, {
        name: "Ada",
        owned: { trapper: ProductOwnership.Bought },
    });
    const keeper = spawn(requireAuthority(world), {
        traits: [
            ControlledTrait({ controller: ada }),
            AvatarTrait({ name: "lantern-keeper" }),
        ],
    });
    expect(
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, ada, "trapper"),
        ),
    ).toBeNull();
    step(3);
    expect(readEquippedProduct(world, ada, keeperOutfitSlot)).toBe("trapper");
    expect(readCharacterAppearance(keeper)).toEqual({
        avatar: "lantern-keeper",
    });
});
