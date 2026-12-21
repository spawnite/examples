// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    CommandStatus,
    dealDamage,
    DownedTrait,
    findCommandResult,
    InteractChoiceTrait,
    InteractTrait,
    requireAuthority,
    spawn,
    TransformTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { addItem } from "@spawnite/engine/inventory";
import { Quaternion, Vector3 } from "three";
import { HealItem } from "../../src/deep/heals";
import { reviveReach } from "../../src/deep/knockout";
import { openDeep, type DeepScene } from "./scene";

//  The revive on the Interact key: a knocked-out player's prompt, chosen
//  ahead of a nearer one, and who presses it.

/** `player` presses the Interact key on `target`, as their page sends it. */
function press(
    scene: DeepScene,
    { player, character }: { player: PlayerEntity; character: Entity },
    target: Entity,
) {
    const id = writeCommand(requireAuthority(scene.world), player, {
        command: behaviours.commands.interact,
        payload: { target, clicked: false },
        entity: character,
    });
    scene.step(0.1);
    return findCommandResult(scene.world, player, id);
}

/** Ada down beside Bo, with another prompt nearer Bo. */
async function openDowned() {
    const scene = await openDeep();
    const ada = scene.join("ada", 0, 0);
    const bo = scene.join("bo", 1.2, 0);
    const authority = requireAuthority(scene.world);
    const other = spawn(authority, {
        traits: [
            TransformTrait({
                position: new Vector3(1.3, 0.5, 0),
                rotation: new Quaternion(),
                scale: new Vector3(1, 1, 1),
            }),
            InteractTrait({ prompt: "Open", radius: 2 }),
        ],
    });
    scene.step(0.1);
    return { scene, ada, bo, other };
}

const readChoice = (player: PlayerEntity) =>
    player.get(InteractChoiceTrait)?.interactable;

describe("the revive on the Interact key", () => {
    it("is chosen ahead of a nearer prompt, and the press gets the player up", async () => {
        const { scene, ada, bo, other } = await openDowned();
        expect(readChoice(bo.player)).toBe(other);
        scene.knockOut(ada.character);
        scene.step(0.1);
        expect(readChoice(bo.player)).toBe(ada.character);
        expect(press(scene, bo, ada.character)?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(ada.character.has(DownedTrait)).toBe(false);
        scene.step(0.1);
        expect(ada.character.has(InteractTrait)).toBe(false);
        expect(readChoice(bo.player)).toBe(other);
    }, 30_000);

    it("gives way to the next prompt past the revive's reach", async () => {
        const { scene, ada, bo, other } = await openDowned();
        scene.knockOut(ada.character);
        scene.moveTo(bo.character, 3.2, 0);
        expect(readChoice(bo.player)).toBe(other);
    }, 30_000);

    it("leaves the player down for a press from past the revive's reach, as the phone's is refused there", async () => {
        const { scene, ada, bo } = await openDowned();
        scene.knockOut(ada.character);
        scene.moveTo(bo.character, reviveReach + 0.1, 0);
        expect(readChoice(bo.player)).not.toBe(ada.character);
        press(scene, bo, ada.character);
        expect(ada.character.has(DownedTrait)).toBe(true);
        scene.moveTo(bo.character, reviveReach - 0.1, 0);
        expect(readChoice(bo.player)).toBe(ada.character);
        press(scene, bo, ada.character);
        expect(ada.character.has(DownedTrait)).toBe(false);
    }, 30_000);

    it("leaves the player down while the presser uses a heal", async () => {
        const { scene, ada, bo } = await openDowned();
        const authority = requireAuthority(scene.world);
        addItem(authority, bo.character, { item: HealItem.Bandage, count: 1 });
        dealDamage(authority, bo.character, { amount: 40 });
        scene.knockOut(ada.character);
        scene.step(0.1);
        scene.ask(bo.player, "bandage");
        press(scene, bo, ada.character);
        expect(ada.character.has(DownedTrait)).toBe(true);
    }, 30_000);
});
