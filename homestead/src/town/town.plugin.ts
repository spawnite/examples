import {
    addOrSetTrait,
    closeKey,
    defineCommand,
    defineSystem,
    defineTrait,
    definePlugin,
    deliver,
    integer,
    list,
    records,
    transact,
    findCharacterPlayer,
    findKeyEntity,
    isDevelopmentWorld,
    isGuestPlayer,
    isPlayingAlone,
    KeyAskedEvent,
    KeyedSaveState,
    KeyOpenedEvent,
    KeyRefusedEvent,
    openKey,
    Phase,
    readCommands,
    readEvents,
    readGameSeconds,
    readKeyedSaveState,
    readPlayerId,
    readPlayers,
    readTrait,
    refuseKeyAsk,
    returnPlayers,
    setOwner,
    setTrait,
    TriggerEnteredEvent,
    type AuthoritativeStep,
    type KeyedSaveHandle,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { FarmItem, itemMaxStack, itemOrder } from "../farm/items";
import { townToFarm } from "./deposits";
import { fitTradeOffer, readSideStock } from "./trade.plugin";
import {
    copyBag,
    putBagGoods,
    queueGoodsHome,
    readBagStock,
    readHomeBatch,
    townBagMaxCoins,
    townBagName,
    townBags,
    TownBagStatus,
    TownBagStatusTrait,
    TownBagTrait,
    TownTraderTrait,
    townBagSlots,
} from "./townBag";

/** On the town's road home: the trigger a player's character walks onto
 *  to go back to the farm. */
export const RoadHomeTrait = defineTrait("roadHome", {});

/** Sends each player whose character walks onto the road home, or who
 *  presses Go home in the menu, back to the farm, played alone on the
 *  page. A player arrives a few steps up the road, off its trigger, so
 *  the road takes only a walk back down. */
function takeRoadHome(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, TriggerEnteredEvent)) {
        if (!entity?.has(RoadHomeTrait) || !record.other) continue;
        const player = findCharacterPlayer(step.world, record.other);
        if (player) returnPlayers(step, [player]);
    }
    for (const command of readCommands(step, town.commands.goHome)) {
        returnPlayers(step, [command.player]);
        command.accept();
    }
}

/** The player in this town whose town bag `handle` names, or null. */
function findBagPlayer(
    step: AuthoritativeStep,
    handle: KeyedSaveHandle,
): PlayerEntity | null {
    if (handle.name !== townBagName) return null;
    return (
        readPlayers(step.world).find(
            (player) => readPlayerId(player) === handle.parentId,
        ) ?? null
    );
}

/** Writes where `player`'s town bag stands, and whether the player can
 *  trade, which every page reads. */
function writeBagStatus(
    step: AuthoritativeStep,
    player: PlayerEntity,
    status: TownBagStatus,
    retryAtSeconds: number | null = null,
) {
    addOrSetTrait(step, player, TownBagStatusTrait, { status, retryAtSeconds });
    addOrSetTrait(step, player, TownTraderTrait, {
        canTrade: status === TownBagStatus.Open,
    });
}

/** Opens each signed-in player's town bag as the player joins, asking the
 *  town that holds it to pass it, and again once a refusal's wait is
 *  over. A guest gets none: a guest does not trade. */
function openTownBags(step: AuthoritativeStep) {
    const now = readGameSeconds(step);
    for (const player of readPlayers(step.world)) {
        const status = readTrait(player, TownBagStatusTrait);
        if (!status && isGuestPlayer(step.world, player)) {
            writeBagStatus(step, player, TownBagStatus.Guest);
            continue;
        }
        const isRetry =
            status?.status === TownBagStatus.Opening &&
            status.retryAtSeconds !== null &&
            now >= status.retryAtSeconds;
        if (status && !isRetry) continue;
        openKey(step, townBags.for(readPlayerId(player)), { ask: true });
        writeBagStatus(step, player, TownBagStatus.Opening);
    }
}

/** Answers what the keys' service said of each town bag: an open bag is
 *  its player's, a refusal waits and asks again where waiting helps, and
 *  another town's ask is refused while the player plays here. A bag whose
 *  player has gone is closed, so the next town's ask is not held. */
function answerTownBags(step: AuthoritativeStep) {
    for (const { record } of readEvents(step, KeyOpenedEvent)) {
        if (record.handle.name !== townBagName) continue;
        const player = findBagPlayer(step, record.handle);
        if (!player || !record.entity) {
            closeKey(step, record.handle);
            continue;
        }
        //  A door the bag was handed as it opened is already in it.
        if (!record.entity.has(TownBagTrait))
            addOrSetTrait(
                step,
                record.entity,
                TownBagTrait,
                copyBag(undefined),
            );
        setOwner(step, record.entity, player);
        writeBagStatus(step, player, TownBagStatus.Open);
    }
    for (const { record } of readEvents(step, KeyRefusedEvent)) {
        const player = findBagPlayer(step, record.handle);
        if (!player) continue;
        if (record.retryAfterSeconds === null)
            writeBagStatus(step, player, TownBagStatus.Closed);
        else
            writeBagStatus(
                step,
                player,
                TownBagStatus.Opening,
                readGameSeconds(step) + record.retryAfterSeconds,
            );
    }
    for (const { record } of readEvents(step, KeyAskedEvent)) {
        if (record.handle.name !== townBagName) continue;
        if (findBagPlayer(step, record.handle))
            refuseKeyAsk(step, record.handle);
        else closeKey(step, record.handle);
    }
}

/** Closes `player`'s town bag as the player leaves the town, or cancels
 *  its open, so the next town's ask finds it free. */
function closeTownBag(step: AuthoritativeStep, player: PlayerEntity) {
    if (isPlayingAlone(step.world)) return;
    const handle = townBags.for(readPlayerId(player));
    const state = readKeyedSaveState(step.world, handle);
    if (state === KeyedSaveState.Open || state === KeyedSaveState.Opening)
        closeKey(step, handle);
}

/** Why the devtools' stock step was refused. */
export enum StockRefusal {
    /** The room runs deployed, where no testing step runs. */
    NotDevelopment = "not-development",
    /** The sender's town bag has not opened. */
    BagClosed = "bag-closed",
    /** The bag has no slot for the stock. */
    BagFull = "bag-full",
}

/** What the stock step puts in a town bag: some of every good a farm
 *  sends to town, and coins. */
const stockCount = 20;
const stockCoins = 500;

/** Fills `player`'s town bag for a playtest, in a development room alone,
 *  since the town bag holds only what came through the door. Returns why
 *  it refused, or null. */
export function stockTownBag(
    step: AuthoritativeStep,
    player: PlayerEntity,
): StockRefusal | null {
    if (!isDevelopmentWorld(step.world)) return StockRefusal.NotDevelopment;
    const bag = findKeyEntity(step.world, townBags.for(readPlayerId(player)));
    const record = bag && readTrait(bag, TownBagTrait);
    if (!bag || !record) return StockRefusal.BagClosed;
    const slots = putBagGoods(
        record.slots,
        itemOrder
            .filter((item) => item !== FarmItem.TreeSeed)
            .map((item) => ({ item, count: stockCount })),
    );
    const coins = record.coins + stockCoins;
    if (!slots || coins > townBagMaxCoins) return StockRefusal.BagFull;
    setTrait(step, bag, TownBagTrait, { ...copyBag(record), slots, coins });
    return null;
}

/** Why a send home was refused. */
export enum SendHomeRefusal {
    /** The sender's town bag has not opened. */
    BagClosed = "bag-closed",
    /** The bag holds fewer of a good, or fewer coins, than the send. */
    GoodsGone = "goods-gone",
}

/** Puts what each player sends home on its way: out of the bag's slots
 *  and coins into what waits to go home, in one write, so a second send
 *  adds to it. A live trade's offer comes down to what the bag keeps. */
function takeSendsHome(step: AuthoritativeStep) {
    for (const command of readCommands(step, town.commands.sendHome)) {
        const handle = townBags.for(readPlayerId(command.player));
        const bag = findKeyEntity(step.world, handle);
        const record = bag && readTrait(bag, TownBagTrait);
        if (!bag || !record) {
            command.refuse(SendHomeRefusal.BagClosed);
            continue;
        }
        const next = queueGoodsHome(record, readSideStock(command.payload));
        if (!next) {
            command.refuse(SendHomeRefusal.GoodsGone);
            continue;
        }
        setTrait(step, bag, TownBagTrait, next);
        fitTradeOffer(step, command.player, readBagStock(next));
        command.accept();
    }
}

/** On a town bag's key entity: the game second the town tries a trip
 *  home again after the platform refused one, such as past its sends a
 *  minute. Not kept: a town that opens the bag tries at once. */
const HomeWaitTrait = defineTrait("townHomeWait", { untilSeconds: 0 });

/** How long the town waits after a refused trip home: a minute's sends
 *  to one record, five, spread over the minute. */
const homeRetrySeconds = 12;

/** Sends each open bag's goods on their way home to the player's record,
 *  a batch at a time: the bag's debit and the deposit in one transaction,
 *  so the room's checkpoint commits both or neither. */
function sendHomeBatches(step: AuthoritativeStep) {
    const now = readGameSeconds(step);
    for (const player of readPlayers(step.world)) {
        const playerId = readPlayerId(player);
        const handle = townBags.for(playerId);
        const bag = findKeyEntity(step.world, handle);
        const record = bag && readTrait(bag, TownBagTrait);
        if (!bag || !record) continue;
        if (now < (readTrait(bag, HomeWaitTrait)?.untilSeconds ?? 0)) continue;
        const batch = readHomeBatch(record, playerId);
        if (!batch) continue;
        const sent = transact(step, () => {
            const queued = deliver(step, handle, records.player.for(playerId), {
                deposit: townToFarm,
                id: batch.id,
                payload: batch.load,
            });
            if (!queued.isQueued) throw new Error(queued.refusal);
            setTrait(step, bag, TownBagTrait, batch.bag);
        });
        if (!sent.isApplied)
            addOrSetTrait(step, bag, HomeWaitTrait, {
                untilSeconds: now + homeRetrySeconds,
            });
    }
}

/** The shared town's rules, which only its room runs: the road home and
 *  each player's town bag. */
export const town = definePlugin(() => ({
    name: "town",
    description:
        "The shared town's road home, which sends a player who walks onto it, or presses Go home in the menu, back to their own farm, and each signed-in player's town bag, which the town opens as the player joins and closes as the player leaves.",
    commands: {
        /** Sends the player back to their own farm, as the road home
         *  does. */
        goHome: defineCommand({}, { perSecond: 4, burst: 4 }),
        /** Sends goods and coins from the sender's town bag home to the
         *  farm: a count of each good in `itemOrder`, and coins. */
        sendHome: defineCommand(
            {
                counts: list(
                    integer(0, itemMaxStack * townBagSlots),
                    itemOrder.length,
                ),
                coins: integer(0, Number.MAX_SAFE_INTEGER),
            },
            {
                refusals: Object.values(SendHomeRefusal),
                perSecond: 2,
                burst: 4,
            },
        ),
        /** Fills the sender's town bag, in a development room alone: the
         *  devtools' stock step. */
        stockBag: defineCommand(
            {},
            {
                creator: true,
                refusals: Object.values(StockRefusal),
                perSecond: 2,
                burst: 2,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "takeRoadHome",
            phase: Phase.Rules,
            description:
                "Sends each player whose character walks onto the town's road home, or who presses Go home, back to the farm.",
            answers: ["goHome"],
            run: takeRoadHome,
        }),
        defineSystem({
            name: "sendGoodsHome",
            phase: Phase.Rules,
            description:
                "Moves what each player sends home out of the town bag, and sends each bag's goods on their way home to the farm a batch at a time.",
            answers: ["sendHome"],
            run: (step) => {
                if (isPlayingAlone(step.world)) return;
                takeSendsHome(step);
                sendHomeBatches(step);
            },
        }),
        defineSystem({
            name: "keepTownBags",
            phase: Phase.Rules,
            description:
                "Opens each signed-in player's town bag in the town, answers the keys' service for each, and fills a bag at the devtools' stock step in development.",
            answers: ["stockBag"],
            run: (step) => {
                if (!isPlayingAlone(step.world)) {
                    answerTownBags(step);
                    openTownBags(step);
                }
                //  Answered on a farm too, where no bag is open.
                for (const command of readCommands(
                    step,
                    town.commands.stockBag,
                )) {
                    const refusal = stockTownBag(step, command.player);
                    if (refusal) command.refuse(refusal);
                    else command.accept();
                }
            },
        }),
    ],
    onPlayerLeave: ({ step, player }) => closeTownBag(step, player),
}));
