import { Hud, useTrait, useWorldRead } from "@spawnite/engine";
import { readLocalPlayer, readUnixSeconds } from "@spawnite/engine/core";
import { Notice, useOnceNews } from "../hud/Notice";
import { CacheShare } from "../pine/pay";
import {
    formatWinDate,
    readCacheLine,
    readOwedLine,
    readRollLine,
    readStashedLine,
    readWaitingLine,
} from "./lines";
import { BoardRankingTrait } from "./traits";

//  A fight's board shows on its end screen alone, the night's plate or the
//  Pine's card. A Pine's cache the room pays as the player comes back has
//  no end screen, so this notice names it in the top's news row for
//  `owedNoticeSeconds` once its turn comes, as the world's other news
//  does, and goes.

/** Seconds the notice of a cache paid on return shows. */
export const owedNoticeSeconds = 10;

/** The notice of the Pine's cache paid on the player's return, while it
 *  is fresh, shown for `owedNoticeSeconds` once its turn in the news row
 *  comes. The newest ranking is the news: a later settlement replaces a
 *  notice not yet shown, and the purse keeps what it paid. */
export function OwedPayNotice() {
    const player = useWorldRead(readLocalPlayer);
    const ranking = useTrait(player ?? null, BoardRankingTrait);
    const isFresh = useWorldRead((world) => {
        if (!ranking || ranking.owedFromSeconds < 0) return false;
        const seconds = readUnixSeconds(world) - ranking.endedAtSeconds;
        return seconds >= 0 && seconds < owedNoticeSeconds;
    });
    const { due, onShown } = useOnceNews(
        ranking && isFresh ? ranking.endedAtSeconds : null,
    );
    if (!ranking || due !== ranking.endedAtSeconds) return null;
    const lines = [
        readOwedLine(
            formatWinDate(ranking.owedFromSeconds, true),
            ranking.share === CacheShare.Several,
        ),
        readCacheLine(ranking.share, ranking.embers),
        readRollLine(ranking.roll),
        readStashedLine(ranking.stashed),
        readWaitingLine(ranking.waiting),
    ].filter(Boolean);
    return (
        <Hud>
            <Notice
                key={due}
                title="The Pine's cache"
                showSeconds={owedNoticeSeconds}
                onShown={onShown}
            >{`${lines.join(". ")}.`}</Notice>
        </Hud>
    );
}
