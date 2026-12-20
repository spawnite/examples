import {
    addOrSetTrait,
    addTrait,
    createQuery,
    createSeededRandom,
    defineCommand,
    definePlugin,
    defineSave,
    defineSystem,
    defineTrait,
    findPlayerBehind,
    hash32,
    integer,
    oneOf,
    Phase,
    Reach,
    readCommands,
    readEach,
    readEquippedProduct,
    readPlayerId,
    readTrait,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type ProductKeyInSlot,
    type World,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { bodySlot } from "../products";
import { readEntityCourt, runInCourt } from "../arena/courts";
import { MatchPhase, readMatch } from "../rules/matchState";
import { isLiveryChoiceOn } from "./liveryChoice";

/** Free paint, independent of the paid skin and the match's team colour. */
export enum PaintKey {
    Cream = "cream",
    ChalkWhite = "chalk-white",
    Teal = "teal",
    Charcoal = "charcoal",
    Lime = "lime",
    Flamingo = "flamingo",
    Lilac = "lilac",
    Maroon = "maroon",
}

export const paintKeys = [
    PaintKey.Cream,
    PaintKey.ChalkWhite,
    PaintKey.Teal,
    PaintKey.Charcoal,
    PaintKey.Lime,
    PaintKey.Flamingo,
    PaintKey.Lilac,
    PaintKey.Maroon,
] as const;
/** The cream the car draws today. */
export const defaultPaint = PaintKey.Cream;

/** The swatches a player can pick, including the car's current white trim.
 *  The keys are what a save holds; the values stay tunable. */
export const paintColors: Readonly<Record<PaintKey, string>> = {
    [PaintKey.Cream]: "#ecd0a5",
    [PaintKey.ChalkWhite]: "#f2f2f2",
    [PaintKey.Teal]: "#63d9cf",
    [PaintKey.Charcoal]: "#55585f",
    [PaintKey.Lime]: "#9fd93a",
    [PaintKey.Flamingo]: "#f986c4",
    [PaintKey.Lilac]: "#dcc6fc",
    [PaintKey.Maroon]: "#5c1236",
};

/** The number on the car's doors, a whole number from 0 to 99. */
export const carNumberRange = { min: 0, max: 99 } as const;
/** The number the car wears today, and any save from before the field. */
export const defaultCarNumber = 27;

/** The car's free livery: the body's markings under the team colour. */
export enum LiveryKey {
    DiagonalSlash = "diagonal-slash",
    CleanBody = "clean-body",
    TwinStripe = "twin-stripe",
}

export const liveryKeys = [
    LiveryKey.DiagonalSlash,
    LiveryKey.CleanBody,
    LiveryKey.TwinStripe,
] as const;
/** The livery the car wears today. */
export const defaultLivery = LiveryKey.DiagonalSlash;

/** A player's free look, visible to every page that draws the player.
 *  The livery is kept as the save holds it, so an id this build does not
 *  know survives to the build that does. */
export const CarLookTrait = defineTrait(
    "courtCarLook",
    {
        paint: String(defaultPaint),
        number: defaultCarNumber,
        livery: String(defaultLivery),
    },
    { reach: Reach.Everyone },
);

/** A player's look, as the trait and the save hold it: ids a later or an
 *  earlier build may not know, kept as written. */
export interface CarLook {
    paint: string;
    number: number;
    livery: string;
}

/** A look as this build draws it. */
export interface DrawnLook {
    paint: PaintKey;
    number: number;
    livery: LiveryKey;
}

/** The paint `id` draws: itself where this build knows it, and the
 *  default otherwise. */
export function readPaint(id: string): PaintKey {
    return paintKeys.find((paint) => paint === id) ?? defaultPaint;
}

/** The number `saved` draws: itself from 0 to 99, and the default
 *  otherwise. */
export function readNumber(saved: number): number {
    return Number.isInteger(saved) &&
        saved >= carNumberRange.min &&
        saved <= carNumberRange.max
        ? saved
        : defaultCarNumber;
}

/** How `look` draws, field by field. Every page and the room read a look
 *  through it, so an id the save keeps but this build lacks draws the
 *  default everywhere alike. */
export function readLook(look: CarLook): DrawnLook {
    return {
        paint: readPaint(look.paint),
        number: readNumber(look.number),
        livery: readLivery(look.livery),
    };
}

/** The car of today, which a player with no look reads as. */
const todaysLook: CarLook = {
    paint: defaultPaint,
    number: defaultCarNumber,
    livery: defaultLivery,
};

/** What a first look not yet stored reads as: a paint no draw gives, so
 *  the record changes once the look is stored, whatever the draw. */
const pendingLook: CarLook = {
    paint: "",
    number: defaultCarNumber,
    livery: defaultLivery,
};

/** Marks a first look the room has not stored yet: the player has no
 *  saved look, and the join drew one. */
const FirstLookTrait = defineTrait(
    "courtFirstLook",
    {},
    { reach: Reach.Authority },
);
const firstLooks = createQuery(FirstLookTrait);

/** The livery `id` draws: itself where this build knows it, and the
 *  default otherwise. */
export function readLivery(id: string): LiveryKey {
    return liveryKeys.find((livery) => livery === id) ?? defaultLivery;
}

/** The look a player is given once, the first time the player has no
 *  saved look: a free paint and a number drawn from the player's account,
 *  so the pick differs across players and holds for one until the save
 *  keeps it. The engine's world stream takes an authority, which a join
 *  does not hand its hooks. */
export function pickFirstLook(account: string): DrawnLook {
    const draw = createSeededRandom(hash32(account));
    const pickIndex = (length: number) => Math.floor(draw() * length);
    const paint = paintKeys[pickIndex(paintKeys.length)] ?? defaultPaint;
    const number =
        carNumberRange.min +
        pickIndex(carNumberRange.max - carNumberRange.min + 1);
    const livery = isLiveryChoiceOn
        ? (liveryKeys[pickIndex(liveryKeys.length)] ?? defaultLivery)
        : defaultLivery;
    return { paint, number, livery };
}

/** The look's save. Version 2 adds the number and the livery, and a save
 *  from before them keeps today's car: 27 and the slash. No value in it
 *  fails a load: an id or a number this build does not draw is kept as
 *  written and draws the default, so a retired paint or a rolled-back
 *  build never keeps a player out over a trim colour. */
export const lookSave = defineSave({
    scopes: ["player"],
    version: 2,
    schema: z.object({
        //  256: the longest id a command's `oneOf` carries, so every id a
        //  later build's command takes survives this build's save.
        paint: z.string().check(z.maxLength(256)),
        //  Two bytes: any number a later build might allow, and no more.
        number: z.int().check(z.gte(0), z.lte(0xffff)),
        livery: z._default(
            z.string().check(z.maxLength(256)),
            String(defaultLivery),
        ),
    }),
    migrations: {
        //  Version 1's car drew cream whatever its paint, and its default
        //  was the white, so both its sand and its white keep today's car.
        2: (saved: { paint: string }) => ({
            paint:
                saved.paint === "sand" || saved.paint === "chalk-white"
                    ? PaintKey.Cream
                    : saved.paint,
            number: defaultCarNumber,
            livery: defaultLivery,
        }),
    },
    //  ponytail: the engine stores nothing for a new player until a record
    //  changes, and offers no write at the first seat, so a drawn first look
    //  reads as pending until the step after the join. Lifted by an engine
    //  route that stores a join's draw.
    read: ({ player }) => {
        if (player.has(FirstLookTrait)) return pendingLook;
        const look = player.get(CarLookTrait);
        return look
            ? { paint: look.paint, number: look.number, livery: look.livery }
            : todaysLook;
    },
    restore: ({ writer, player }, saved) => {
        //  The pending paint, should one ever be stored, is no look: the
        //  join's draw stays and is stored.
        if (saved.paint === pendingLook.paint) return;
        warnUndrawn(saved);
        removeTrait(writer, player, FirstLookTrait);
        addOrSetTrait(writer, player, CarLookTrait, saved);
    },
});

/** Says, once for each field, where a restored look holds a value this
 *  build draws as the default. */
function warnUndrawn(saved: CarLook) {
    const drawn = readLook(saved);
    if (drawn.paint !== saved.paint)
        console.warn(
            `A saved look holds the paint "${saved.paint}", which this build lacks, so it draws ${drawn.paint}.`,
        );
    if (drawn.number !== saved.number)
        console.warn(
            `A saved look holds the number ${saved.number}, outside 0 to 99, so it draws ${drawn.number}.`,
        );
    if (drawn.livery !== saved.livery)
        console.warn(
            `A saved look holds the livery "${saved.livery}", which this build lacks, so it draws ${drawn.livery}.`,
        );
}

/** The free stock body or the effective paid skin key. No second paid trait. */
export type CarBodyKey = "stock" | ProductKeyInSlot<typeof bodySlot>;

/** Reads the skin the player behind this car currently owns and wears.
 *  A car without a player or with an empty or revoked slot wears stock. */
export function readCarBodyKey(world: World, car: Entity): CarBodyKey {
    const player = findPlayerBehind(world, car);
    return player ? readPlayerBody(world, player) : "stock";
}

/** The equipped body follows the player even without a car on the court. */
export function readPlayerBody(world: World, player: Entity): CarBodyKey {
    return readEquippedProduct(world, player, bodySlot) ?? "stock";
}

/** Reads the free paint of the player behind this car. */
export function readCarPaint(world: World, car: Entity): PaintKey {
    const player = findPlayerBehind(world, car);
    const saved = player && readTrait(player, CarLookTrait)?.paint;
    return saved ? readPaint(saved) : defaultPaint;
}

/** Reads the door number of the player behind this car. */
export function readCarNumber(world: World, car: Entity): number {
    const player = findPlayerBehind(world, car);
    const saved = player && readTrait(player, CarLookTrait)?.number;
    return typeof saved === "number" ? readNumber(saved) : defaultCarNumber;
}

/** Reads the free livery the player behind this car chose. It is not
 *  what the car draws under a paid skin: an equipped skin draws its own
 *  marks, so a draw reads `readCarBodyKey` first and takes this only on
 *  the stock body. The choice stays for when the skin comes off. */
export function readFreeLivery(world: World, car: Entity): LiveryKey {
    const player = findPlayerBehind(world, car);
    const saved = player && readTrait(player, CarLookTrait)?.livery;
    return saved ? readLivery(saved) : defaultLivery;
}

/** Whether a match is in play on `player`'s court, when a car's look
 *  holds still: a look that changed mid-rally would pull the other
 *  players' eyes. The lobby and a match's result take changes. */
function isLookHeld(step: AuthoritativeStep, player: Entity): boolean {
    const phase = runInCourt(
        step.world,
        readEntityCourt(player),
        () => readMatch(step.world)?.phase ?? MatchPhase.Off,
    );
    return (
        phase === MatchPhase.Countdown ||
        phase === MatchPhase.Playing ||
        phase === MatchPhase.Point
    );
}

function setPaint(step: AuthoritativeStep) {
    for (const command of readCommands(step, carLook.commands.setPaint)) {
        if (isLookHeld(step, command.player)) {
            command.refuse("match-in-play");
            continue;
        }
        setTrait(step, command.player, CarLookTrait, {
            paint: command.payload.paint,
        });
        command.accept();
    }
}

function setNumber(step: AuthoritativeStep) {
    for (const command of readCommands(step, carLook.commands.setNumber)) {
        if (isLookHeld(step, command.player)) {
            command.refuse("match-in-play");
            continue;
        }
        setTrait(step, command.player, CarLookTrait, {
            number: command.payload.number,
        });
        command.accept();
    }
}

function setLivery(step: AuthoritativeStep) {
    for (const command of readCommands(step, carLook.commands.setLivery)) {
        if (isLookHeld(step, command.player)) {
            command.refuse("match-in-play");
            continue;
        }
        if (!isLiveryChoiceOn) {
            command.refuse("livery-not-offered");
            continue;
        }
        setTrait(step, command.player, CarLookTrait, {
            livery: command.payload.livery,
        });
        command.accept();
    }
}

/** Stores a drawn first look from the step after the join: the record
 *  then differs from the one the join measured, so the next checkpoint
 *  writes it, and a guest's look goes with the save at sign-in. */
function storeFirstLook(step: AuthoritativeStep) {
    drawnScratch.length = 0;
    readEach(step.world, firstLooks, (_traits, player) =>
        drawnScratch.push(player),
    );
    for (const player of drawnScratch)
        removeTrait(step, player, FirstLookTrait);
}
const drawnScratch: Entity[] = [];

/** The free appearance choices, kept through visits and room moves. */
export const carLook = definePlugin(() => ({
    name: "car-look",
    saves: { look: lookSave },
    commands: {
        setPaint: defineCommand(
            { paint: oneOf(paintKeys) },
            { refusals: ["match-in-play"] },
        ),
        setNumber: defineCommand(
            { number: integer(carNumberRange.min, carNumberRange.max) },
            { refusals: ["match-in-play"] },
        ),
        setLivery: defineCommand(
            { livery: oneOf(liveryKeys) },
            { refusals: ["match-in-play", "livery-not-offered"] },
        ),
    },
    //  The first look, which a saved look overwrites as it restores.
    onPlayerJoin: ({ step, player }) => {
        addOrSetTrait(
            step,
            player,
            CarLookTrait,
            pickFirstLook(readPlayerId(player)),
        );
        addTrait(step, player, FirstLookTrait);
    },
    systems: [
        defineSystem({
            name: "storeFirstLook",
            phase: Phase.Rules,
            run: storeFirstLook,
        }),
        defineSystem({
            name: "setPaint",
            phase: Phase.Rules,
            answers: ["setPaint"],
            run: setPaint,
        }),
        defineSystem({
            name: "setNumber",
            phase: Phase.Rules,
            answers: ["setNumber"],
            run: setNumber,
        }),
        defineSystem({
            name: "setLivery",
            phase: Phase.Rules,
            answers: ["setLivery"],
            run: setLivery,
        }),
    ],
}));
