import { useEffect, useRef, useState } from "react";
import { readLossId, readLossText } from "./losses";
import type { CarShopSource } from "./source";

//  The losses told on one visit to the shop or the garage, as the
//  engine's `StandardShop` tells them: each untold loss of a listed item
//  is taken into the visit's notices, drawn, then marked told once, and
//  stays on screen until the page closes, however fast the platform marks
//  it told.

/** One loss the platform reports. */
type Loss = CarShopSource["losses"][number];

/** One notice the visit tells. */
export interface LossNoticeLine {
    id: string;
    text: string;
    loss: Loss;
}

/** The visit's notices over `source`'s losses. */
export function useLossNotices(source: CarShopSource): LossNoticeLine[] {
    const [notices, setNotices] = useState<LossNoticeLine[]>([]);
    const takenRef = useRef(new Set<string>());
    const markedRef = useRef(new Set<string>());
    const { losses, offers, product, dismissLoss } = source;
    useEffect(() => {
        const fresh = losses.filter(
            (loss) =>
                !loss.isTold &&
                !takenRef.current.has(readLossId(loss)) &&
                //  A key the declaration no longer lists has no name to
                //  tell, as `StandardShop` skips it.
                offers.some((offer) => offer.key === loss.key),
        );
        if (fresh.length === 0) return;
        for (const loss of fresh) takenRef.current.add(readLossId(loss));
        setNotices((before) => [
            ...before,
            ...fresh.map((loss) => ({
                id: readLossId(loss),
                text: readLossText(loss, product(loss.key).name),
                loss,
            })),
        ]);
    }, [losses, offers, product]);
    //  Marked told from the committed list, so only a drawn notice is
    //  marked. A mark that fails leaves the loss untold for the next visit.
    useEffect(() => {
        for (const notice of notices) {
            if (markedRef.current.has(notice.id)) continue;
            markedRef.current.add(notice.id);
            dismissLoss(notice.loss).catch(() => undefined);
        }
    }, [notices, dismissLoss]);
    return notices;
}
