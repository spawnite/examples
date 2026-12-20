import {
    addTrait,
    ControlledTrait,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    editList,
    findCharacter,
    isCharacterSpawnReady,
    isPlayer,
    list,
    Phase,
    readField,
    removeTrait,
    readEach,
    readEvents,
    spawnCharacter,
    WorldStandingChangedEvent,
    type AuthoritativeStep,
    type Entity,
    type EntityAuthority,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    CarrierTrait,
    findCargo,
    moveCargo,
    readCargo,
    setCarryCapacity,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import {
    addWorker,
    OrderEndedEvent,
    OrderEndReason,
    orders,
    readOrder,
    WorkerTrait,
} from "@spawnite/engine/orders";
import { findPressPart, isTreasuryOpenTo, SpoutTrait } from "../juice/stations";
import { basketCapacity, playerBasketCapacity } from "../juice/cargo";
import { readFruitKind } from "../juice/hoppers";
import { dropPicks } from "../juice/picking";
import { IslandWorkerTrait, OrderKind, trainedCapacity } from "./helpers";

//  Each player who may spend the island's treasury has an islander of
//  their own, the player's character: the owner and the members on a
//  private island, and everyone on a public one, where no player owns
//  it. It walks where the player taps the ground or the keys send it,
//  and a tap on work sends it first, as an order the workers take too.
//  A visitor plays by taps alone, which send the workers.

/** Where a good a player's islander holds came from: its name, its data
 *  as JSON, and the press whose spout gave it, or -1 for anywhere else. */
interface CarriedSource {
    cargo: string;
    dataJson: string;
    press: number;
}

/** No spout: a good from the crate, a tree or a station. */
const noSpout = -1;

/** The most goods a player's islander holds: a basket of fruit, or a
 *  trained carrier's trip of bottles. */
const mostCarried = Math.max(trainedCapacity, playerBasketCapacity);

/** Where each good a player's islander holds came from, oldest first, so
 *  a call-off puts each bottle back in the spout it was taken from,
 *  whichever spouts the islander walked through. The room's alone, as no
 *  save keeps it: a restart returns carried goods to the island crate. */
export const CarriedSourcesTrait = defineTrait("islandCarriedSources", {
    sources: list(
        (): CarriedSource => ({ cargo: "", dataJson: "", press: noSpout }),
        mostCarried,
    ),
});

/** Notes where each good a player's islander takes came from, and forgets
 *  the newest note of the same good for each that leaves it, as a sale, a
 *  load or a call-off moves it. A carrier gives its top first, and a
 *  station that passes a good takes the next one under it, so the notes
 *  of each kind and data stay in the order of the goods they name. */
export function noteCarriedSources({
    from,
    to,
    items,
    writer,
}: CargoTransferContext) {
    if (from?.has(CarriedSourcesTrait)) {
        const sources = editList(
            writer,
            from,
            CarriedSourcesTrait.fields.sources,
        );
        for (const { cargo, data } of items) {
            const dataJson = JSON.stringify(data ?? null);
            for (let at = sources.length - 1; at >= 0; at--) {
                const source = sources.items[at];
                if (source.cargo !== cargo || source.dataJson !== dataJson)
                    continue;
                sources.remove(at);
                break;
            }
        }
    }
    if (!to?.has(ControlledTrait)) return;
    if (!to.has(CarriedSourcesTrait)) addTrait(writer, to, CarriedSourcesTrait);
    const sources = editList(writer, to, CarriedSourcesTrait.fields.sources);
    const press = (from && readField(from, SpoutTrait, "press")) ?? noSpout;
    for (const { cargo, data } of items) {
        //  The oldest gives way where a basket outgrows the list.
        if (sources.length >= mostCarried) sources.remove(0);
        sources.push({
            cargo,
            dataJson: JSON.stringify(data ?? null),
            press,
        });
    }
}

function forgetCarriedSources(writer: EntityAuthority, character: Entity) {
    if (character.has(CarriedSourcesTrait))
        removeTrait(writer, character, CarriedSourcesTrait);
}

/** Puts down the bottles a player's islander carried when the player
 *  called its order off, so no order starts with a crate in hand. Each
 *  goes back to the spout it was taken from, where a tap on the boat, the
 *  pavilion, the stand or the press sends it on again. What no longer
 *  fits there, the bottles of a spout that is gone, and any other good
 *  but fruit go into the island crate, as the workers' leftovers do, for
 *  a tap there to bring back. Fruit stays in the basket, which the player
 *  fills over several trees and walks to the stand or a press. A shake
 *  still falling stays on its tree. */
function dropCalledOff(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, OrderEndedEvent)) {
        if (
            !entity?.isAlive() ||
            record.reason !== OrderEndReason.Cancelled ||
            !entity.has(ControlledTrait)
        )
            continue;
        dropPicks(step, entity);
        //  Newest first, as the islander gives its top first; a copy, since
        //  each move forgets its good's note.
        const sources = [
            ...(readField(entity, CarriedSourcesTrait, "sources") ?? []),
        ].reverse();
        for (const { cargo, press } of sources) {
            const kind = findCargo(step.world, cargo);
            if (!kind || readFruitKind(cargo)) continue;
            const move = { from: entity, count: 1, filter: { cargo: [kind] } };
            const spout =
                press === noSpout
                    ? undefined
                    : findPressPart(step.world, { part: "spout", press });
            //  A good no spout takes goes to the crate at once, so the next
            //  note meets the good under it.
            if (!spout || moveCargo(step, { ...move, to: spout }).refusal)
                moveCargo(step, { ...move, to: step.world });
        }
        dropAllButFruit(step, entity);
    }
}

/** Moves every good but fruit `carrier` holds into the island crate. */
function dropAllButFruit(step: AuthoritativeStep, carrier: Entity) {
    const kinds = new Set<string>();
    for (const { cargo } of readCargo(carrier))
        if (!readFruitKind(cargo)) kinds.add(cargo);
    for (const cargo of kinds) {
        const kind = findCargo(step.world, cargo);
        if (kind)
            moveCargo(step, {
                from: carrier,
                to: step.world,
                filter: { cargo: [kind] },
            });
    }
}

const playerIslanderQuery = /*#__PURE__*/ createQuery(
    ControlledTrait,
    CarrierTrait,
    WorkerTrait,
);

/** Gives each player's own islander its basket of
 *  `playerBasketCapacity`, the workers keeping the carrying plugin's. */
function equipPlayerBaskets(step: AuthoritativeStep) {
    readEach(step.world, playerIslanderQuery, ([, carrier], islander) => {
        if (islander.has(IslandWorkerTrait)) return;
        //  The basket holds a few trees of fruit; bottles stay a worker's
        //  crate, so carrying them paces as it did.
        const capacity =
            readOrder(islander)?.kind === OrderKind.Pick ||
            readCargo(islander).some(({ cargo }) => readFruitKind(cargo))
                ? playerBasketCapacity
                : basketCapacity;
        if (carrier.capacity !== capacity)
            setCarryCapacity(step, islander, capacity);
    });
}

/** Whether `player` may have an islander. */
function isIslanderAllowed(world: World, player: PlayerEntity) {
    return isTreasuryOpenTo(world, player) && isCharacterSpawnReady(world);
}

/** Gives a visitor the owner made a member while on the island an
 *  islander at once, as the room learns the new standing. A standing
 *  that changes after the join, so the player's save has restored. */
function giveNewMembersIslanders(step: AuthoritativeStep) {
    for (const { record } of readEvents(step, WorldStandingChangedEvent)) {
        const { player } = record;
        if (
            isPlayer(player) &&
            findCharacter(step.world, player) === null &&
            isIslanderAllowed(step.world, player)
        )
            spawnCharacter(step, player);
    }
}

export const playerIslanders = definePlugin(() => ({
    name: "player-islanders",
    onPlayerReady: ({ player, step }) => {
        if (isIslanderAllowed(step.world, player)) spawnCharacter(step, player);
    },
    onCharacterSpawn: ({ character, writer }) => addWorker(writer, character),
    //  A respawn and a disconnect return the basket to the island crate
    //  past the transfer hook, so its goods' notes go with it.
    onCharacterRespawn: ({ character, writer }) =>
        forgetCarriedSources(writer, character),
    onPlayerDisconnect: ({ step, player }) => {
        const character = findCharacter(step.world, player);
        if (character) forgetCarriedSources(step, character);
    },
    systems: [
        defineSystem({
            name: "giveNewMembersIslanders",
            phase: Phase.Rules,
            description:
                "Gives a visitor made a member while on the island an islander at once.",
            run: giveNewMembersIslanders,
        }),
        defineSystem({
            name: "equipPlayerBaskets",
            phase: Phase.Rules,
            description:
                "Gives each player's own islander a basket of a few trees' worth of fruit.",
            run: equipPlayerBaskets,
        }),
        defineSystem({
            name: "dropCalledOff",
            phase: Phase.Rules,
            after: [orders.systems.runOrders],
            description:
                "Puts what a player's islander carried back in its spout, or into the island crate, when the player calls its order off.",
            run: dropCalledOff,
        }),
    ],
}))();
