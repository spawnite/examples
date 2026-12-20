import {
    CommandStatus,
    commandRefusalLines,
    sendCommand,
    showRefusalNotice,
    useWorld,
    useWorldRead,
    type RefusalLines,
    type World,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { itemOrder, nameItemCount } from "../farm/items";
import { fetchIdPrefix } from "./farmFetch";
import { PackPicker, PackStage } from "./PackPicker";
import { SendHomeRefusal, town } from "./town.plugin";
import { readBagStock, readOwnBag, readOwnTake } from "./townBag";
import { readGoodCount, type TradeStock } from "./trade";

//  The town bag's coin plate opens the way home: the same picker as the
//  farm's door, headed for the farm, so goods go back the way they came.

/** Whether the picker shows. */
const useSendHome = create<{ isOpen: boolean }>()(() => ({ isOpen: false }));

/** Opens the town bag's way home, from its plate. */
export const openSendHome = () => useSendHome.setState({ isOpen: true });
/** Whether the way home's picker shows. A hook. */
export const useIsSendHomeOpen = () => useSendHome((state) => state.isOpen);
const closeSendHome = () => useSendHome.setState({ isOpen: false });

const sendHomeLines: RefusalLines = {
    ...commandRefusalLines,
    [SendHomeRefusal.BagClosed]: "Your town bag isn't open yet",
    [SendHomeRefusal.GoodsGone]: "Your bag no longer holds that",
};

const emptyStock: TradeStock = { goods: [], coins: 0 };

function readOwnStock(world: World): TradeStock {
    const bag = readOwnBag(world);
    return bag ? readBagStock(bag) : emptyStock;
}

const takenList = new Intl.ListFormat("en", { type: "conjunction" });

/** What the town took of a load it could not take whole, or of a fetch
 *  the player waits on in town. A door's whole load came while the player
 *  walked, so it reads nothing. */
export function readTakeLine(world: World) {
    const take = readOwnTake(world);
    if (!take) return null;
    if (!take.isPartial && !take.id.startsWith(fetchIdPrefix)) return null;
    const taken = [
        ...take.taken.goods.map(({ item, count }) =>
            nameItemCount(item, count),
        ),
        ...(take.taken.coins > 0 ? [`${take.taken.coins} coins`] : []),
    ];
    const took =
        taken.length > 0 ? `The town took ${takenList.format(taken)}.` : "";
    if (!took && !take.isPartial) return null;
    return {
        id: take.id,
        line: take.isPartial
            ? `${took} The rest went home: your town bag is full`.trim()
            : took,
    };
}

/** Seconds the take line shows: a long line, read once. */
const takeLineSeconds = 6;

/** Says once, on the page, what the town took of a load. */
function TakeLine() {
    const world = useWorld();
    const take = useWorldRead(readTakeLine);
    useEffect(() => {
        if (take)
            showRefusalNotice(world, take.line, { seconds: takeLineSeconds });
    }, [take?.id, world]);
    return null;
}

/** The town's picker of what goes home to the farm. A view. */
export function SendHomePicker() {
    const world = useWorld();
    const isOpen = useSendHome((state) => state.isOpen);
    const bag = useWorldRead(readOwnStock);
    const [pack, setPack] = useState<TradeStock>(emptyStock);
    const [line, setLine] = useState<string | null>(null);
    const [isSending, setIsSending] = useState(false);

    useEffect(() => {
        if (isOpen) return;
        setPack(emptyStock);
        setLine(null);
    }, [isOpen]);

    const send = () => {
        setLine(null);
        setIsSending(true);
        void sendCommand(world, town.commands.sendHome, {
            counts: itemOrder.map((item) => readGoodCount(pack, item)),
            coins: pack.coins,
        }).then((result) => {
            setIsSending(false);
            if (result.status === CommandStatus.Accepted) closeSendHome();
            else if (result.status === CommandStatus.Refused)
                setLine(sendHomeLines[result.reason] || null);
        });
    };

    return (
        <>
            <TakeLine />
            <PackPicker
                open={isOpen}
                title="Send to the farm"
                bag={bag}
                pack={pack}
                onPackChange={setPack}
                stage={isSending ? PackStage.Sending : PackStage.Packing}
                goLabel="Send home"
                line={line}
                onGo={send}
                onCancel={closeSendHome}
            />
        </>
    );
}
