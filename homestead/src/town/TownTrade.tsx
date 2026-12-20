import {
    readLocalPlayer,
    readPlayerId,
    readPlayerName,
    readPlayers,
    sendCommand,
    showCommandRefusal,
    showRefusalNotice,
    useWorld,
    useWorldRead,
    type Entity,
    type World,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { itemOrder } from "../farm/items";
import {
    changeOffer,
    fitOffer,
    readGoodCount,
    TradeOutcome,
    TradeRefusal,
    TradeSide,
    type TradeOffers,
    type TradeStock,
} from "./trade";
import {
    findOwnTrade,
    readOwnTrade,
    readSideStock,
    TradeStage,
    trades,
} from "./trade.plugin";
import { readBagStock, readOwnBag } from "./townBag";
import { TradeAsk } from "./TradeAsk";
import { changedOfferLine, tradeRefusalLines } from "./tradeLines";
import { TradeWindow } from "./TradeWindow";

/** A settled command's result, as `showCommandRefusal` reads it. */
type CommandResultLike = Parameters<typeof showCommandRefusal>[1];

/** The local player's trade as the window draws it. */
interface TradeView {
    /** The trade's entity, which each step names. */
    trade: Entity;
    /** The offers' revision the window shows, which a Ready names. */
    revision: number;
    stage: TradeStage;
    isAsker: boolean;
    partnerName: string;
    offers: TradeOffers;
    bag: TradeStock;
    refusal: TradeRefusal | null;
    /** Whether the refusal names the local player's own bag. */
    isRefusalYours: boolean;
}

/** The local player's trade on a page, or null where none reaches it. */
function readTradeView(world: World): TradeView | null {
    const entity = findOwnTrade(world);
    const trade = readOwnTrade(world);
    const own = readLocalPlayer(world);
    if (!entity || !trade || !own) return null;
    const ownId = readPlayerId(own);
    const ownIndex = trade.sides.findIndex((side) => side.player === ownId);
    const yours = trade.sides[ownIndex];
    const theirs = trade.sides[1 - ownIndex];
    if (!yours || !theirs) return null;
    const partner = readPlayers(world).find(
        (player) => readPlayerId(player) === theirs.player,
    );
    const bag = readOwnBag(world);
    return {
        trade: entity,
        revision: trade.revision,
        stage: trade.stage,
        isAsker: ownIndex === 0,
        partnerName: partner ? readPlayerName(partner) : "",
        offers: {
            yours: readSideStock(yours),
            theirs: readSideStock(theirs),
            isYourReady: yours.isReady,
            isTheirReady: theirs.isReady,
        },
        bag: bag ? readBagStock(bag) : { goods: [], coins: 0 },
        refusal: trade.refusal,
        isRefusalYours: trade.refusedPlayer === ownId,
    };
}

/** What a swap the room refused reads, by whose bag it names. */
function readSwapRefusalLine(view: TradeView): string | null {
    const whose = view.isRefusalYours ? "Your" : `${view.partnerName}'s`;
    switch (view.refusal) {
        case TradeRefusal.BagFull:
            return `${whose} town bag has no room for the trade`;
        case TradeRefusal.GoodsGone:
        case TradeRefusal.CoinsGone:
            return `${whose} town bag no longer holds that offer`;
        default:
            return null;
    }
}

/** What a receipt is read from: whatever names the trade, compared by
 *  identity, and how far the trade went. */
interface ReceiptSource {
    trade: unknown;
    stage: TradeStage;
}

/** The finished trade the page keeps showing once the room lets it go,
 *  such as when the partner asks someone else: the last trade done
 *  until the player's own next trade replaces it. Leaving the town
 *  unmounts the page's trade, and Done hides it. */
export function readReceipt<View extends ReceiptSource>(
    receipt: View | null,
    view: View | null,
): View | null {
    if (!view) return receipt;
    if (view.stage !== TradeStage.Done) return null;
    return receipt?.trade === view.trade ? receipt : view;
}

/** The town's trade on the local player's page: the ask, the window over
 *  the room's trade, and how it ended until the player closes it, kept
 *  past the room's record as `readReceipt` says. The
 *  room owns the trade, and the window sends each change to it. */
export function TownTrade() {
    const world = useWorld();
    const live = useWorldRead(readTradeView);
    const [receipt, setReceipt] = useState<TradeView | null>(null);
    const nextReceipt = readReceipt(receipt, live);
    if (nextReceipt !== receipt) setReceipt(nextReceipt);
    const view = live ?? receipt;
    //  ponytail: a held minus or plus sends a whole offer every 70 ms,
    //  faster than the room's answer comes back, so the window draws the
    //  offer last sent, within the bag, until the room answers it.
    const [sent, setSent] = useState<TradeStock | null>(null);
    const [isClosed, setIsClosed] = useState(false);
    const stage = view?.stage;
    useEffect(() => {
        if (stage === TradeStage.Asked || stage === TradeStage.Open)
            setIsClosed(false);
    }, [stage]);
    const swapRefusal = view && readSwapRefusalLine(view);
    //  Each refused swap has a revision of its own, so the same line shows
    //  again where the room refuses the same swap again.
    const revision = view?.revision;
    useEffect(() => {
        if (swapRefusal) showRefusalNotice(world, swapRefusal);
    }, [world, swapRefusal, revision]);
    if (!view || isClosed) return null;

    /** Shows the line a refused step reads. */
    const showRefusal = (result: CommandResultLike) =>
        showCommandRefusal(world, result, tradeRefusalLines);
    const cancel = () =>
        void sendCommand(world, trades.commands.cancel, {
            trade: view.trade,
        }).then(showRefusal);
    if (view.stage === TradeStage.Asked)
        return (
            <TradeAsk
                partnerName={view.partnerName}
                isAsker={view.isAsker}
                onAnswer={(accept) =>
                    void sendCommand(world, trades.commands.answer, {
                        trade: view.trade,
                        accept,
                    }).then(showRefusal)
                }
                onCancel={cancel}
            />
        );
    const trade = sent
        ? changeOffer(view.offers, TradeSide.Yours, fitOffer(view.bag, sent))
        : view.offers;
    const outcome =
        view.stage === TradeStage.Done
            ? TradeOutcome.Done
            : view.stage === TradeStage.Ended
              ? TradeOutcome.Cancelled
              : undefined;
    return (
        <TradeWindow
            partnerName={view.partnerName}
            trade={trade}
            bag={view.bag}
            onOfferChange={(offer) => {
                setSent(offer);
                void sendCommand(world, trades.commands.offer, {
                    trade: view.trade,
                    counts: itemOrder.map((item) => readGoodCount(offer, item)),
                    coins: offer.coins,
                }).then((result) => {
                    //  The room's record lands before its answer, so the
                    //  window draws the room's offer from here, as it was
                    //  where the room refused this one.
                    setSent((last) => (last === offer ? null : last));
                    showRefusal(result);
                });
            }}
            onReadyChange={(isReady) => {
                //  An offer the room has not answered has no revision yet,
                //  and a Ready that named the last one would accept the
                //  room's offer if the room refused the pending one.
                if (isReady && sent) {
                    showRefusalNotice(world, changedOfferLine);
                    return;
                }
                //  The revision the window shows: a change the room took
                //  first refuses it.
                void sendCommand(world, trades.commands.ready, {
                    trade: view.trade,
                    revision: view.revision,
                    isReady,
                }).then(showRefusal);
            }}
            onCancel={cancel}
            outcome={outcome}
            onClose={() => setIsClosed(true)}
        />
    );
}
