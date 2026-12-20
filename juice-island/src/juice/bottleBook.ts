import {
    createQuery,
    defineCommand,
    definePlugin,
    defineSave,
    defineSystem,
    defineTrait,
    editList,
    findEntity,
    list,
    maxCommandBurst,
    maxCommandsPerSecond,
    oneOf,
    Phase,
    PlayerTrait,
    readCommands,
    readPlayerId,
    readTrait,
    readUnixSeconds,
    readWorldStanding,
    WorldStanding,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findCreditedPlayer } from "../workers/helpers";
import { createListTrimStep } from "../records/listSteps";
import type {
    CargoItem,
    CargoTransferContext,
} from "@spawnite/engine/carrying";
import { BoatTrait } from "../dock/boat";
import { CounterTrait, readJuicery } from "./stations";
import { blendRecipes, blends, fruits } from "./recipes";
import { findLearnUpgrade, isFeatureOpen } from "./upgrades";
import { IslandFeature } from "../land/levels";
import { isGolden } from "./golden";
import { IslandAction, writeIslandLog } from "../records/islandRecord";
import { isPavilionBuilt, PavilionTrait } from "./pavilion";
import { StandTrait } from "./stand";
import { nameFruit } from "../weather/weather";

//  The bottle book at the dock: a slot for each bottle the island can
//  make, which the first sale of that bottle fills with who sold it and
//  when, and the sets whose slots are all filled, each of which shows its
//  award on the shelf.

/** The shelf's steps, front to back, each a set with its award. */
export enum BookSet {
    Orchard = "orchard",
    Blends = "blends",
    Golden = "golden",
}

export interface BookSetRow {
    name: string;
    /** What the finished set shows, as the book panel names it. */
    award: string;
}

export const bookSets: Record<BookSet, BookSetRow> = {
    [BookSet.Orchard]: { name: "Orchard", award: "The shelf's sign" },
    [BookSet.Blends]: { name: "Blends", award: "A brass cup" },
    [BookSet.Golden]: { name: "Golden", award: "A gilded fruit bowl" },
};

export interface BookSlot {
    /** The bottle's cargo name, with `-golden` for a golden bottle. */
    key: string;
    name: string;
    set: BookSet;
    /** The bottle's model in its plain glass, which the shelf stands. */
    model: string;
    /** Its picture under the HUD's `assets/ui`: a fruit's labelled bottle,
     *  a blend's, or a fruit's golden bottle. */
    picture: string;
}

const fruitRows = Object.entries(fruits);

/** Every slot, in the shelf's order: each plain juice, each blend the
 *  shop sells, then each fruit's golden bottle, read from the tables so a
 *  new row adds its slot. */
export const bookSlots: readonly BookSlot[] = [
    ...fruitRows.map(([fruit, { juice }]) => ({
        key: juice.name,
        name: `${nameFruit(fruit)} Juice`,
        set: BookSet.Orchard,
        model: `juice-bottle-${fruit}`,
        picture: `${fruit}-labels`,
    })),
    //  A blend the trail's pages teach fills the Trail journal instead,
    //  so the shelf's brass cup never waits on the trail.
    ...blendRecipes.filter(findLearnUpgrade).map((recipe) => ({
        key: blends[recipe].juice.name,
        name: blends[recipe].name,
        set: BookSet.Blends,
        model: `juice-bottle-${recipe}`,
        picture: recipe,
    })),
    ...fruitRows.map(([fruit, { juice }]) => ({
        key: `${juice.name}-golden`,
        name: `Golden ${nameFruit(fruit)}`,
        set: BookSet.Golden,
        model: `juice-bottle-${fruit}-golden`,
        picture: `${fruit}-golden`,
    })),
];

/** A filled slot. A hired islander's fill is the crew's, with an empty
 *  player id and name, so every name on the shelf is a person's. */
export interface BookFill {
    slot: string;
    playerId: string;
    /** The seller's name as it was then, as a plaque keeps it. */
    name: string;
    atSeconds: number;
}

export interface BookAward {
    set: BookSet;
    atSeconds: number;
}

export const BottleBookTrait = defineTrait("islandBottleBook", {
    filled: list(
        (): BookFill => ({ slot: "", playerId: "", name: "", atSeconds: 0 }),
        bookSlots.length,
    ),
    /** The sets whose award the island has earned, kept so a slot a later
     *  fruit adds to a set never takes its award away. */
    awarded: list(
        (): BookAward => ({ set: BookSet.Orchard, atSeconds: 0 }),
        Object.keys(bookSets).length,
    ),
});

/** Version 2 cuts the stored fills and awards to their most, which
 *  version 1 kept as plain arrays. */
export const bottleBookSaves = defineSave({
    scopes: ["world"],
    each: BottleBookTrait,
    version: 2,
    migrations: {
        2: createListTrimStep({ filled: 9, awarded: 3 }),
    },
});

const bookQuery = createQuery(BottleBookTrait);

/** The shelf's entity, which holds the book, or undefined before the
 *  island mounts. */
export function findBottleBook(world: World) {
    return findEntity(world, bookQuery);
}

/** The book's fills and awarded sets, or undefined before the island
 *  mounts. */
export function readBottleBook(world: World) {
    const book = findBottleBook(world);
    return (book && readTrait(book, BottleBookTrait)) || undefined;
}

/** Each fruit's juice by its good's name, whose golden bottle has a slot
 *  of its own. */
const fruitJuices = new Set(fruitRows.map(([, { juice }]) => juice.name));

/** The slot a sold bottle fills: a golden plain bottle its fruit's golden
 *  slot, and any other bottle, a golden blend's too, its juice's own. */
export function findBottleBookSlot({ cargo, data }: DeepReadonly<CargoItem>) {
    const key =
        isGolden(data) && fruitJuices.has(cargo) ? `${cargo}-golden` : cargo;
    return bookSlots.find((slot) => slot.key === key);
}

/** Whether a transfer into `to` sells what it takes: at the counter, onto
 *  the boat, or at the finished pavilion's bar, not into a stage. */
export function isSale(to: Entity) {
    if (to.has(CounterTrait) || to.has(BoatTrait) || to.has(StandTrait))
        return true;
    const pavilion = readTrait(to, PavilionTrait);
    return pavilion !== undefined && isPavilionBuilt(pavilion);
}

/** Fills the slot of each kind of bottle in a sale at the counter, onto
 *  the boat or at the pavilion's bar that is not filled yet, logs each,
 *  and awards each set whose slots are now all filled. A second sale on
 *  the same tick reads this one's fills. */
export function fillBottleBook({
    writer,
    world,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    if (!to || !isSale(to)) return;
    if (!isFeatureOpen(readJuicery(world), IslandFeature.Island)) return;
    const book = findBottleBook(world);
    if (!book?.has(BottleBookTrait)) return;
    const seller = (carrier && findCreditedPlayer(world, carrier)) || null;
    const playerId = seller ? readPlayerId(seller) : "";
    const name = (seller && readTrait(seller, PlayerTrait)?.name) || "";
    const atSeconds = readUnixSeconds(world);
    const filled = editList(writer, book, BottleBookTrait.fields.filled);
    const before = filled.length;
    for (const item of items) {
        const slot = findBottleBookSlot(item);
        if (!slot || filled.items.some((fill) => fill.slot === slot.key))
            continue;
        filled.push({ slot: slot.key, playerId, name, atSeconds });
        writeIslandLog(writer, world, {
            player: seller,
            action: IslandAction.FirstSold,
            thing: slot.key,
        });
    }
    if (filled.length === before) return;
    const awarded = editList(writer, book, BottleBookTrait.fields.awarded);
    for (const set of Object.values(BookSet))
        if (
            !awarded.items.some((award) => award.set === set) &&
            bookSlots
                .filter((slot) => slot.set === set)
                .every((slot) =>
                    filled.items.some((fill) => fill.slot === slot.key),
                )
        )
            awarded.push({ set, atSeconds });
}

/** Why the room refuses to clear a seller's name in the book. */
export enum BookRefusal {
    /** The owner clears a name; a member or a visitor reads the book. */
    NotOwner = "not-owner",
    /** The slot is not filled, or the crew filled it. */
    NoName = "no-name",
}

/** Clears a slot's seller to the crew on the owner's word, such as a
 *  stranger's name. The slot stays filled on its date. */
function answerClears(step: AuthoritativeStep) {
    const { world } = step;
    for (const command of readCommands(
        step,
        bottleBook.commands.clearBookName,
    )) {
        if (readWorldStanding(command.player) !== WorldStanding.Owner) {
            command.refuse(BookRefusal.NotOwner);
            continue;
        }
        const book = findBottleBook(world);
        const { slot } = command.payload;
        const filled =
            book?.has(BottleBookTrait) &&
            editList(step, book, BottleBookTrait.fields.filled);
        const index = filled
            ? filled.items.findIndex((each) => each.slot === slot)
            : -1;
        if (!filled || !filled.items[index]?.name) {
            command.refuse(BookRefusal.NoName);
            continue;
        }
        filled.set(index, { ...filled.items[index], playerId: "", name: "" });
        writeIslandLog(step, world, {
            player: command.player,
            action: IslandAction.ClearedBookName,
            thing: slot,
        });
        command.accept();
    }
}

export const bottleBook = definePlugin(() => ({
    name: "bottle-book",
    commands: {
        clearBookName: defineCommand(
            { slot: oneOf(bookSlots.map((slot) => slot.key)) },
            {
                refusals: Object.values(BookRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "clear",
            phase: Phase.Rules,
            answers: ["clearBookName"],
            description:
                "Clears a seller's name in the bottle book to the crew on the owner's word.",
            run: answerClears,
        }),
    ],
}))();
