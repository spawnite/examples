import {
    createQuery,
    defineCommand,
    defineEvent,
    emitEvent,
    EventReplication,
    EventScope,
    defineSave,
    defineSystem,
    definePlugin,
    defineTrait,
    editList,
    findEntity,
    integer,
    list,
    maxCommandBurst,
    maxCommandsPerSecond,
    Phase,
    readCommands,
    readTrait,
    setTrait,
    transact,
    type AuthoritativeStep,
    type Authority,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { findCreditedPlayer } from "../workers/helpers";
import { createListTrimStep } from "../records/listSteps";
import {
    CargoRefusal,
    removeCargo,
    type CargoFilterInput,
    type CargoHandle,
    type CargoTransferCheckContext,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import { hasOpeningSailed } from "../dock/boat";
import { countSale } from "./chain";
import {
    calculateBottlePrice,
    isTreasuryOpenTo,
    TreasuryTrait,
    createReceipt,
    readJuicery,
} from "./stations";
import { fruits } from "./recipes";
import { isFeatureOpen } from "./upgrades";
import { addSaleItem, creditTreasury, readTreasury } from "./treasury";
import { IslandFeature } from "../land/levels";
import { goldenRefusalLine, isGolden } from "./golden";
import {
    addContribution,
    IslandAction,
    writeIslandLog,
} from "../records/islandRecord";
import { PlotCrop } from "../land/layout";

//  The beach pavilion, a staged crew project: a wrecked beach
//  bar the crew restores in four stages, each asking for bottles walked
//  into its crate or for coins paid from the treasury, which then opens
//  as a juice bar that buys bottles. Coral Island's offerings and Ginger
//  Island's walnut parrots are the precedent: deliveries kept as given,
//  and a shared spend that rebuilds a place in sight.

/** A bottle stage's line: any of `juices`, `count` of them. */
export interface BottleLine {
    juices: readonly CargoHandle[];
    count: number;
}

/** What a stage asks for: bottles in one or more lines, or coins from
 *  the treasury, never both. */
export type StageAsk =
    | { bottles: readonly BottleLine[]; coins?: never }
    | { coins: number; bottles?: never };

/** A stage: its name, its picture under the game's `assets/ui`, and its
 *  ask. */
export interface StageRow {
    name: string;
    picture: string;
    ask: StageAsk;
}

const plainJuices = [fruits.lime.juice, fruits.orange.juice];

/** The stages in the order the crew builds them. A saved record reads its
 *  stage's lines by their place, so a line is added last, never between. */
export const pavilionStages: readonly StageRow[] = [
    {
        name: "Clear the wreck",
        picture: "pavilion-cleared",
        ask: { bottles: [{ juices: plainJuices, count: 24 }] },
    },
    {
        name: "Raise the deck",
        picture: "pavilion-deck",
        ask: { coins: 1200 },
    },
    {
        name: "Thatch the roof",
        picture: "pavilion-roof",
        ask: {
            bottles: [
                { juices: [fruits[PlotCrop.Lime].juice], count: 16 },
                { juices: [fruits[PlotCrop.Orange].juice], count: 16 },
            ],
        },
    },
    {
        name: "Open the juice bar",
        picture: "pavilion-bar",
        ask: { coins: 2400 },
    },
];

/** Throws for a stage that asks for nothing, a line below one bottle, or a
 *  juice two lines of one stage both take, which no delivery could split. */
export function requireStageRows(stages: readonly StageRow[]) {
    stages.forEach(({ name, ask }) => {
        if (ask.coins !== undefined) {
            if (ask.coins < 1)
                throw new Error(`pavilion.ts: "${name}" asks for no coins.`);
            return;
        }
        if (ask.bottles.length === 0)
            throw new Error(`pavilion.ts: "${name}" asks for no bottles.`);
        const seen = new Set<string>();
        for (const { juices, count } of ask.bottles) {
            if (count < 1 || juices.length === 0)
                throw new Error(
                    `pavilion.ts: a line of "${name}" asks for no bottle.`,
                );
            for (const { name: juice } of juices) {
                if (seen.has(juice))
                    throw new Error(
                        `pavilion.ts: two lines of "${name}" take ${juice}; give each juice one line.`,
                    );
                seen.add(juice);
            }
        }
    });
}
requireStageRows(pavilionStages);

/** The bar's price over the counter's, a bottle. */
export const barMarkup = 2;

/** A pavilion stage built, for its chime: a page hears it only as the
 *  build happens, never from a record that loads. */
export const PavilionStageBuiltEvent = defineEvent(
    "pavilionStageBuilt",
    () => ({}),
    {
        scope: EventScope.Global,
        replication: EventReplication.Cosmetic,
    },
);

/** The pavilion: the stages built, 0 to 4, each line of the next stage's
 *  ask delivered so far, and the bottles its bar has sold. */
export const PavilionTrait = defineTrait(
    "islandPavilion",
    {
        built: 0,
        delivered: list(
            0,
            Math.max(
                1,
                ...pavilionStages.map(({ ask }) => ask.bottles?.length ?? 0),
            ),
        ),
        sold: 0,
    },
    { types: { built: "uint8", sold: "uint32" } },
);

export type Pavilion = DeepReadonly<TraitRecord<typeof PavilionTrait>>;

/** Version 2 cuts the stored deliveries to a line each, which version 1
 *  kept as a plain array. */
export const pavilionSaves = defineSave({
    scopes: ["world"],
    each: PavilionTrait,
    version: 2,
    migrations: { 2: createListTrimStep({ delivered: 2 }) },
});

const pavilionQuery = createQuery(PavilionTrait);

export function findPavilion(world: World) {
    return findEntity(world, pavilionQuery);
}

export function readPavilion(world: World): Pavilion | undefined {
    const entity = findPavilion(world);
    return (entity && readTrait(entity, PavilionTrait)) || undefined;
}

/** Whether the crew can work on the pavilion: the island's level opens
 *  the shore, and the opening's two boats have sailed, a rule of its own
 *  beside the level, as `hasOpeningSailed` says. Read from the boat, so
 *  no flag is kept. */
export function isPavilionOpen(world: World) {
    return (
        isFeatureOpen(readJuicery(world), IslandFeature.Island) &&
        hasOpeningSailed(world)
    );
}

/** Whether every stage is built, and the bar is open. */
export function isPavilionBuilt(pavilion: Pavilion) {
    return pavilion.built >= pavilionStages.length;
}

/** The stage the crew works on, or undefined once the bar is open. */
export function readNextStage(pavilion: Pavilion): StageRow | undefined {
    return pavilionStages[pavilion.built];
}

/** The bottles each of the next stage's lines still lacks. */
export function countLacking(pavilion: Pavilion, line: number) {
    const ask = readNextStage(pavilion)?.ask;
    if (!ask || !ask.bottles) return 0;
    return ask.bottles[line].count - (pavilion.delivered[line] ?? 0);
}

/** The line of the next stage that takes `cargo`, or -1. */
function findLine(pavilion: Pavilion, cargo: string) {
    const ask = readNextStage(pavilion)?.ask;
    if (!ask || !ask.bottles) return -1;
    return ask.bottles.findIndex(({ juices }) =>
        juices.some((juice) => juice.name === cargo),
    );
}

/** What the pavilion's station takes, so the carry guide lights it only
 *  for a bottle it would take: on a bottle stage the juices its lines
 *  still lack, and any bottle once the bar is open. Undefined while it
 *  takes nothing: before it opens and on a coin stage. */
export function readPavilionFilter(
    pavilion: Pavilion | undefined,
    isOpen: boolean,
): CargoFilterInput | undefined {
    if (!pavilion || !isOpen) return undefined;
    const ask = readNextStage(pavilion)?.ask;
    if (!ask) return barFilter;
    if (!ask.bottles) return undefined;
    const cargo = ask.bottles.flatMap(({ juices }, line) =>
        countLacking(pavilion, line) > 0 ? juices : [],
    );
    return cargo.length > 0 ? { cargo } : undefined;
}

const barFilter: CargoFilterInput = { tags: ["bottle"] };

/** The pavilion's crate takes a bottle its next stage still lacks, and
 *  once it is a bar any bottle the counter buys; it leaves any other good
 *  where it is, with a line saying what it takes. */
export function checkAtPavilion({
    world,
    to,
    item,
    accepted,
}: CargoTransferCheckContext) {
    const pavilion = to && readTrait(to, PavilionTrait);
    if (!pavilion) return null;
    if (!isPavilionOpen(world))
        return refuse("The pavilion opens once the second boat sails.");
    const stage = readNextStage(pavilion);
    if (!stage)
        return calculateBottlePrice(world, item) === undefined
            ? refuse("The bar buys juice.")
            : null;
    if (!stage.ask.bottles)
        return refuse(`${stage.name} is paid from the treasury.`);
    if (isGolden(item.data)) return refuse(goldenRefusalLine);
    const line = findLine(pavilion, item.cargo);
    if (line < 0) return refuse(`${stage.name} takes plain lime and orange.`);
    //  A line may take several juices, so a batch counts what it took
    //  for the line, not for the juice.
    const taking = accepted.filter(
        ({ cargo }) => findLine(pavilion, cargo) === line,
    ).length;
    if (countLacking(pavilion, line) - taking > 0) return null;
    return refuse(`${stage.name} has all the bottles of that juice it needs.`);
}

function refuse(detail: string) {
    return { refusal: CargoRefusal.Refused, detail };
}

interface BuildOptions {
    pavilion: Pavilion;
    delivered: number[];
    player: PlayerEntity | undefined;
}

/** Writes the stages built and the next one's deliveries, and logs a
 *  stage the write completes, by its place, so a renamed stage keeps its
 *  log line. */
function writeProgress(
    writer: Authority | AuthoritativeStep,
    world: World,
    entity: Entity,
    { pavilion, delivered, player }: BuildOptions,
) {
    const ask = readNextStage(pavilion)?.ask;
    const isWhole =
        !!ask &&
        !!ask.bottles &&
        ask.bottles.every(({ count }, line) => (delivered[line] ?? 0) >= count);
    const kept = editList(writer, entity, PavilionTrait.fields.delivered);
    if (!isWhole) {
        kept.copyFrom(Array.from(delivered, (count) => count ?? 0));
        return;
    }
    setTrait(writer, entity, PavilionTrait, { built: pavilion.built + 1 });
    kept.clear();
    emitEvent(writer, PavilionStageBuiltEvent, {});
    if (player)
        writeIslandLog(writer, world, {
            player,
            action: IslandAction.Built,
            thing: `pavilion:${pavilion.built}`,
        });
}

/** A transfer into the pavilion, in the same transaction: on a bottle
 *  stage each bottle joins its line and the giver's count, and the
 *  bottle that completes the stage builds it; once the bar is open, each
 *  bottle sells at its price and the bar's markup into the treasury. */
export function deliverAtPavilion({
    writer,
    world,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    const pavilion = to && readTrait(to, PavilionTrait);
    if (!to || !pavilion) return null;
    const giver = (carrier && findCreditedPlayer(world, carrier)) || undefined;
    if (isPavilionBuilt(pavilion)) {
        removeCargo(writer, to, { count: items.length });
        sellAtBar(writer, world, { bar: to, carrier, items });
        if (giver)
            addContribution(writer, world, giver, { bottles: items.length });
        return null;
    }
    const delivered = [...pavilion.delivered];
    for (const item of items) {
        const line = findLine(pavilion, item.cargo);
        //  checkAtPavilion refused it before the transfer began; a second
        //  look here, in the commit, so a line never passes its ask.
        if (
            line < 0 ||
            countLacking(pavilion, line) <=
                (delivered[line] ?? 0) - (pavilion.delivered[line] ?? 0)
        )
            return refuse("The stage has all the bottles it needs.");
        delivered[line] = (delivered[line] ?? 0) + 1;
    }
    removeCargo(writer, to, { count: items.length });
    if (giver) addContribution(writer, world, giver, { given: items.length });
    writeProgress(writer, world, to, { pavilion, delivered, player: giver });
    return null;
}

interface SaleOptions {
    bar: Entity;
    carrier: Entity | null;
    items: CargoTransferContext["items"];
}

function sellAtBar(
    writer: Authority,
    world: World,
    { bar, carrier, items }: SaleOptions,
) {
    const held = readTreasury(world);
    if (!held)
        throw new Error(
            "pavilion.ts: the island has no treasury to sell into.",
        );
    const receipt = createReceipt();
    for (const item of items) {
        const price = calculateBottlePrice(world, item);
        if (price === undefined)
            throw new Error(`pavilion.ts: the bar buys no ${item.cargo}.`);
        addSaleItem(receipt, { cargo: item.cargo, price: price + barMarkup });
    }
    const sold = readTrait(bar, PavilionTrait)!.sold;
    setTrait(writer, bar, PavilionTrait, { sold: sold + items.length });
    if (carrier) countSale(writer, world, { carrier, count: items.length });
    creditTreasury(writer, { held, receipt });
}

/** Why the room refuses a stage the pavilion's sheet paid for. */
export enum PavilionRefusal {
    /** A visitor on a player's island helps but never spends its
     *  treasury. */
    Visitor = "visitor",
    /** The second boat has not sailed yet. */
    Unopened = "unopened",
    /** Another stage is next, or the bar is open: a crewmate built it
     *  first. */
    StageChanged = "stage-changed",
    /** The next stage asks for bottles, walked into its crate. */
    AsksBottles = "asks-bottles",
    /** The treasury holds less than the stage's price. */
    TooPoor = "too-poor",
}

/** Pays each coin stage the sheet asks for, whole, in one transaction
 *  against the treasury. The log keeps who paid; no member is credited
 *  with the crew's coins. */
function payStages(step: AuthoritativeStep) {
    for (const command of readCommands(
        step,
        pavilionProject.commands.payPavilionStage,
    )) {
        const entity = findPavilion(step.world);
        const pavilion = entity && readTrait(entity, PavilionTrait);
        const ask = pavilion && readNextStage(pavilion)?.ask;
        const held = readTreasury(step.world);
        if (!isTreasuryOpenTo(step.world, command.player))
            command.refuse(PavilionRefusal.Visitor);
        else if (!isPavilionOpen(step.world))
            command.refuse(PavilionRefusal.Unopened);
        else if (
            !entity ||
            !pavilion ||
            !ask ||
            pavilion.built !== command.payload.built
        )
            command.refuse(PavilionRefusal.StageChanged);
        else if (ask.coins === undefined)
            command.refuse(PavilionRefusal.AsksBottles);
        else if (!held || held.coins < ask.coins)
            command.refuse(PavilionRefusal.TooPoor);
        else {
            const { treasury, coins } = held;
            transact(step, () => {
                setTrait(step, treasury, TreasuryTrait, {
                    coins: coins - ask.coins,
                });
                setTrait(step, entity, PavilionTrait, {
                    built: pavilion.built + 1,
                });
                editList(step, entity, PavilionTrait.fields.delivered).clear();
                emitEvent(step, PavilionStageBuiltEvent, {});
                writeIslandLog(step, step.world, {
                    player: command.player,
                    action: IslandAction.Built,
                    thing: `pavilion:${pavilion.built}`,
                });
            });
            command.accept();
        }
    }
}

/** Builds a bottle stage whose saved deliveries already meet its ask, as
 *  after the data file asks for fewer bottles than an island had given. */
function settleStages(step: AuthoritativeStep) {
    const entity = findPavilion(step.world);
    const pavilion = entity && readTrait(entity, PavilionTrait);
    const ask = pavilion && readNextStage(pavilion)?.ask;
    if (!entity || !ask || !ask.bottles) return;
    const isMet = ask.bottles.every(
        ({ count }, line) => (pavilion.delivered[line] ?? 0) >= count,
    );
    if (!isMet) return;
    setTrait(step, entity, PavilionTrait, { built: pavilion.built + 1 });
    editList(step, entity, PavilionTrait.fields.delivered).clear();
}

export const pavilionProject = definePlugin(() => ({
    name: "pavilion",
    commands: {
        payPavilionStage: defineCommand(
            {
                /** The stages built when the sheet showed the stage, which
                 *  the room pays only while it is still the next. */
                built: integer(0, pavilionStages.length - 1),
            },
            {
                refusals: Object.values(PavilionRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "pay",
            phase: Phase.Rules,
            answers: ["payPavilionStage"],
            description:
                "Pays the pavilion's next coin stage from the treasury and builds it.",
            run: payStages,
        }),
        defineSystem({
            name: "settle",
            phase: Phase.Rules,
            description:
                "Builds a bottle stage whose saved deliveries already meet its ask.",
            run: settleStages,
        }),
    ],
}))();
