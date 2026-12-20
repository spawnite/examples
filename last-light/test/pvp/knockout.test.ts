// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    CommandStatus,
    dealDamage,
    DownedTrait,
    readPlayerId,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { Material } from "../../src/gathering/resources";
import { WeaponId } from "../../src/weapons/arms";
import { readCargoBags } from "../../src/pvp/cargo";
import { CargoBagTrait } from "../../src/pvp/traits";
import { KnockedOutByTrait } from "../../src/pvp/knockout";
import { openDeep, type DeepScene } from "../deep/scene";

//  The knockout's PvP side on the knockout's meadow: a player a player
//  downs lies knocked out, never killed, with the downer recorded and the
//  cargo dropped, and keeps the guns. The wedge is a stand-in, every x
//  from `wedgeStartX`, as the rule's own cases have it.
const { wedgeStartX } = vi.hoisted(() => ({ wedgeStartX: 20 }));
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= wedgeStartX,
    isPastHomeLine: () => true,
}));

/** `from`'s revolver hits on `to` until it is down, at most ten. */
function shootDown(deepScene: DeepScene, from: Entity, to: Entity) {
    for (let shot = 0; shot < 10 && !to.has(DownedTrait); shot++) {
        dealDamage(requireAuthority(deepScene.world), to, {
            amount: 20,
            source: from,
            weapon: WeaponId.Revolver,
        });
        deepScene.step(0.4);
    }
}

describe("the knockout's PvP side", () => {
    it("knocks out a player a player downs, records the downer and drops the cargo, never the gun", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 30, 0);
        const bo = deepScene.join("bo", 36, 0);
        const writer = requireAuthority(deepScene.world);
        //  Bo carries the start kit's revolver.
        addItem(writer, bo.character, { item: Material.Sulfur, count: 12 });
        shootDown(deepScene, ada.character, bo.character);
        expect(bo.character.has(DownedTrait)).toBe(true);
        //  Knocked out: the same character lies there, alive.
        expect(bo.character.isAlive()).toBe(true);
        expect(bo.character.get(KnockedOutByTrait)).toEqual({
            player: readPlayerId(ada.player),
            name: "ada",
        });
        const bags = readCargoBags(deepScene.world);
        expect(bags).toHaveLength(1);
        expect(bags[0]?.get(CargoBagTrait)?.stacks).toEqual([
            { item: Material.Sulfur, count: 12 },
        ]);
        expect(countItem(bo.character, WeaponId.Revolver)).toBe(1);
    });

    it("forgets the downer once a touch gets the player up", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 30, 0);
        const bo = deepScene.join("bo", 36, 0);
        const cy = deepScene.join("cy", 37, 0);
        shootDown(deepScene, ada.character, bo.character);
        expect(bo.character.has(KnockedOutByTrait)).toBe(true);
        expect(deepScene.ask(cy.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        deepScene.step(0.1);
        expect(bo.character.has(KnockedOutByTrait)).toBe(false);
    });

    it("records no downer for a knockout no player dealt", async () => {
        const deepScene = await openDeep();
        const bo = deepScene.join("bo", 36, 0);
        dealDamage(requireAuthority(deepScene.world), bo.character, {
            amount: 100,
        });
        deepScene.step(0.1);
        expect(bo.character.has(DownedTrait)).toBe(true);
        expect(bo.character.has(KnockedOutByTrait)).toBe(false);
    });
});
