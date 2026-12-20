import {
    boolean,
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    defineTrait,
    destroy,
    entity,
    findCharacterPlayer,
    findKeyEntity,
    integer,
    isGuestPlayer,
    list,
    Phase,
    Reach,
    readCommands,
    readEach,
    type ReadCommand,
    readPlayerId,
    readTrait,
    setTrait,
    spawn,
    spawnAudience,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type PlayerId,
    type World,
} from "@spawnite/engine/core";
import { itemMaxStack, itemOrder } from "../farm/items";
import {
    fitOffer,
    readGoodCount,
    TradeRefusal,
    type TradeStock,
} from "./trade";
import {
    readBagStock,
    swapBags,
    TownBagTrait,
    townBags,
    townBagSlots,
} from "./townBag";

//  ponytail: the engine has no trade piece, so the town builds its own on
//  the two players' town bags and an audience, until the engine gains one.
//  The swap writes both bags' key entities in one tick, and the room's
//  checkpoint commits both keys or neither.

/** Where a trade stands. */
export enum TradeStage {
    /** One player asked, and the other has not answered. */
    Asked = "asked",
    /** Both are in the window, putting up goods. */
    Open = "open",
    /** The swap ran. */
    Done = "done",
    /** It ended without a swap: declined, cancelled, or a trader left. */
    Ended = "ended",
}

/** One trader's half of a trade. */
export interface TradeSideRecord {
    player: PlayerId;
    /** The count of each good the player puts up, in `itemOrder`. */
    counts: number[];
    coins: number;
    isReady: boolean;
}

/** A trade's record, as `TradeTrait` keeps it. */
export interface TradeRecord {
    stage: TradeStage;
    /** The asker's side first. */
    sides: TradeSideRecord[];
    /** Why the last swap was refused or the trade ended, or null. */
    refusal: TradeRefusal | null;
    /** The trader whose bag was full, or whose goods or coins were gone,
     *  for the refusal's line, or null. */
    refusedPlayer: PlayerId | null;
    /** Counts each change to either offer, so a Ready names the offers it
     *  accepts and the room refuses one sent before a change. Counts each
     *  refused swap too, so one refused again reads as a new refusal. */
    revision: number;
}

/** A trade, on an entity of its own whose audience is its two traders, so
 *  it reaches their pages alone. */
export const TradeTrait = defineTrait(
    "trade",
    (): TradeRecord => ({
        stage: TradeStage.Asked,
        sides: [],
        refusal: null,
        refusedPlayer: null,
        revision: 0,
    }),
    { reach: Reach.Audience },
);

/** The room's own hold on a trade's two player entities, asker first, and
 *  on the audience entity its `TradeTrait` reaches. */
const TradeHoldTrait = defineTrait(
    "tradeHold",
    {
        asker: null as Entity | null,
        answerer: null as Entity | null,
        audience: null as Entity | null,
    },
    { reach: Reach.Authority, entities: ["asker", "answerer", "audience"] },
);

const tradeEntities = createQuery(TradeTrait);
const tradeHolds = createQuery(TradeHoldTrait);

/** `record` as plain copies, to write again. */
export const copyTrade = (record: DeepReadonly<TradeRecord>): TradeRecord => ({
    ...record,
    sides: record.sides.map((side) => ({ ...side, counts: [...side.counts] })),
});

/** What `side` offers, as the trade window reads an offer: a count of
 *  each good in `itemOrder`, and coins. */
export function readSideStock(
    side: DeepReadonly<Pick<TradeSideRecord, "counts" | "coins">>,
): TradeStock {
    return {
        goods: itemOrder.flatMap((item, index) => {
            const count = side.counts[index] ?? 0;
            return count > 0 ? [{ item, count }] : [];
        }),
        coins: side.coins,
    };
}

/** Writes `change` over `trade`'s record. */
function writeTrade(
    step: AuthoritativeStep,
    trade: Entity,
    change: Partial<TradeRecord>,
) {
    const record = readTrait(trade, TradeTrait);
    if (!record) return;
    setTrait(step, trade, TradeTrait, { ...copyTrade(record), ...change });
}

const isLive = (stage: TradeStage) =>
    stage === TradeStage.Asked || stage === TradeStage.Open;

/** The trade `player` takes part in that has not ended, or null. */
function findLiveTrade(world: World, player: PlayerId): Entity | null {
    let found: Entity | null = null;
    readEach(world, tradeEntities, ([record], trade) => {
        if (
            isLive(record.stage) &&
            record.sides.some((side) => side.player === player)
        )
            found = trade;
    });
    return found;
}

/** Every trade `player` takes part in, ended or not. */
function listTrades(world: World, player: PlayerId): Entity[] {
    const found: Entity[] = [];
    readEach(world, tradeEntities, ([record], trade) => {
        if (record.sides.some((side) => side.player === player))
            found.push(trade);
    });
    return found;
}

/** Takes `trade` away, then its audience, which names its two traders. */
function destroyTrade(step: AuthoritativeStep, trade: Entity) {
    const audience = readTrait(trade, TradeHoldTrait)?.audience;
    destroy(step, trade);
    if (audience?.isAlive()) destroy(step, audience);
}

/** The open town bag of the player `id` names, or null. */
const findBag = (world: World, id: PlayerId) =>
    findKeyEntity(world, townBags.for(id));

/** Why `offer` cannot leave the bag of the player `id` names now, or
 *  null. */
function findOfferRefusal(
    world: World,
    id: PlayerId,
    offer: Pick<TradeSideRecord, "counts" | "coins">,
): TradeRefusal | null {
    const bag = findBag(world, id);
    const record = bag && readTrait(bag, TownBagTrait);
    if (!record) return TradeRefusal.TraderLeft;
    const stock = readBagStock(record);
    for (const [index, item] of itemOrder.entries()) {
        const held = stock.goods.find((good) => good.item === item)?.count ?? 0;
        if (held < (offer.counts[index] ?? 0)) return TradeRefusal.GoodsGone;
    }
    if (stock.coins < offer.coins) return TradeRefusal.CoinsGone;
    return null;
}

/** Ends `trade` with `refusal`, so both windows show why, until each
 *  trader closes it or starts another. */
function endTrade(
    step: AuthoritativeStep,
    trade: Entity,
    refusal: TradeRefusal,
) {
    writeTrade(step, trade, {
        stage: TradeStage.Ended,
        refusal,
        refusedPlayer: null,
    });
}

/** Moves both offers between the two bags in this tick. Returns why it
 *  refused, with the player it names, or null once it landed. */
function swapOffers(
    step: AuthoritativeStep,
    sides: readonly [TradeSideRecord, TradeSideRecord],
): { refusal: TradeRefusal; player: PlayerId | null } | null {
    const bags = sides.map((side) => findBag(step.world, side.player));
    const records = bags.map((bag) => bag && readTrait(bag, TownBagTrait));
    const [askerBag, answererBag] = bags;
    const [askerRecord, answererRecord] = records;
    if (!askerBag || !answererBag || !askerRecord || !answererRecord)
        return { refusal: TradeRefusal.TraderLeft, player: null };
    const result = swapBags(
        [askerRecord, answererRecord],
        [readSideStock(sides[0]), readSideStock(sides[1])],
    );
    if ("refusal" in result)
        return { refusal: result.refusal, player: sides[result.side].player };
    setTrait(step, askerBag, TownBagTrait, result.bags[0]);
    setTrait(step, answererBag, TownBagTrait, result.bags[1]);
    return null;
}

/** Why `player` cannot trade now, or null. */
function findTraderRefusal(
    world: World,
    player: PlayerEntity,
): TradeRefusal | null {
    if (isGuestPlayer(world, player)) return TradeRefusal.Guest;
    if (!findBag(world, readPlayerId(player))) return TradeRefusal.BagClosed;
    return null;
}

/** A command of one of `trades`' handles, as the trade's reader meets it. */
type TradeCommand<Key extends keyof (typeof trades)["commands"]> = ReadCommand<
    (typeof trades)["commands"][Key]
>;

/** `trade`'s record and the sender's side of it where the sender takes part
 *  in it, or null. */
function readOwnSide(trade: Entity, player: PlayerEntity) {
    const record = readTrait(trade, TradeTrait);
    const id = readPlayerId(player);
    const index = record?.sides.findIndex((side) => side.player === id) ?? -1;
    return record && index >= 0 ? { record, index } : null;
}

/** A player asks another to trade. Their earlier ended trades go. */
function askTrade(step: AuthoritativeStep, command: TradeCommand<"ask">) {
    const asker = command.player;
    const answerer = findCharacterPlayer(step.world, command.payload.character);
    if (!answerer) return command.refuse(TradeRefusal.NotAPlayer);
    const askerId = readPlayerId(asker);
    const answererId = readPlayerId(answerer);
    if (askerId === answererId) return command.refuse(TradeRefusal.Self);
    const refusal = findTraderRefusal(step.world, asker);
    if (refusal) return command.refuse(refusal);
    if (findTraderRefusal(step.world, answerer))
        return command.refuse(TradeRefusal.Unavailable);
    if (
        findLiveTrade(step.world, askerId) ||
        findLiveTrade(step.world, answererId)
    )
        return command.refuse(TradeRefusal.Busy);
    for (const id of [askerId, answererId])
        for (const old of listTrades(step.world, id)) destroyTrade(step, old);
    //  ponytail: the trade and its audience are two entities, since the
    //  engine throws in development when an audience that names itself is
    //  destroyed; one entity once the engine allows it.
    const audience = spawnAudience(step, { members: [asker, answerer] });
    const side = (player: PlayerId): TradeSideRecord => ({
        player,
        counts: itemOrder.map(() => 0),
        coins: 0,
        isReady: false,
    });
    spawn(step, {
        audience,
        traits: [
            TradeTrait({
                stage: TradeStage.Asked,
                sides: [side(askerId), side(answererId)],
                refusal: null,
                refusedPlayer: null,
                revision: 0,
            }),
            TradeHoldTrait({ asker, answerer, audience }),
        ],
    });
    command.accept();
}

/** The asked player answers: yes opens the window, no ends the trade. */
function answerTrade(step: AuthoritativeStep, command: TradeCommand<"answer">) {
    const { trade, accept } = command.payload;
    const own = readOwnSide(trade, command.player);
    if (own?.record.stage !== TradeStage.Asked || own.index !== 1)
        return command.refuse(TradeRefusal.NoTrade);
    if (accept) writeTrade(step, trade, { stage: TradeStage.Open });
    else endTrade(step, trade, TradeRefusal.Declined);
    command.accept();
}

/** What `writeOffer` takes. */
interface WriteOfferOptions {
    /** Whose offer it is: the side's index in the trade's record. */
    index: number;
    offer: Pick<TradeSideRecord, "counts" | "coins">;
}

/** Writes one side's offer in `trade`, which clears both readies. */
function writeOffer(
    step: AuthoritativeStep,
    trade: Entity,
    { index, offer }: WriteOfferOptions,
) {
    const record = readTrait(trade, TradeTrait);
    if (!record) return;
    writeTrade(step, trade, {
        sides: copyTrade(record).sides.map((side, sideIndex) => ({
            ...side,
            ...(sideIndex === index ? offer : {}),
            isReady: false,
        })),
        refusal: null,
        refusedPlayer: null,
        revision: record.revision + 1,
    });
}

/** Lowers `player`'s offer in a live trade to what `bag`, the player's
 *  town bag, holds now, for whatever takes goods out of the bag outside
 *  the trade. An offer the bag still holds stays as it is, ready or not. */
export function fitTradeOffer(
    step: AuthoritativeStep,
    player: PlayerEntity,
    bag: TradeStock,
) {
    const trade = findLiveTrade(step.world, readPlayerId(player));
    const own = trade && readOwnSide(trade, player);
    const side = own?.record.sides[own.index];
    if (!trade || !own || !side) return;
    const offer = readSideStock(side);
    const fitted = fitOffer(bag, offer);
    if (fitted === offer) return;
    writeOffer(step, trade, {
        index: own.index,
        offer: {
            counts: itemOrder.map((item) => readGoodCount(fitted, item)),
            coins: fitted.coins,
        },
    });
}

/** A trader puts up an offer, whole. A ready trader's offer is locked
 *  until the trader takes ready back, and a change clears both readies,
 *  as `changeOffer` rules for the window. */
function setOffer(step: AuthoritativeStep, command: TradeCommand<"offer">) {
    const { trade, counts, coins } = command.payload;
    const own = readOwnSide(trade, command.player);
    if (own?.record.stage !== TradeStage.Open)
        return command.refuse(TradeRefusal.NoTrade);
    const { record, index } = own;
    if (record.sides[index]?.isReady)
        return command.refuse(TradeRefusal.Locked);
    const offer = { counts: [...counts], coins };
    const refusal = findOfferRefusal(
        step.world,
        readPlayerId(command.player),
        offer,
    );
    if (refusal) return command.refuse(refusal);
    writeOffer(step, trade, { index, offer });
    command.accept();
}

/** A trader marks the two offers ready, as they stood at the revision the
 *  trader saw, or takes ready back. Once both are ready, the swap runs in
 *  the same tick, or refuses with its reason and clears both readies. */
function setReady(step: AuthoritativeStep, command: TradeCommand<"ready">) {
    const { trade, revision, isReady } = command.payload;
    const own = readOwnSide(trade, command.player);
    if (own?.record.stage !== TradeStage.Open)
        return command.refuse(TradeRefusal.NoTrade);
    const { record, index } = own;
    if (isReady && revision !== record.revision)
        return command.refuse(TradeRefusal.Changed);
    const sides = copyTrade(record).sides.map((side, sideIndex) =>
        sideIndex === index ? { ...side, isReady } : side,
    );
    command.accept();
    const [asker, answerer] = sides;
    if (!asker?.isReady || !answerer?.isReady)
        return writeTrade(step, trade, { sides });
    const refused = swapOffers(step, [asker, answerer]);
    writeTrade(step, trade, {
        stage: refused ? TradeStage.Open : TradeStage.Done,
        sides: refused
            ? sides.map((side) => ({ ...side, isReady: false }))
            : sides,
        refusal: refused?.refusal ?? null,
        refusedPlayer: refused?.player ?? null,
        revision: record.revision + (refused ? 1 : 0),
    });
}

/** A trader cancels a live trade. An ended trade stays, so each window
 *  shows how it ended until its player closes it, and goes at either
 *  trader's next ask or once both have left. */
function cancelTrade(step: AuthoritativeStep, command: TradeCommand<"cancel">) {
    const { trade } = command.payload;
    const own = readOwnSide(trade, command.player);
    if (!own || !isLive(own.record.stage))
        return command.refuse(TradeRefusal.NoTrade);
    endTrade(step, trade, TradeRefusal.Cancelled);
    command.accept();
}

/** Answers every trade command in the order the room took them, so a
 *  Cancel sent before a Ready ends the trade before the Ready meets it. */
function answerTradeCommands(step: AuthoritativeStep) {
    const { ask, answer, offer, ready, cancel } = trades.commands;
    for (const command of readCommands(step, [
        ask,
        answer,
        offer,
        ready,
        cancel,
    ]))
        switch (command.key) {
            case "ask":
                askTrade(step, command);
                break;
            case "answer":
                answerTrade(step, command);
                break;
            case "offer":
                setOffer(step, command);
                break;
            case "ready":
                setReady(step, command);
                break;
            case "cancel":
                cancelTrade(step, command);
                break;
        }
}

/** Ends each live trade a trader left or whose bag closed, and takes away
 *  each trade both traders left. */
function endLeftTrades(step: AuthoritativeStep) {
    const gone: Entity[] = [];
    const left: Entity[] = [];
    readEach(step.world, tradeHolds, ([hold], trade) => {
        const players = [hold.asker, hold.answerer];
        const count = players.filter((player) => !player?.isAlive()).length;
        const isBagGone = players.some(
            (player) =>
                player?.isAlive() &&
                !findBag(step.world, readPlayerId(player as PlayerEntity)),
        );
        if (count === 2) gone.push(trade);
        else if (count === 1 || isBagGone) left.push(trade);
    });
    for (const trade of left) {
        const stage = readTrait(trade, TradeTrait)?.stage;
        if (stage && isLive(stage))
            endTrade(step, trade, TradeRefusal.TraderLeft);
    }
    for (const trade of gone) destroyTrade(step, trade);
}

//  A held minus or plus sends a whole offer every 70 ms, about 14 a
//  second, and 16 is the most a command's burst takes.
const offersPerSecond = 16;

/** Trade between two players in the town, from their town bags: one asks,
 *  the other answers, both put up goods and coins and mark them ready, and
 *  the room swaps them whole or refuses with a reason. */
export const trades = definePlugin(() => ({
    name: "trades",
    description:
        "Trade between two players in the shared town, from their town bags: an ask, an answer, two offers both traders see, two readies, and a swap that lands whole or not at all.",
    commands: {
        /** Asks the player whose character is `character` to trade. */
        ask: defineCommand(
            { character: entity() },
            { refusals: Object.values(TradeRefusal), perSecond: 2, burst: 4 },
        ),
        /** The asked player's answer to `trade`. */
        answer: defineCommand(
            { trade: entity(), accept: boolean() },
            { refusals: Object.values(TradeRefusal), perSecond: 4, burst: 4 },
        ),
        /** The sender's whole offer in `trade`: a count of each good, in
         *  `itemOrder`, and coins. A count runs to what a whole bag
         *  holds, since one good can fill several slots. */
        offer: defineCommand(
            {
                trade: entity(),
                counts: list(
                    integer(0, itemMaxStack * townBagSlots),
                    itemOrder.length,
                ),
                coins: integer(0, Number.MAX_SAFE_INTEGER),
            },
            {
                refusals: Object.values(TradeRefusal),
                perSecond: offersPerSecond,
                burst: offersPerSecond,
            },
        ),
        /** Marks both offers ready as they stood at `revision`, or takes
         *  ready back. */
        ready: defineCommand(
            {
                trade: entity(),
                revision: integer(0, Number.MAX_SAFE_INTEGER),
                isReady: boolean(),
            },
            { refusals: Object.values(TradeRefusal), perSecond: 4, burst: 4 },
        ),
        /** Cancels `trade`, the sender's live trade. */
        cancel: defineCommand(
            { trade: entity() },
            { refusals: [TradeRefusal.NoTrade], perSecond: 4, burst: 4 },
        ),
    },
    systems: [
        defineSystem({
            name: "runTrades",
            phase: Phase.Rules,
            description:
                "Answers every trade command in the order the room took them, after ending each trade a trader left.",
            answers: ["ask", "answer", "offer", "ready", "cancel"],
            run: (step) => {
                endLeftTrades(step);
                answerTradeCommands(step);
            },
        }),
    ],
}));

/** The trade `world` holds as plain values, or null: on a page, the local
 *  player's own, since a trade reaches its two traders alone. */
export function readOwnTrade(world: World): TradeRecord | null {
    const trade = findOwnTrade(world);
    const record = trade && readTrait(trade, TradeTrait);
    return record ? copyTrade(record) : null;
}

/** The entity of the trade `world` holds, which each trade command names,
 *  or null: on a page, the local player's own. */
export function findOwnTrade(world: World): Entity | null {
    let found: Entity | null = null;
    readEach(world, tradeEntities, (_traits, trade) => {
        found = trade;
    });
    return found;
}
