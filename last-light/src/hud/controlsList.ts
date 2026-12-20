import { engineActions, type KeySection } from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { inventory } from "@spawnite/engine/inventory";
import { sprinting } from "@spawnite/engine/sprinting";
import { groups } from "../group/groups.plugin";
import { homes } from "../home/home.plugin";
import { lanterns } from "../lantern/lanterns.plugin";
import { night } from "../night/night.plugin";
import { quickUse } from "../quickUse/quickUse.plugin";
import { arms } from "../weapons/arms.plugin";

//  The Settings panel's Controls list, in the words the game's style page
//  gives each key (`wiki/ui/style.md`, Keys), grouped as a player meets
//  them: moving, the hands, the lantern and the night, the hammer, the
//  windows and talk. What no row names, the menu and the overlays, follows
//  under Other.

/** The Controls list's sections, which `controls()` in `game.ts` takes. */
export const keySections: readonly KeySection[] = [
    {
        heading: "Moving",
        rows: [
            { displayName: "Move", handles: [characters.inputs.move] },
            { displayName: "Jump", handles: [characters.inputs.jump] },
            { displayName: "Sprint", handles: [sprinting.inputs.sprint] },
            { displayName: "Crouch", handles: [characters.inputs.crouch] },
            { displayName: "Auto-run", handles: [characters.actions.autoRun] },
            { displayName: "Look around", handles: [engineActions.freeLook] },
        ],
    },
    {
        heading: "Hands",
        rows: [
            //  The page reads the mouse's buttons itself
            //  (`weapons/Trigger.tsx`, `quickUse/QuickPresses.tsx`), so
            //  these rows give the buttons as they are.
            { displayName: "Fire", keys: ["MouseLeft"] },
            { displayName: "Aim", keys: ["MouseRight"] },
            {
                displayName: "Use the item in hand, held",
                keys: ["MouseLeft"],
            },
            {
                displayName: "Weapons",
                handles: [inventory.actions.slot1, inventory.actions.slot2],
            },
            {
                displayName: "Axe, pick and hammer",
                handles: [
                    inventory.actions.slot3,
                    inventory.actions.slot4,
                    inventory.actions.slot5,
                ],
            },
            {
                displayName: "Switch weapon",
                handles: [
                    inventory.actions.previousSlot,
                    inventory.actions.nextSlot,
                ],
            },
            {
                displayName: "Quick item, held for the wheel",
                handles: [quickUse.actions.item],
            },
            {
                displayName:
                    "Reload, held for the next round, or turn the hammer's piece",
                handles: [arms.actions.reload],
            },
            {
                displayName: "Interact, open your lantern, and get a friend up",
                handles: [engineActions.interact],
            },
        ],
    },
    {
        heading: "The lantern",
        rows: [
            {
                displayName: "Plant the lantern",
                handles: [lanterns.actions.plant],
            },
            {
                displayName: "Put the lantern away",
                handles: [lanterns.actions.cancel],
            },
            {
                displayName: "Ask to join the night",
                handles: [night.commands.enrol],
            },
            {
                displayName: "A held night's full result",
                handles: [night.actions.result],
            },
        ],
    },
    {
        heading: "The hammer",
        rows: [
            //  The page reads the right button itself (`home/WheelPresses.tsx`).
            { displayName: "Pieces, held for the wheel", keys: ["MouseRight"] },
            {
                displayName: "The wheel's tabs, while it is open",
                keys: ["Digit1", "Digit2", "Digit3"],
            },
            {
                displayName: "Take down, or back to the piece",
                handles: [homes.actions.takeDown],
            },
            {
                displayName: "Previous and next piece",
                handles: [homes.actions.previousPiece, homes.actions.nextPiece],
            },
            {
                displayName: "Step back, or put the hammer away",
                handles: [homes.actions.cancel],
            },
        ],
    },
    {
        heading: "Windows",
        rows: [
            {
                displayName: "Inventory",
                handles: [inventory.actions.toggleInventory],
            },
            { displayName: "Map", handles: [lanterns.actions.map] },
            {
                displayName: "Lantern levels",
                handles: [lanterns.actions.ladder],
            },
            { displayName: "Group", handles: [groups.actions.open] },
            {
                displayName: "Accept or invite",
                handles: [groups.actions.invite],
            },
            { displayName: "Decline", handles: [groups.actions.decline] },
        ],
    },
    {
        heading: "Talk",
        rows: [
            { displayName: "Talk", handles: [engineActions.pushToTalk] },
            {
                displayName: "Talk to the group",
                handles: [engineActions.pushToTalkGroup],
            },
            { displayName: "Chat", handles: [engineActions.textChat] },
        ],
    },
];
