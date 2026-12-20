// @vitest-environment node
import { expect, it } from "vitest";
import { sendCommand } from "@spawnite/engine";
import { dealDamage, readTrait, requireAuthority } from "@spawnite/engine/core";
import { addItem, HotbarTrait, inventory } from "@spawnite/engine/inventory";
import { sendUse } from "../quickUse/use";
import { HealItem, readHealInUse } from "../../src/deep/heals";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openDeepNight } from "./nightScene";

//  A hotbar pick on the bandage's own step yields to the heal and is the
//  slot drawn again after the use.

/** Ada's keeper at 60 health with a bandage, the revolver put away, in a
 *  scene that steps the night's world. */
async function openHurtKeeper() {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds - 30,
        map: "forest-edge",
    });
    const { character } = scene.join("ada", 0, 0);
    scene.step(0.5);
    const authority = requireAuthority(scene.world);
    addItem(authority, character, { item: HealItem.Bandage, count: 1 });
    dealDamage(authority, character, { amount: 40 });
    const select = (hotbarSlot: number) =>
        sendCommand(
            scene.world,
            inventory.commands.select,
            { hotbarSlot },
            { entity: character },
        );
    void select(-1);
    scene.step(0.5);
    expect(readSelected(character)).toBeNull();
    return { scene, character, select };
}

/** The hotbar slot `character` has chosen, or null for none. */
const readSelected = (character: Parameters<typeof readTrait>[0]) =>
    readTrait(character, HotbarTrait)?.selectedHotbarSlot ?? null;

it.each([
    { picks: [0], drawn: 0, name: "a pick" },
    { picks: [0, -1], drawn: null, name: "a pick and a put-away" },
    { picks: [1, 0], drawn: 0, name: "two picks" },
])(
    "takes the hand as $name on the bandage's own step left it, and draws that at its end",
    async ({ picks, drawn }) => {
        const { scene, character, select } = await openHurtKeeper();
        if (drawn === null) {
            //  Drawn first, so the step's put-away has a hand to empty.
            void select(0);
            scene.step(0.5);
        }
        const sent = picks.map((slot) => select(slot));
        const bandage = sendUse(scene.world, character, HealItem.Bandage);
        scene.step(0.1);
        for (const one of sent) expect((await one).status).toBe("accepted");
        expect((await bandage).status).toBe("accepted");
        expect(readHealInUse(character)).toBe(HealItem.Bandage);
        expect(readSelected(character)).toBeNull();
        scene.step(3);
        expect(readHealInUse(character)).toBeNull();
        expect(readSelected(character)).toBe(drawn);
    },
    60_000,
);
