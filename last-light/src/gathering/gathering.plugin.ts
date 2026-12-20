import {
    addTrait,
    anchorIfPresent,
    defineCommand,
    definePlugin,
    defineSystem,
    integer,
    oneOf,
    onTraitAdd,
    onTraitRemove,
    Phase,
    Refusal,
    type AuthoritativeStep,
    type PredictedStep,
} from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { inventory } from "@spawnite/engine/inventory";
import { refuseWhileHealing, HealRefusal } from "../deep/heals";
import { readStandingCommands } from "../deep/downed";
import { followStrokeLegs } from "../woodsman/strokeLegs";
import { advanceToolCarries } from "../woodsman/toolCarry";
import { advanceChunks, chunkSave } from "./chunks";
import { bankEmbers, BankRefusal } from "./banking";
import { bagUnitsSave, scaleOldBags } from "./bagUnits";
import { purseSave } from "./purse";
import { dropRetiredStacks } from "./retired";
import { moveStoredEmbers } from "./storedEmbers";
import {
    advanceGathers,
    GatherRefusal,
    GatherTrait,
    setStrokeTarget,
    guessSwing,
    StrokeTargetTrait,
    swingAt,
    swingFree,
} from "./gather";
import { readSiteId } from "./bands";
import { settleRockSolids } from "./rockSolids";
import {
    findOrSpawnNode,
    releaseSpentPrompt,
    destroyUnstruckNode,
    renewNodesAtDawn,
    spawnNodesNear,
} from "./nodeEntities";
import {
    GatherNodeTrait,
    gatheringDaySave,
    GatheringDayTrait,
    indexArrivedNode,
    isDawn,
    nodeStateSave,
    NodeStatesTrait,
    watchFelledTreeLedger,
    unindexNode,
} from "./nodes";
import { NodeKind } from "./resources";
import {
    openPressedStashChests,
    reapStashes,
    spawnStash,
    stashSave,
} from "./stash";

//  Last Light's gathering: wood, ore and the rarer materials from the
//  woods' nodes and the Deep's, into the character's bag, which the
//  player's record keeps; the dawn that renews a spent node; each player's
//  stash, opened at home or at the Pine; and the purse each player banks
//  carried embers into by hand. The start kit is the inventory's, laid on the
//  hotbar in `../hotbar.ts`.

const swingRefusals = [
    ...Object.values(GatherRefusal),
    Refusal.Downed,
    HealRefusal.Using,
];

const bankRefusals = [
    BankRefusal.NotHere,
    BankRefusal.Marked,
    BankRefusal.NoEmbers,
    Refusal.Downed,
] as const;

/** The highest bag slot a bank names: past any bag's last. */
const mostBagSlot = 255;

/** Banks the embers each bank command names, in the order the room took
 *  them, so a second in the same tick finds what the first left. */
function takeBankCommands(step: AuthoritativeStep) {
    for (const command of readStandingCommands(step, gathering.commands.bank)) {
        const banked = bankEmbers(
            step,
            command.player,
            command.payload.slot < 0 ? undefined : command.payload.slot,
        );
        if ("refusal" in banked) command.refuse(banked.refusal);
        else command.accept();
    }
}

/** Decimetres a site's place may lie from the map's middle along an axis:
 *  a 100 km square, far past any map's edge. */
const siteDecimetres = integer(-500_000, 500_000);

/** Swings once for each swing command, a click on a node through the
 *  crosshair or a press of a swing node's prompt, which names the node by
 *  its site,
 *  so a node that does not stand as an entity yet is made for it on the
 *  room. A predicted system: the swinger's own page plays the stroke on
 *  the press's tick from what it holds, and the room swings on the same
 *  tick and decides, as the predicted mechanics page's strike keeps its
 *  damage on the room. */
function takeSwingCommands(step: PredictedStep) {
    for (const command of readStandingCommands(
        step,
        gathering.commands.swing,
    )) {
        if (refuseWhileHealing(command, command.entity)) continue;
        const { kind, x, z } = command.payload;
        const siteId = readSiteId(kind, x / 10, z / 10);
        let refusal: GatherRefusal | null;
        if (step.authoritative) {
            const found = findOrSpawnNode(step, siteId, command.entity);
            if (typeof found === "string") refusal = found;
            else {
                const { node, wasSpawned } = found;
                refusal = swingAt(step, command.entity, node);
                releaseSpentPrompt(step, node);
                //  A node spawned for a stroke that is not landing on it,
                //  refused or swung with the other tool, goes again.
                if (
                    wasSpawned &&
                    command.entity.get(GatherTrait)?.node !== node
                )
                    destroyUnstruckNode(step, node);
            }
        } else refusal = guessSwing(step, command.entity, siteId);
        if (refusal) command.refuse(refusal);
        else {
            setStrokeTarget(step, command.entity, {
                stroke: { kind, siteId },
                pressId: command.requestId,
            });
            command.accept();
        }
    }
}

/** Swings at nothing for each free swing command, as
 *  `takeSwingCommands` swings at a node. */
function takeFreeSwingCommands(step: PredictedStep) {
    for (const command of readStandingCommands(
        step,
        gathering.commands.swingFree,
    )) {
        if (refuseWhileHealing(command, command.entity)) continue;
        const refusal = swingFree(step, command.entity);
        if (refusal) command.refuse(refusal);
        else {
            setStrokeTarget(step, command.entity, {
                stroke: null,
                pressId: command.requestId,
            });
            command.accept();
        }
    }
}

/** The gathering: a swing for each press or click on a node, its hit at
 *  the clip's strike, the chunks a felled tree or broken rock lays, the
 *  renewal at dawn, the axe a new character starts with, and the stash. */
export const gathering = definePlugin(() => ({
    name: "gathering",
    description:
        "Wood, ore and the rarer materials gathered from the forest's trees and outcrops and the Deep's nodes, each renewed at a dawn, each player's stash, opened at home or at the Pine, and the purse each player banks carried embers into by hand.",
    requires: [behaviours, inventory],
    saves: {
        stash: stashSave,
        purse: purseSave,
        bagUnits: bagUnitsSave,
        day: gatheringDaySave,
        chunks: chunkSave,
        nodes: nodeStateSave,
    },
    setup: (world, writer) => {
        addTrait(writer, world, GatheringDayTrait);
        addTrait(writer, world, NodeStatesTrait);
        const stopFelledTrees = watchFelledTreeLedger(world, writer);
        const stopArrive = onTraitAdd(writer, GatherNodeTrait, (node) =>
            indexArrivedNode(world, node),
        );
        const stopDepart = onTraitRemove(world, GatherNodeTrait, (node) =>
            unindexNode(world, node),
        );
        return () => {
            stopFelledTrees();
            stopArrive();
            stopDepart();
        };
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, StrokeTargetTrait);
    },
    onPlayerJoin: ({ step, player }) => {
        spawnStash(step, player);
    },
    commands: {
        /** Banks the embers the player carries into the purse, in a light
         *  that banks: the stack in `slot` of the bag, a drag onto the
         *  bank, or every carried ember with a slot of -1, a press. */
        bank: defineCommand(
            { slot: integer(-1, mostBagSlot) },
            { refusals: bankRefusals, perSecond: 4, burst: 4 },
        ),
        /** Swings once at a node the player clicks through the crosshair
         *  or presses the prompt of, through the player's character: the
         *  node's site, its kind and its place in decimetres, as
         *  `readSiteId` keys it. Predicted, so the player's page plays the
         *  stroke on the press. */
        swing: defineCommand(
            { kind: oneOf(NodeKind), x: siteDecimetres, z: siteDecimetres },
            {
                predicted: true,
                entity: true,
                refusals: swingRefusals,
                perSecond: 10,
                burst: 10,
            },
        ),
        /** Swings the tool in the character's hand at nothing, a click
         *  with no node in reach, as Rust's swing at the air. Predicted,
         *  so the player's page plays the stroke on the press. */
        swingFree: defineCommand(
            {},
            {
                predicted: true,
                entity: true,
                refusals: swingRefusals,
                perSecond: 10,
                burst: 10,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "dropRetired",
            phase: Phase.Input,
            description:
                "Scales once a bag a record kept before the materials took their units, takes each retired item out of every bag and storage a record brought back before anything reads it, turns its resin into embers, and moves the embers a stash or a home kept to the purse of the player they are.",
            run: (step) => {
                scaleOldBags(step);
                dropRetiredStacks(step);
                moveStoredEmbers(step);
            },
        }),
        defineSystem({
            name: "bank",
            phase: Phase.Rules,
            description:
                "Banks the embers each bank command names into its player's purse, in a light that banks and with no mark.",
            answers: ["bank"],
            run: takeBankCommands,
        }),
        defineSystem({
            name: "nodes",
            phase: Phase.Rules,
            description:
                "Spawns a node entity for each site near a player, destroys each once every player is past, and holds the Interact of each whole node within a character's reach.",
            run: spawnNodesNear,
        }),
        defineSystem({
            name: "renew",
            phase: Phase.Rules,
            description:
                "Counts each dawn of the night's clock and makes whole every node spent until it.",
            run: (step: AuthoritativeStep) =>
                renewNodesAtDawn(step, isDawn(step.world)),
        }),
        defineSystem({
            name: "clicks",
            phase: Phase.Rules,
            predicted: true,
            description:
                "Swings the tool in hand once for each click, at the node in reach where the node is whole and the tool is its own, else at nothing, on the player's page as on the room.",
            answers: ["swing", "swingFree"],
            run: (step) => {
                takeSwingCommands(step);
                takeFreeSwingCommands(step);
            },
        }),
        defineSystem({
            name: "tools",
            phase: Phase.Rules,
            description:
                "Puts away the tool in a keeper's hand that the hotbar no longer names, then plays the named tool's equip once his hand is free of a gun's stow.",
            run: advanceToolCarries,
        }),
        defineSystem({
            name: "swings",
            phase: Phase.Rules,
            description:
                "Lands each swing's hit at its clip's strike while the player stands in reach with the tool, and ends each swing.",
            run: advanceGathers,
        }),
        defineSystem({
            name: "rockSolids",
            phase: Phase.Rules,
            description:
                "Stands each ore and sulfur rock's solid in the stage its health shows, a trigger once spent, and holds a renewed rock's solid as a trigger while a character stands inside it.",
            run: settleRockSolids,
        }),
        defineSystem({
            name: "legs",
            phase: Phase.Rules,
            predicted: true,
            description:
                "Plays each keeper's stroke on his whole body too while he stands, from his upper body's second, and lets his legs go to his gait as he moves, crouches or leaves the ground.",
            //  ponytail: a second play of the stroke's clip, until a played
            //  clip takes a weight per body part.
            run: followStrokeLegs,
        }),
        defineSystem({
            name: "chunks",
            phase: Phase.Rules,
            description:
                "Lays a felled tree's or broken rock's chunks as its fall lands, and takes away each chunk that lay its time out.",
            run: advanceChunks,
        }),
        defineSystem({
            name: "stash",
            phase: Phase.Rules,
            //  After the presses, so this step's E opens it.
            after: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Opens a player's own stash in the inventory window at the chest the player pressed E on.",
            run: openPressedStashChests,
        }),
        defineSystem({
            name: "reapStashes",
            phase: Phase.Rules,
            description:
                "Takes away the stash of each player who left, once the player's record has kept it.",
            run: reapStashes,
        }),
    ],
}));
